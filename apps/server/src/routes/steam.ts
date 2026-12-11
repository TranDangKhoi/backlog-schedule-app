import {
  SteamImportInput,
  titleKey,
  type OwnedSyncResult,
  type SteamImportResult,
  type SteamLibrary,
  type SteamOwnedGame,
} from '@backlog/shared'

import { and, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { db, schema } from '../db'
import { now, validate } from '../lib'
import { duplicateCheckList } from './games'
import { currentSettings } from './settings'

/**
 * Your Steam library, from the Steam Web API. Needs a free API key in apps/server/.env
 * (STEAM_API_KEY, see .env.example). The key stays on the server: the browser never sees it,
 * and it is left out of error messages and logs.
 */
const API = 'https://api.steampowered.com'
const apiKey = () => process.env.STEAM_API_KEY?.trim() || null

/** Steam's own image for a game, at a fixed address (no extra request per game needed). */
export const steamCoverUrl = (appId: number) =>
  `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`

async function steamApi<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = apiKey()
  if (!key) throw new HTTPException(400, { message: 'STEAM_API_KEY is not set' })
  const url = `${API}${path}?${new URLSearchParams({ ...params, key, format: 'json' })}`
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new HTTPException(502, { message: 'Could not reach Steam right now' })
  }
  if (response.status === 401 || response.status === 403)
    throw new HTTPException(400, { message: 'Steam rejected the API key. Check STEAM_API_KEY.' })
  if (!response.ok) throw new HTTPException(502, { message: `Steam responded ${response.status}` })
  return (await response.json()) as T
}

/** Custom URL names → SteamID64, remembered while the server runs. */
const resolved = new Map<string, string>()

/**
 * Turn what you typed into a SteamID64. Accepts the 17-digit id, a profile link
 * (steamcommunity.com/profiles/<id> or /id/<name>) or just the custom URL name.
 */
