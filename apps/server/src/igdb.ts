import type { TimeToBeat } from '@backlog/shared'
import { HTTPException } from 'hono/http-exception'

/**
 * IGDB (owned by Twitch) has an official, free API with "time to beat" data.
 * It needs a Twitch developer app: put its keys in apps/server/.env (see .env.example).
 * Without keys everything here is skipped and the app falls back to a HowLongToBeat link.
 */
const IGDB = 'https://api.igdb.com/v4'
const clientId = process.env.TWITCH_CLIENT_ID?.trim()
const clientSecret = process.env.TWITCH_CLIENT_SECRET?.trim()

export const igdbConfigured = () => Boolean(clientId && clientSecret)

// App access token, kept in memory. Twitch tokens last ~60 days; we renew a bit early.
let token: { value: string; expiresAt: number } | null = null

async function accessToken() {
  if (token && Date.now() < token.expiresAt) return token.value
  const params = new URLSearchParams({
    client_id: clientId!,
    client_secret: clientSecret!,
    grant_type: 'client_credentials',
  })
  const response = await fetch(`https://id.twitch.tv/oauth2/token?${params}`, {
    method: 'POST',
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) {
    console.error('Twitch token request failed:', response.status, await response.text())
    throw new HTTPException(502, {
      message:
        'IGDB login failed. Check TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET in apps/server/.env',
    })
  }
  const data = (await response.json()) as { access_token: string; expires_in: number }
  token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in - 3600) * 1000 }
  return token.value
}

