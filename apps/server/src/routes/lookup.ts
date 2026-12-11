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
import {
  igdbConfigured,
  igdbGame,
  igdbPopularity,
  searchIgdb,
  steamIdOf,
  timeToBeat,
  wideImage,
} from '../igdb'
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
    const response = await fetch(`https://steamspy.com/api.php?request=appdetails&appid=${appId}`, {
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return []
    const data = (await response.json()) as { tags?: Record<string, number> | [] }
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
const KNOWN_GENRES = new Map(COMMON_GENRES.map((genre) => [normalize(genre), genre]))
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
  for (const genre of steamGenres)
    if (!NOT_GENRES.has(genre.toLowerCase()))
      picked.set(normalize(genre), KNOWN_GENRES.get(normalize(genre)) ?? genre)
  return [...picked.values()].slice(0, MAX_STEAM_GENRES)
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Steam's release date text as YYYY-MM-DD. It writes "Mar 19, 2025" (or "19 Mar, 2025"), and
 * for unreleased games often something vague like "Q2 2026", "2026" or "Coming soon": those
 * give null, since there's no exact day to plan around.
 */
export function parseSteamDate(text: string): string | null {
  const dateMatch =
    text.match(/^([A-Za-z]{3})\w*\.? (\d{1,2}), (\d{4})$/) ??
    text.match(/^(\d{1,2}) ([A-Za-z]{3})\w*\.?,? (\d{4})$/)
  if (!dateMatch) return null
  const [monthText, dayText] = /\d/.test(dateMatch[1]!)
    ? [dateMatch[2]!, dateMatch[1]!]
    : [dateMatch[1]!, dateMatch[2]!]
  const month = MONTHS.indexOf(monthText.toLowerCase()) + 1
  const day = Number(dayText)
  if (!month || day < 1 || day > 31) return null
  return `${dateMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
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
    async (context) => {
      const { q: query } = context.req.valid('query')
      // Both at once. Either one failing still gives the other's results.
      const [fromSteam, fromIgdb] = await Promise.allSettled([
        steam<SteamSearch>(`/storesearch/?term=${encodeURIComponent(query)}&l=english&cc=US`),
        igdbConfigured() ? searchIgdb(query) : Promise.resolve({ all: [], games: [] }),
      ])
      if (fromSteam.status === 'rejected' && fromIgdb.status === 'rejected') throw fromSteam.reason
      if (fromIgdb.status === 'rejected') console.error('IGDB search failed:', fromIgdb.reason)

      const steamResults: GameSuggestion[] =
        fromSteam.status === 'fulfilled'
          ? fromSteam.value.items
              .filter((storeItem) => storeItem.type === 'app' && !MUSIC_ONLY.test(storeItem.name))
              .map((storeItem) => ({
                source: 'steam',
                steamAppId: storeItem.id,
                igdbId: null,
                name: storeItem.name,
                thumbnail: storeItem.tiny_image,
                year: null,
              }))
          : []

      // IGDB fills the gaps: games Steam didn't return (not sold there, or ranked too low).
      const seenIds = new Set(steamResults.map((suggestion) => suggestion.steamAppId))
      const seenNames = new Set(steamResults.map((suggestion) => normalize(suggestion.name)))
      const igdb = fromIgdb.status === 'fulfilled' ? fromIgdb.value : { all: [], games: [] }
      const igdbResults: GameSuggestion[] = []
      for (const game of igdb.games) {
        const steamAppId = steamIdOf(game)
        if ((steamAppId && seenIds.has(steamAppId)) || seenNames.has(normalize(game.name))) continue
        seenNames.add(normalize(game.name))
        igdbResults.push({
          source: 'igdb',
          steamAppId,
          igdbId: game.id,
          name: game.name,
          thumbnail: wideImage(game, 'screenshot_med'),
          year: game.first_release_date
            ? new Date(game.first_release_date * 1000).getUTCFullYear()
            : null,
        })
      }

      // Rank everything by IGDB popularity, so a well-known game isn't buried under Steam's DLC
      // and extras ("alan wake": Alan Wake II above "Alan Wake Bonus Materials"). Steam games are
      // matched to IGDB by Steam link or title; no match (DLC, soundtracks…) counts as 0. An exact
      // title match always goes first. Ties keep Steam's order, then IGDB's, so without IGDB the
      // list is exactly Steam's.
      const popularityBySteamId = new Map<number, number>()
      const popularityByName = new Map<string, number>()
      for (const igdbResult of igdb.all) {
        const popularity = igdbPopularity(igdbResult)
        const steamAppId = steamIdOf(igdbResult)
        const name = normalize(igdbResult.name)
        if (steamAppId)
          popularityBySteamId.set(
            steamAppId,
            Math.max(popularity, popularityBySteamId.get(steamAppId) ?? 0),
          )
        popularityByName.set(name, Math.max(popularity, popularityByName.get(name) ?? 0))
      }
      const popularityOf = (suggestion: GameSuggestion) =>
        (suggestion.steamAppId && popularityBySteamId.get(suggestion.steamAppId)) ||
        popularityByName.get(normalize(suggestion.name)) ||
        0
      const isExactMatch = (suggestion: GameSuggestion) =>
        normalize(suggestion.name) === normalize(query)
      const ranked = [...steamResults, ...igdbResults.slice(0, MAX_IGDB_RESULTS)]
        .map((suggestion, originalPosition) => ({
          suggestion,
          originalPosition,
          isExactMatch: isExactMatch(suggestion),
          popularity: popularityOf(suggestion),
        }))
        .toSorted(
          (a, b) =>
            Number(b.isExactMatch) - Number(a.isExactMatch) ||
            b.popularity - a.popularity ||
            a.originalPosition - b.originalPosition,
        )
      return context.json(ranked.map((entry) => entry.suggestion))
    },
  )

  .get('/igdb/:id', validate('param', IdParam), async (context) => {
    if (!igdbConfigured()) throw new HTTPException(404, { message: 'IGDB is not set up' })
    const { id } = context.req.valid('param')
    const game = await igdbGame(id)
    if (!game) throw new HTTPException(404, { message: 'Game not found on IGDB' })
    const released = game.first_release_date ? new Date(game.first_release_date * 1000) : null
    const details: IgdbGameDetails = {
      igdbId: id,
      name: game.name,
      coverUrl: wideImage(game, 'screenshot_big'),
      genre: joinTags(
        pickGenres(
          [...(game.genres ?? []), ...(game.themes ?? [])].map((genreOrTheme) => genreOrTheme.name),
          [],
        ),
      ),
      releaseDateIso: released ? released.toISOString().slice(0, 10) : null,
      comingSoon: released ? released.getTime() > Date.now() : false,
      steamAppId: steamIdOf(game),
    }
    return context.json(details)
  })

  .get('/steam/:id', validate('param', IdParam), async (context) => {
    const { id } = context.req.valid('param')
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
          (app.data.genres ?? []).map((genre) => genre.description),
        ),
      ),
      releaseDate: app.data.release_date?.date ?? '',
      releaseDateIso: parseSteamDate(app.data.release_date?.date ?? ''),
      comingSoon: app.data.release_date?.coming_soon ?? false,
      price,
      isFree: app.data.is_free ?? false,
      owned,
    }
    return context.json(details)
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
        .refine((params) => params.steamAppId || params.title, 'Pass steamAppId or title'),
    ),
    async (context) => {
      if (!igdbConfigured())
        return context.json<TimeToBeatLookup>({ configured: false, result: null })
      const { steamAppId, title } = context.req.valid('query')
      return context.json<TimeToBeatLookup>({
        configured: true,
        result: await timeToBeat(steamAppId, title),
      })
    },
  )
