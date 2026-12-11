import {
  COMMON_GENRES,
  joinTags,
  type GameLookupDetails,
  type GameSuggestion,
  type IgdbGameDetails,
  type TimeToBeatLookup,
} from '@backlog/shared'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { igdbConfigured, igdbGame, searchIgdb, steamIdOf, timeToBeat, wideImage } from '../igdb'
import { IdParam, validate } from '../lib'
import { steamPrice } from '../prices'
import { ownsOnSteam } from './steam'
import { steamStore as steam } from '../steam-store'

/**
 * Game lookup via Steam's public store API (see ../steam-store.ts), plus IGDB (when its keys
 * are set) for games Steam doesn't sell.
 */

/** Soundtrack listings clutter search results ("OST" as a whole word only, so "Ghost" is kept). */
const MUSIC_ONLY = /soundtrack|\bOST\b/i
/** Steam lists these under "genres", but they're store labels, not genres. */
const NOT_GENRES = new Set(['free to play', 'early access'])

/**
 * Steam's official genres are broad (Action, RPG…). The specific ones people care about
 * (Souls-like, Metroidvania, Open World…) are Steam *user tags*, which the store API doesn't
 * return. SteamSpy (free, public, no key) does, ranked by votes. Its data can lag Steam by a
 * few days, and if it's down we simply skip it.
 */