/** One IGDB query (their "Apicalypse" text syntax). Retries once with a fresh token on 401. */
async function igdb<T>(endpoint: string, query: string, retry = true): Promise<T> {
  const response = await fetch(`${IGDB}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Client-ID': clientId!,
      Authorization: `Bearer ${await accessToken()}`,
      'Content-Type': 'text/plain',
    },
    body: query,
    signal: AbortSignal.timeout(6000),
  }).catch((error) => {
    console.error('IGDB request failed:', error)
    throw new HTTPException(502, { message: 'Could not reach IGDB right now' })
  })
  if (response.status === 401 && retry) {
    token = null
    return igdb(endpoint, query, false)
  }
  if (!response.ok) {
    console.error(`IGDB ${endpoint} responded ${response.status}:`, await response.text())
    throw new HTTPException(502, { message: 'IGDB returned an error' })
  }
  return (await response.json()) as T
}

/** Strings inside Apicalypse queries are double-quoted. */
const quote = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const hours = (seconds?: number) => (seconds ? Math.round((seconds / 3600) * 2) / 2 : null)

/** Find the IGDB game: by Steam app id when we have one (exact), else by title search. */
async function findGameId(steamAppId: number | undefined, title: string | undefined) {
  if (steamAppId) {
    const links = await igdb<{ game?: number; url?: string }[]>(
      'external_games',
      `fields game, url; where uid = ${quote(String(steamAppId))}; limit 50;`,
    )
    const steam = links.find(
      (link) => link.game && link.url?.includes('store.steampowered.com/app/'),
    )
    if (steam?.game) return steam.game
  }
  if (title) {
    const found = await igdb<{ id: number; name: string }[]>(
      'games',
      `search ${quote(title)}; fields id, name; limit 10;`,
    )
    // Prefer an exact title match; otherwise IGDB's best search hit.
    return (found.find((game) => normalize(game.name) === normalize(title)) ?? found[0])?.id ?? null
  }
  return null
}

export async function timeToBeat(steamAppId?: number, title?: string): Promise<TimeToBeat | null> {
  const gameId = await findGameId(steamAppId, title)
  if (!gameId) return null

  const [[game], [times]] = await Promise.all([
    igdb<{ name: string; url: string }[]>('games', `fields name, url; where id = ${gameId};`),
    igdb<{ hastily?: number; normally?: number; completely?: number; count?: number }[]>(
      'game_time_to_beats',
      `fields hastily, normally, completely, count; where game_id = ${gameId};`,
    ),
  ])
  if (!game || !times || !(times.hastily || times.normally || times.completely)) return null

  return {
    rushed: hours(times.hastily),
    normal: hours(times.normally),
    completionist: hours(times.completely),
    submissions: times.count ?? 0,
    igdbName: game.name,
    igdbUrl: game.url,
  }
}

// ---------- Search and details, for games Steam doesn't sell ----------

type Image = { image_id: string }
type IgdbGame = {
  id: number
  name: string
  first_release_date?: number
  cover?: Image
  artworks?: Image[]
  screenshots?: Image[]
  external_games?: { url?: string }[]
  genres?: { name: string }[]
  themes?: { name: string }[]
  version_parent?: number
  game_type?: number
  total_rating_count?: number
  hypes?: number
}

/** IGDB image sizes: https://api-docs.igdb.com/#images */
export const igdbImage = (image: Image, size: string) =>
  `https://images.igdb.com/igdb/image/upload/t_${size}/${image.image_id}.jpg`

/**
 * A wide picture, like Steam's banners (the app shows covers in wide slots): key art first,
 * then a screenshot. Portrait box art only when there's nothing else.
 */
export function wideImage(game: IgdbGame, size: 'screenshot_med' | 'screenshot_big') {
  const wide = game.artworks?.[0] ?? game.screenshots?.[0]
  if (wide) return igdbImage(wide, size)
  return game.cover
    ? igdbImage(game.cover, size === 'screenshot_big' ? 'cover_big' : 'cover_small')
    : ''
}

/** The Steam app id, when IGDB links the game to its Steam store page. */
export function steamIdOf(game: IgdbGame) {
  for (const storeLink of game.external_games ?? []) {
    const steamUrlMatch = storeLink.url?.match(/store\.steampowered\.com\/app\/(\d+)/)
    if (steamUrlMatch) return Number(steamUrlMatch[1])
  }
  return null
}

const IMAGES = 'cover.image_id, artworks.image_id, screenshots.image_id'

/**
 * IGDB game types that are a whole game you'd play. Left out: DLC (1), expansions (2), bundles (3),
 * mods (5), episodes (6), seasons (7), forks (12), packs (13) and updates (14).
 * https://api-docs.igdb.com/#game-type
 */
const WHOLE_GAMES = new Set([0, 4, 8, 9, 10, 11]) // main, standalone expansion, remake, remaster, expanded, port

/** How many players rated the game, plus how many are waiting for it (for unreleased ones). */
export const igdbPopularity = (game: IgdbGame) => (game.total_rating_count ?? 0) + (game.hypes ?? 0)

/**
 * Search by title, 50 hits. `all` is everything IGDB found (DLC and editions too), used to rank
 * Steam's results by popularity. `games` keeps whole games only (not editions, DLC or mods), most
 * played first; ones nobody has rated or is waiting for (fan remakes, demakes…) are dropped unless
 * the title matches exactly. IGDB's own ranking puts those high, and files some big games oddly
 * (its main "Minecraft" is a port of "Minecraft: Java Edition"), hence sorting here.
 */
export async function searchIgdb(query: string) {
  const all = await igdb<IgdbGame[]>(
    'games',
    `search ${quote(query)}; fields name, first_release_date, ${IMAGES}, external_games.url, game_type, version_parent, total_rating_count, hypes; limit 50;`,
  )
  const exact = (game: IgdbGame) => normalize(game.name) === normalize(query)
  const games = all
    .filter(
      (game) =>
        !game.version_parent && (game.game_type === undefined || WHOLE_GAMES.has(game.game_type)),
    )
    .filter((game) => igdbPopularity(game) > 0 || exact(game))
    .toSorted(
      (a, b) => Number(exact(b)) - Number(exact(a)) || igdbPopularity(b) - igdbPopularity(a),
    )
  return { all, games }
}

export async function igdbGame(id: number) {
  const [game] = await igdb<IgdbGame[]>(
    'games',
    `fields name, first_release_date, ${IMAGES}, external_games.url, genres.name, themes.name; where id = ${id};`,
  )
  return game ?? null
}
