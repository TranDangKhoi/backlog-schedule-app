import { joinGenres, type GameLookupDetails, type GameSuggestion } from '@backlog/shared'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { IdParam, validate } from '../lib'

/**
 * Game lookup via Steam's public store API (no API key needed).
 * The browser can't call Steam directly (CORS), so we proxy it here.
 * Nothing is cached server-side: results are always live from Steam.
 */
const STEAM = 'https://store.steampowered.com/api'

/** Steam occasionally stalls a request, so use a short timeout and retry once. */
async function steam<T>(path: string, attempts = 2): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${STEAM}${path}`, { signal: AbortSignal.timeout(4000) })
      if (!res.ok) throw new Error(`Steam responded ${res.status}`)
      return (await res.json()) as T
    } catch (err) {
      if (attempt < attempts) continue
      console.error('Steam lookup failed:', err)
      throw new HTTPException(502, { message: 'Could not reach Steam right now' })
    }
  }
}

/** Soundtrack listings clutter search results ("OST" as a whole word only, so "Ghost" is kept). */
const MUSIC_ONLY = /soundtrack|\bOST\b/i
/** Steam lists these under "genres", but they're store labels, not genres. */
const NOT_GENRES = new Set(['free to play', 'early access'])

type SteamSearch = { items: { type: string; id: number; name: string; tiny_image: string }[] }

type SteamDetails = Record<
  string,
  {
    success: boolean
    data?: {
      name: string
      header_image: string
      genres?: { description: string }[]
      release_date?: { coming_soon: boolean; date: string }
    }
  }
>

export const lookupRoutes = new Hono()
  .get(
    '/search',
    validate('query', z.object({ q: z.string().trim().min(2).max(100) })),
    async (c) => {
      const { q } = c.req.valid('query')
      const data = await steam<SteamSearch>(
        `/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`,
      )
      const results: GameSuggestion[] = data.items
        .filter((i) => i.type === 'app' && !MUSIC_ONLY.test(i.name))
        .map((i) => ({ steamAppId: i.id, name: i.name, thumbnail: i.tiny_image }))
      return c.json(results)
    },
  )

  .get('/steam/:id', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const data = await steam<SteamDetails>(`/appdetails?appids=${id}&l=english&cc=US`)
    const app = data[id]
    if (!app?.success || !app.data)
      throw new HTTPException(404, { message: 'Game not found on Steam' })

    const details: GameLookupDetails = {
      steamAppId: id,
      name: app.data.name,
      coverUrl: app.data.header_image,
      genre: joinGenres(
        (app.data.genres ?? [])
          .map((g) => g.description)
          .filter((g) => !NOT_GENRES.has(g.toLowerCase()))
          .slice(0, 3),
      ),
      releaseDate: app.data.release_date?.date ?? '',
      comingSoon: app.data.release_date?.coming_soon ?? false,
    }
    return c.json(details)
  })
