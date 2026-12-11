import {
  SteamImportInput,
  titleKey,
  type SteamImportResult,
  type SteamLibrary,
  type SteamOwnedGame,
} from '@backlog/shared'

import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { db, schema } from '../db'
import { validate } from '../lib'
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
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new HTTPException(502, { message: 'Could not reach Steam right now' })
  }
  if (res.status === 401 || res.status === 403)
    throw new HTTPException(400, { message: 'Steam rejected the API key. Check STEAM_API_KEY.' })
  if (!res.ok) throw new HTTPException(502, { message: `Steam responded ${res.status}` })
  return (await res.json()) as T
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

/**
 * The backlog's Steam apps and title keys, for fast duplicate checks over a whole library
 * (the same rule as `findDuplicate`, without re-normalizing every title for every game).
 */
async function backlogIndex() {
  const rows = await duplicateCheckList()
  const appIds = new Set(rows.map((r) => r.steamAppId).filter((id) => id != null))
  const titles = new Set(rows.map((r) => titleKey(r.title)))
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
  .get('/library', async (c) => {
    if (!apiKey()) return c.json<SteamLibrary>({ status: 'not-configured' })
    const { steamId } = await currentSettings()
    if (!steamId) return c.json<SteamLibrary>({ status: 'no-profile' })

    const steamId64 = await resolveSteamId(steamId)
    const [data, backlog] = await Promise.all([
      steamApi<OwnedGames>('/IPlayerService/GetOwnedGames/v1/', {
        steamid: steamId64,
        include_appinfo: '1',
        include_played_free_games: '1',
      }),
      backlogIndex(),
    ])
    // A private profile (or private "Game details") answers with an empty response.
    if (!data.response.games)
      throw new HTTPException(403, {
        message:
          'Steam returned no games. Set your profile\'s "Game details" to Public in Steam\'s privacy settings.',
      })

    const owned: SteamOwnedGame[] = data.response.games
      .filter((g) => g.name)
      .map((g) => ({
        steamAppId: g.appid,
        name: g.name!,
        playtimeHours: Math.round(g.playtime_forever / 6) / 10,
        lastPlayed: g.rtime_last_played
          ? new Date(g.rtime_last_played * 1000).toISOString().slice(0, 10)
          : null,
        coverUrl: steamCoverUrl(g.appid),
        inBacklog: backlog.has(g.appid, g.name!),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name))
    return c.json<SteamLibrary>({ status: 'ok', steamId64, games: owned })
  })

  /**
   * Add the picked games to the backlog. Duplicates are skipped: games already there (same
   * Steam app or same title, see packages/shared/src/duplicates.ts) and repeats within the pick.
   */
  .post('/import', validate('json', SteamImportInput), async (c) => {
    const picked = c.req.valid('json').games
    const backlog = await backlogIndex()
    const fresh = picked.filter((g) => {
      if (backlog.has(g.steamAppId, g.name)) return false
      backlog.add(g.steamAppId, g.name)
      return true
    })
    // Inserted in chunks: SQLite limits how many values one statement can carry.
    await db.transaction(async (tx) => {
      for (let i = 0; i < fresh.length; i += 200) {
        await tx.insert(games).values(
          fresh.slice(i, i + 200).map((g) => ({
            title: g.name,
            platform: 'Steam',
            steamAppId: g.steamAppId,
            coverUrl: steamCoverUrl(g.steamAppId),
          })),
        )
      }
    })
    return c.json<SteamImportResult>({
      added: fresh.length,
      skipped: picked.length - fresh.length,
    })
  })
