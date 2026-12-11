/**
 * Prices: Steam prices from your store region, exchange rates, and the automatic fill for
 * upcoming games.
 *
 * Automatic fill: once soon after the server starts, then every 12 hours (and from the
 * dashboard's "Check Steam prices" button), every upcoming game that's linked to Steam and has
 * NO price yet gets Steam's price as soon as Steam publishes one (pre-purchase). A price that's
 * already there, typed by you or filled earlier, is never overwritten.
 */
import {
  localToday,
  STORE_COUNTRY,
  type ExchangeRate,
  type PriceCheckResult,
  type SteamPrice,
} from '@backlog/shared'
import { and, eq, gt, isNotNull, isNull, notInArray } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { db, schema } from './db'
import { now } from './lib'
import { steamStore } from './steam-store'

const { games } = schema

// ---------- Steam price ----------

type PriceOverview = {
  currency: string
  /** In cents (kopiyky): 179900 = ₴1,799. */
  initial: number
  final: number
  discount_percent: number
}
/** `data` is [] when the game has no price in that store (free, or not on sale yet). */
type PriceOnly = Record<
  string,
  { success: boolean; data?: { price_overview?: PriceOverview } | [] }
>

/** The game's price in your Steam store, or null if it has none (yet). Throws if Steam is down. */
export async function steamPrice(appId: number): Promise<SteamPrice | null> {
  const res = await steamStore<PriceOnly>(
    `/appdetails?appids=${appId}&cc=${STORE_COUNTRY}&filters=price_overview`,
  )
  const data = res[appId]?.data
  const p = data && !Array.isArray(data) ? data.price_overview : undefined
  if (!p) return null
  return {
    currency: p.currency,
    initial: p.initial / 100,
    final: p.final / 100,
    discountPercent: p.discount_percent,
  }
}

// ---------- Exchange rates ----------

const RATE_TTL_MS = 6 * 60 * 60 * 1000
const rates = new Map<string, { rate: ExchangeRate; fetchedAt: number }>()

type RateSource = { name: string; fetch: (from: string, to: string) => Promise<ExchangeRate> }

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`${url} responded ${res.status}`)
  return (await res.json()) as T
}

/** Free, no key, updated daily. Tried in order: the second is a backup for the first. */
const SOURCES: RateSource[] = [
  {
    name: 'open.er-api.com',
    fetch: async (from, to) => {
      const d = await getJson<{
        result: string
        time_last_update_unix: number
        rates: Record<string, number>
      }>(`https://open.er-api.com/v6/latest/${from}`)
      const rate = d.rates?.[to]
      if (d.result !== 'success' || !rate) throw new Error(`no ${from}→${to} rate`)
      const date = new Date(d.time_last_update_unix * 1000).toISOString().slice(0, 10)
      return { from, to, rate, date, source: 'open.er-api.com' }
    },
  },
  {
    name: 'currency-api',
    fetch: async (from, to) => {
      const f = from.toLowerCase()
      const t = to.toLowerCase()
      const d = await getJson<{ date: string } & Record<string, Record<string, number>>>(
        `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${f}.json`,
      )
      const rate = d[f]?.[t]
      if (!rate) throw new Error(`no ${from}→${to} rate`)
      return { from, to, rate, date: d.date, source: 'fawazahmed0/currency-api' }
    },
  },
]

/** How many `to` one `from` is worth. Cached for 6 hours; an old rate beats no rate. */
export async function exchangeRate(from: string, to: string): Promise<ExchangeRate> {
  if (from === to) return { from, to, rate: 1, date: localToday(), source: 'same currency' }
  const key = `${from}-${to}`
  const cached = rates.get(key)
  if (cached && Date.now() - cached.fetchedAt < RATE_TTL_MS) return cached.rate
  for (const source of SOURCES) {
    try {
      const rate = await source.fetch(from, to)
      rates.set(key, { rate, fetchedAt: Date.now() })
      return rate
    } catch (err) {
      console.error(`Exchange rate from ${source.name} failed:`, err)
    }
  }
  if (cached) return cached.rate
  throw new HTTPException(502, { message: 'Could not get the exchange rate right now' })
}

// ---------- Automatic fill for upcoming games ----------

const CHECK_EVERY_MS = 12 * 60 * 60 * 1000
const FIRST_CHECK_AFTER_MS = 30_000
/** Pause between games, to stay well under Steam's rate limit. */
const PAUSE_MS = 1500

let running: Promise<PriceCheckResult> | null = null

/** Fill in Steam prices for upcoming games that don't have one. Never overwrites a price. */
export function fillUpcomingPrices(): Promise<PriceCheckResult> {
  // One run at a time: the button and the timer share it.
  running ??= (async () => {
    const candidates = await db
      .select({ id: games.id, steamAppId: games.steamAppId, title: games.title })
      .from(games)
      .where(
        and(
          isNotNull(games.steamAppId),
          isNull(games.price),
          gt(games.releaseDate, localToday()),
          notInArray(games.status, ['completed', 'dropped']),
        ),
      )
    let filled = 0
    for (const [i, g] of candidates.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS))
      const price = await steamPrice(g.steamAppId!).catch(() => null)
      if (!price) continue
      // `price IS NULL` again: you may have typed one in while this was running.
      const updated = await db
        .update(games)
        .set({
          price: price.initial,
          priceCurrency: price.currency,
          salePercent: price.discountPercent,
          updatedAt: now(),
        })
        .where(and(eq(games.id, g.id), isNull(games.price)))
        .returning({ id: games.id })
      if (updated.length) {
        filled++
        console.log(`Price filled from Steam: ${g.title} (${price.initial} ${price.currency})`)
      }
    }
    return { checked: candidates.length, filled }
  })().finally(() => {
    running = null
  })
  return running
}

const checkInBackground = () =>
  void fillUpcomingPrices().catch((err) => console.error('Price check failed:', err))

/** First check shortly after start (not during it), then every 12 hours. */
export function startPriceWatch() {
  setTimeout(checkInBackground, FIRST_CHECK_AFTER_MS).unref()
  setInterval(checkInBackground, CHECK_EVERY_MS).unref()
}