async function resolveSteamId(input: string): Promise<string> {
  const text = input.trim()
  const id64 = text.match(/(?:^|\/profiles\/)(\d{17})(?:\/|$)/)
  if (id64) return id64[1]!
  const vanity = text.match(/\/id\/([^/?#]+)/)?.[1] ?? text
  if (!/^[\w-]{2,32}$/.test(vanity))
    throw new HTTPException(400, { message: "That doesn't look like a Steam profile" })
  const cached = resolved.get(vanity.toLowerCase())
  if (cached) return cached
  const data = await steamApi<{ response: { success: number; steamid?: string } }>(
    '/ISteamUser/ResolveVanityURL/v1/',
    { vanityurl: vanity },
  )
  if (data.response.success !== 1 || !data.response.steamid)
    throw new HTTPException(404, { message: `No Steam profile called "${vanity}"` })
  resolved.set(vanity.toLowerCase(), data.response.steamid)
  return data.response.steamid
}

type OwnedGames = {
  response: {
    game_count?: number
    games?: { appid: number; name?: string; playtime_forever: number; rtime_last_played?: number }[]
  }
}

const { games } = schema

type OwnedGame = NonNullable<OwnedGames['response']['games']>[number]
type OwnedLibrary =
  | { status: 'not-configured' | 'no-profile' }
  | { status: 'ok'; steamId64: string; games: OwnedGame[] }

/** Remembered for a few minutes, so picking games in the form doesn't ask Steam every time. */
const OWNED_GAMES_CACHE_MILLISECONDS = 5 * 60_000
let ownedCache: { profile: string; at: number; steamId64: string; games: OwnedGame[] } | null = null

/** Your Steam library. `fresh` skips the short cache. Throws if Steam fails. */
async function ownedLibrary(fresh: boolean): Promise<OwnedLibrary> {
  if (!apiKey()) return { status: 'not-configured' }
  const { steamId: profile } = await currentSettings()
  if (!profile) return { status: 'no-profile' }
  const cachedLibrary = ownedCache
  if (
    !fresh &&
    cachedLibrary &&
    cachedLibrary.profile === profile &&
    Date.now() - cachedLibrary.at < OWNED_GAMES_CACHE_MILLISECONDS
  )
    return { status: 'ok', steamId64: cachedLibrary.steamId64, games: cachedLibrary.games }

  const steamId64 = await resolveSteamId(profile)
  const data = await steamApi<OwnedGames>('/IPlayerService/GetOwnedGames/v1/', {
    steamid: steamId64,
    include_appinfo: '1',
    include_played_free_games: '1',
  })
  // A private profile (or private "Game details") answers with an empty response.
  if (!data.response.games)
    throw new HTTPException(403, {
      message:
        'Steam returned no games. Set your profile\'s "Game details" to Public in Steam\'s privacy settings.',
    })
  ownedCache = { profile, at: Date.now(), steamId64, games: data.response.games }
  return { status: 'ok', steamId64, games: data.response.games }
}

/** Is this game in your Steam library? null = can't tell (not set up, or Steam failed). */
export async function ownsOnSteam(appId: number): Promise<boolean | null> {
  try {
    const library = await ownedLibrary(false)
    return library.status === 'ok' ? library.games.some((game) => game.appid === appId) : null
  } catch {
    return null
  }
}

/**
 * Mark games that are in your Steam library as bought. It only ever marks: a game you bought
 * somewhere else stays bought.
 */
export async function syncOwnedFromSteam(): Promise<OwnedSyncResult> {
  const library = await ownedLibrary(true)
  if (library.status !== 'ok') return library
  const appIds = library.games.map((game) => game.appid)
  let marked = 0
  // In chunks: SQLite limits how many values one statement can carry.
  for (let batchStart = 0; batchStart < appIds.length; batchStart += 500) {
    const rows = await db
      .update(games)
      .set({ owned: true, updatedAt: now() })
      .where(
        and(
          eq(games.owned, false),
          inArray(games.steamAppId, appIds.slice(batchStart, batchStart + 500)),
        ),
      )
      .returning({ id: games.id })
    marked += rows.length
  }
  if (marked) console.log(`Marked ${marked} games as bought (found in your Steam library)`)
  return { status: 'ok', marked }
}

const syncInBackground = () =>
  void syncOwnedFromSteam().catch((error: Error) =>
    console.error('Steam library check failed:', error.message),
  )

/** Shortly after the server starts, then every 12 hours: buy a game on Steam, it's marked. */
export function startOwnedWatch() {
  setTimeout(syncInBackground, 45_000).unref()
  setInterval(syncInBackground, 12 * 60 * 60 * 1000).unref()
}

/**
 * The backlog's Steam apps and title keys, for fast duplicate checks over a whole library
 * (the same rule as `findDuplicate`, without re-normalizing every title for every game).
 */
async function backlogIndex() {
  const rows = await duplicateCheckList()
  const appIds = new Set(rows.map((row) => row.steamAppId).filter((id) => id != null))
  const titles = new Set(rows.map((row) => titleKey(row.title)))
  return {
    has: (appId: number, title: string) => appIds.has(appId) || titles.has(titleKey(title)),
    add: (appId: number, title: string) => {
      appIds.add(appId)
      titles.add(titleKey(title))
    },
  }
}

export const steamRoutes = new Hono()
  /** Every game on your Steam account, marked if it's already in your backlog. */
  .get('/library', async (context) => {
    const [library, backlog] = await Promise.all([ownedLibrary(true), backlogIndex()])
    if (library.status !== 'ok') return context.json<SteamLibrary>(library)
    const { steamId64 } = library

    const owned: SteamOwnedGame[] = library.games
      .filter((game) => game.name)
      .map((game) => ({
        steamAppId: game.appid,
        name: game.name!,
        playtimeHours: Math.round(game.playtime_forever / 6) / 10,
        lastPlayed: game.rtime_last_played
          ? new Date(game.rtime_last_played * 1000).toISOString().slice(0, 10)
          : null,
        coverUrl: steamCoverUrl(game.appid),
        inBacklog: backlog.has(game.appid, game.name!),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name))
    return context.json<SteamLibrary>({ status: 'ok', steamId64, games: owned })
  })

  /**
   * Add the picked games to the backlog. Duplicates are skipped: games already there (same
   * Steam app or same title, see packages/shared/src/duplicates.ts) and repeats within the pick.
   */
  .post('/import', validate('json', SteamImportInput), async (context) => {
    const picked = context.req.valid('json').games
    const backlog = await backlogIndex()
    const fresh = picked.filter((game) => {
      if (backlog.has(game.steamAppId, game.name)) return false
      backlog.add(game.steamAppId, game.name)
      return true
    })
    // Inserted in chunks: SQLite limits how many values one statement can carry.
    await db.transaction(async (transaction) => {
      for (let batchStart = 0; batchStart < fresh.length; batchStart += 200) {
        await transaction.insert(games).values(
          fresh.slice(batchStart, batchStart + 200).map((game) => ({
            title: game.name,
            platform: 'Steam',
            steamAppId: game.steamAppId,
            coverUrl: steamCoverUrl(game.steamAppId),
            owned: true, // it's from your library
          })),
        )
      }
    })
    return context.json<SteamImportResult>({
      added: fresh.length,
      skipped: picked.length - fresh.length,
    })
  })

  /** Mark games that are in your Steam library as bought (see syncOwnedFromSteam). */
  .post('/sync-owned', async (context) => context.json<OwnedSyncResult>(await syncOwnedFromSteam()))
