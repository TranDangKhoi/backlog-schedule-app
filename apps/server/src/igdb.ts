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
  const res = await fetch(`https://id.twitch.tv/oauth2/token?${params}`, {
    method: 'POST',
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) {
    console.error('Twitch token request failed:', res.status, await res.text())
    throw new HTTPException(502, {
      message:
        'IGDB login failed. Check TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET in apps/server/.env',
    })
  }
  const data = (await res.json()) as { access_token: string; expires_in: number }
  token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in - 3600) * 1000 }
  return token.value
}

/** One IGDB query (their "Apicalypse" text syntax). Retries once with a fresh token on 401. */
async function igdb<T>(endpoint: string, query: string, retry = true): Promise<T> {
  const res = await fetch(`${IGDB}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Client-ID': clientId!,
      Authorization: `Bearer ${await accessToken()}`,
      'Content-Type': 'text/plain',
    },
    body: query,
    signal: AbortSignal.timeout(6000),
  }).catch((err) => {
    console.error('IGDB request failed:', err)
    throw new HTTPException(502, { message: 'Could not reach IGDB right now' })
  })
  if (res.status === 401 && retry) {
    token = null
    return igdb(endpoint, query, false)
  }
  if (!res.ok) {
    console.error(`IGDB ${endpoint} responded ${res.status}:`, await res.text())
    throw new HTTPException(502, { message: 'IGDB returned an error' })
  }
  return (await res.json()) as T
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
    const steam = links.find((l) => l.game && l.url?.includes('store.steampowered.com/app/'))
    if (steam?.game) return steam.game
  }
  if (title) {
    const found = await igdb<{ id: number; name: string }[]>(
      'games',
      `search ${quote(title)}; fields id, name; limit 10;`,
    )
    // Prefer an exact title match; otherwise IGDB's best search hit.
    return (found.find((g) => normalize(g.name) === normalize(title)) ?? found[0])?.id ?? null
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
