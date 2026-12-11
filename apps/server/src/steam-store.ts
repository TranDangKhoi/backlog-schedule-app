import { HTTPException } from 'hono/http-exception'

/**
 * Steam's public store API (no API key needed). The browser can't call Steam directly (CORS),
 * so the server does. Nothing is cached: results are always live from Steam.
 */
const STEAM = 'https://store.steampowered.com/api'

/** Steam occasionally stalls a request, so use a short timeout and retry once. */
export async function steamStore<T>(path: string, attempts = 2): Promise<T> {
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