async function steamSpyTags(appId: number): Promise<string[]> {
  try {
    const res = await fetch(`https://steamspy.com/api.php?request=appdetails&appid=${appId}`, {
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const data = (await res.json()) as { tags?: Record<string, number> | [] }
    // `tags` is {} / [] when SteamSpy has none. Object key order = most votes first.
    return data.tags && !Array.isArray(data.tags) ? Object.keys(data.tags) : []
  } catch {
    return []
  }
}

/** IGDB suggestions shown after Steam's, so the list stays short. */
const MAX_IGDB_RESULTS = 5
/** Max genres filled in from Steam. You can still add more by hand. */
const MAX_STEAM_GENRES = 5
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Our genre list, keyed by normalized name ("Open World" and "Open-world" both -> "openworld"). */
const KNOWN_GENRES = new Map(COMMON_GENRES.map((g) => [normalize(g), g]))
/** Steam tags spelled differently from our list. */
const TAG_ALIASES: Record<string, string> = {
  deckbuilding: 'Deckbuilder',
  rts: 'Real-time Strategy',
  characteractiongame: 'Character Action',
  interactivefiction: 'Interactive Story',
  creaturecollector: 'Monster Taming',
  firstpersonshooter: 'FPS',
  // IGDB's genre and theme names
  roleplayingrpg: 'RPG',
  platform: 'Platformer',
  realtimestrategyrts: 'Real-time Strategy',
  turnbasedstrategytbs: 'Turn-based Strategy',
  hackandslashbeatemup: 'Hack and Slash',
  cardboardgame: 'Card Game',
  simulator: 'Simulation',
  sport: 'Sports',
  pointandclick: 'Point & Click',
}
/** Real tags/genres, but they describe how you play rather than what the game is. */
const SKIP_TAGS = new Set(['multiplayer', 'coop', 'indie'])

/** SteamSpy tags that match a known genre (in our spelling), then Steam's own genres. */
function pickGenres(tags: string[], steamGenres: string[]) {
  const picked = new Map<string, string>()
  for (const tag of tags) {
    const key = normalize(tag)
    const genre = KNOWN_GENRES.get(key) ?? TAG_ALIASES[key]
    if (genre && !SKIP_TAGS.has(key)) picked.set(normalize(genre), genre)
  }
  for (const g of steamGenres)
    if (!NOT_GENRES.has(g.toLowerCase()))
      picked.set(normalize(g), KNOWN_GENRES.get(normalize(g)) ?? g)
  return [...picked.values()].slice(0, MAX_STEAM_GENRES)
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Steam's release date text as YYYY-MM-DD. It writes "Mar 19, 2025" (or "19 Mar, 2025"), and
 * for unreleased games often something vague like "Q2 2026", "2026" or "Coming soon": those
 * give null, since there's no exact day to plan around.
 */
export function parseSteamDate(text: string): string | null {
  const m =
    text.match(/^([A-Za-z]{3})\w*\.? (\d{1,2}), (\d{4})$/) ??
    text.match(/^(\d{1,2}) ([A-Za-z]{3})\w*\.?,? (\d{4})$/)
  if (!m) return null
  const [monthText, dayText] = /\d/.test(m[1]!) ? [m[2]!, m[1]!] : [m[1]!, m[2]!]
  const month = MONTHS.indexOf(monthText.toLowerCase()) + 1
  const day = Number(dayText)
  if (!month || day < 1 || day > 31) return null
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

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
      is_free?: boolean
    }
  }
>

export const lookupRoutes = new Hono()
  .get(
    '/search',
    validate('query', z.object({ q: z.string().trim().min(2).max(100) })),
    async (c) => {
      const { q } = c.req.valid('query')
      // Both at once. Either one failing still gives the other's results.
      const [fromSteam, fromIgdb] = await Promise.allSettled([
        steam<SteamSearch>(`/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`),
        igdbConfigured() ? searchIgdb(q) : Promise.resolve([]),
      ])
      if (fromSteam.status === 'rejected' && fromIgdb.status === 'rejected') throw fromSteam.reason
      if (fromIgdb.status === 'rejected') console.error('IGDB search failed:', fromIgdb.reason)

      const steamResults: GameSuggestion[] =
        fromSteam.status === 'fulfilled'
          ? fromSteam.value.items
              .filter((i) => i.type === 'app' && !MUSIC_ONLY.test(i.name))
              .map((i) => ({
                source: 'steam',
                steamAppId: i.id,
                igdbId: null,
                name: i.name,
                thumbnail: i.tiny_image,
                year: null,
              }))
          : []

      // IGDB fills the gaps: games Steam didn't return (not sold there, or ranked too low).
      const seenIds = new Set(steamResults.map((s) => s.steamAppId))
      const seenNames = new Set(steamResults.map((s) => normalize(s.name)))
      const igdbResults: GameSuggestion[] = []
      for (const g of fromIgdb.status === 'fulfilled' ? fromIgdb.value : []) {
        const steamAppId = steamIdOf(g)
        if ((steamAppId && seenIds.has(steamAppId)) || seenNames.has(normalize(g.name))) continue
        seenNames.add(normalize(g.name))
        igdbResults.push({
          source: 'igdb',
          steamAppId,
          igdbId: g.id,
          name: g.name,
          thumbnail: wideImage(g, 'screenshot_med'),
          year: g.first_release_date
            ? new Date(g.first_release_date * 1000).getUTCFullYear()
            : null,
        })
      }

      // An exact title match goes first ("Minecraft" before "Minecraft Dungeons"), then Steam.
      const exact = (s: GameSuggestion) => normalize(s.name) === normalize(q)
      const results = [...steamResults, ...igdbResults.slice(0, MAX_IGDB_RESULTS)]
      return c.json(results.filter(exact).concat(results.filter((s) => !exact(s))))
    },
  )

  .get('/igdb/:id', validate('param', IdParam), async (c) => {
    if (!igdbConfigured()) throw new HTTPException(404, { message: 'IGDB is not set up' })
    const { id } = c.req.valid('param')
    const g = await igdbGame(id)
    if (!g) throw new HTTPException(404, { message: 'Game not found on IGDB' })
    const released = g.first_release_date ? new Date(g.first_release_date * 1000) : null
    const details: IgdbGameDetails = {
      igdbId: id,
      name: g.name,
      coverUrl: wideImage(g, 'screenshot_big'),
      genre: joinTags(
        pickGenres(
          [...(g.genres ?? []), ...(g.themes ?? [])].map((x) => x.name),
          [],
        ),
      ),
      releaseDateIso: released ? released.toISOString().slice(0, 10) : null,
      comingSoon: released ? released.getTime() > Date.now() : false,
      steamAppId: steamIdOf(g),
    }
    return c.json(details)
  })

  .get('/steam/:id', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const [data, tags, price, owned] = await Promise.all([
      steam<SteamDetails>(`/appdetails?appids=${id}&l=english&cc=US`),
      steamSpyTags(id),
      // From your own store region (prices differ per country). Optional: details still load.
      steamPrice(id).catch(() => null),
      ownsOnSteam(id),
    ])
    const app = data[id]
    if (!app?.success || !app.data)
      throw new HTTPException(404, { message: 'Game not found on Steam' })
    const details: GameLookupDetails = {
      steamAppId: id,
      name: app.data.name,
      coverUrl: app.data.header_image,
      genre: joinTags(
        pickGenres(
          tags,
          (app.data.genres ?? []).map((g) => g.description),
        ),
      ),
      releaseDate: app.data.release_date?.date ?? '',
      releaseDateIso: parseSteamDate(app.data.release_date?.date ?? ''),
      comingSoon: app.data.release_date?.coming_soon ?? false,
      price,
      isFree: app.data.is_free ?? false,
      owned,
    }
    return c.json(details)
  })

  /** Hours to beat from IGDB. Matches by Steam app id when given (exact), else by title. */
  .get(
    '/time-to-beat',
    validate(
      'query',
      z
        .object({
          steamAppId: z.coerce.number().int().positive().optional(),
          title: z.string().trim().min(1).max(200).optional(),
        })
        .refine((q) => q.steamAppId || q.title, 'Pass steamAppId or title'),
    ),
    async (c) => {
      if (!igdbConfigured()) return c.json<TimeToBeatLookup>({ configured: false, result: null })
      const { steamAppId, title } = c.req.valid('query')
      return c.json<TimeToBeatLookup>({
        configured: true,
        result: await timeToBeat(steamAppId, title),
      })
    },
  )
