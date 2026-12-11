/**
 * Prices: Steam prices from your store region, exchange rates, and filling in missing prices.
 *
 * Filling: games linked to Steam that have NO price get Steam's current price (and its sale, if
 * one is running). A price that's already there, typed by you or filled earlier, is never
 * overwritten.
 * - Upcoming games: automatically, soon after the server starts and then every 12 hours, so a
 *   pre-purchase price shows up once Steam publishes one. Also the dashboard's "Check Steam
 *   prices" button.
 * - Every game: the Backlog page's "Fill prices from Steam" button.
 */
import {
  localToday,
  STORE_COUNTRY,
  type ExchangeRate,
  type PriceCheckResult,
  type PriceFillScope,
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

/**
 * Steam asks for one game per request, except when only the price is wanted: then many fit in
 * one. Kept modest so the URL stays short.
 */
const PRICES_PER_REQUEST = 50
/** Pause between batches, to stay well under Steam's rate limit. */
const PAUSE_BETWEEN_BATCHES_MILLISECONDS = 1000

const toSteamPrice = (priceOverview: PriceOverview): SteamPrice => ({
  currency: priceOverview.currency,
  initial: priceOverview.initial / 100,
  final: priceOverview.final / 100,
  discountPercent: priceOverview.discount_percent,
})

/**
 * Prices in your Steam store for many games at once. A game missing from the result has no
 * price there (free, not on sale yet, or not sold in your region). Throws if Steam is down.
 */
export async function steamPrices(appIds: number[]): Promise<Map<number, SteamPrice>> {
  const prices = new Map<number, SteamPrice>()
  const unique = [...new Set(appIds)]
  for (let batchStart = 0; batchStart < unique.length; batchStart += PRICES_PER_REQUEST) {
    if (batchStart > 0)
      await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_BATCHES_MILLISECONDS))
    const batch = unique.slice(batchStart, batchStart + PRICES_PER_REQUEST)
    const response = await steamStore<PriceOnly>(
      `/appdetails?appids=${batch.join(',')}&cc=${STORE_COUNTRY}&filters=price_overview`,
    )
    for (const appId of batch) {
      const data = response[appId]?.data
      const priceOverview = data && !Array.isArray(data) ? data.price_overview : undefined
      if (priceOverview) prices.set(appId, toSteamPrice(priceOverview))
    }
  }
  return prices
}

/** The game's price in your Steam store, or null if it has none (yet). Throws if Steam is down. */
export const steamPrice = async (appId: number) => (await steamPrices([appId])).get(appId) ?? null

// ---------- Exchange rates ----------

const RATE_CACHE_MILLISECONDS = 6 * 60 * 60 * 1000
const rates = new Map<string, { rate: ExchangeRate; fetchedAt: number }>()

type RateSource = { name: string; fetch: (from: string, to: string) => Promise<ExchangeRate> }

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!response.ok) throw new Error(`${url} responded ${response.status}`)
  return (await response.json()) as T
}

/** Free, no key, updated daily. Tried in order: the second is a backup for the first. */
const SOURCES: RateSource[] = [
  {
    name: 'open.er-api.com',
    fetch: async (from, to) => {
      const response = await getJson<{
        result: string
        time_last_update_unix: number
        rates: Record<string, number>
      }>(`https://open.er-api.com/v6/latest/${from}`)
      const rate = response.rates?.[to]
      if (response.result !== 'success' || !rate) throw new Error(`no ${from}→${to} rate`)
      const date = new Date(response.time_last_update_unix * 1000).toISOString().slice(0, 10)
      return { from, to, rate, date, source: 'open.er-api.com' }
    },
  },
  {
    name: 'currency-api',
    fetch: async (from, to) => {
      const fromCurrencyCode = from.toLowerCase()
      const toCurrencyCode = to.toLowerCase()
      const response = await getJson<{ date: string } & Record<string, Record<string, number>>>(
        `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${fromCurrencyCode}.json`,
      )
      const rate = response[fromCurrencyCode]?.[toCurrencyCode]
      if (!rate) throw new Error(`no ${from}→${to} rate`)
      return { from, to, rate, date: response.date, source: 'fawazahmed0/currency-api' }
    },
  },
]

/** How many `to` one `from` is worth. Cached for 6 hours; an old rate beats no rate. */
export async function exchangeRate(from: string, to: string): Promise<ExchangeRate> {
  if (from === to) return { from, to, rate: 1, date: localToday(), source: 'same currency' }
  const key = `${from}-${to}`
  const cached = rates.get(key)
  if (cached && Date.now() - cached.fetchedAt < RATE_CACHE_MILLISECONDS) return cached.rate
  for (const source of SOURCES) {
    try {
      const rate = await source.fetch(from, to)
      rates.set(key, { rate, fetchedAt: Date.now() })
      return rate
    } catch (error) {
      console.error(`Exchange rate from ${source.name} failed:`, error)
    }
  }
  if (cached) return cached.rate
  throw new HTTPException(502, { message: 'Could not get the exchange rate right now' })
}

// ---------- Filling in missing prices ----------

const CHECK_INTERVAL_MILLISECONDS = 12 * 60 * 60 * 1000
const FIRST_CHECK_DELAY_MILLISECONDS = 30_000

/** One run per scope at a time: a second click (or the timer) joins the one in progress. */
const running = new Map<PriceFillScope, Promise<PriceCheckResult>>()

/**
 * Fill in Steam prices for Steam games that don't have one: upcoming ones only, or all of them.
 * Never overwrites a price.
 */
export function fillPrices(scope: PriceFillScope): Promise<PriceCheckResult> {
  const inProgress = running.get(scope)
  if (inProgress) return inProgress
  const fillTask = (async () => {
    const candidates = await db
      .select({ id: games.id, steamAppId: games.steamAppId, title: games.title })
      .from(games)
      .where(
        and(
          isNotNull(games.steamAppId),
          isNull(games.price),
          ...(scope === 'upcoming'
            ? [
                gt(games.releaseDate, localToday()),
                notInArray(games.status, ['completed', 'dropped']),
              ]
            : []),
        ),
      )
    const prices = await steamPrices(candidates.map((game) => game.steamAppId!))
    let filled = 0
    for (const game of candidates) {
      const price = prices.get(game.steamAppId!)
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
        .where(and(eq(games.id, game.id), isNull(games.price)))
        .returning({ id: games.id })
      if (updated.length) filled++
    }
    if (filled)
      console.log(`Prices filled from Steam (${scope}): ${filled} of ${candidates.length}`)
    const noPrice = candidates.filter((game) => !prices.has(game.steamAppId!)).length
    return { checked: candidates.length, filled, noPrice }
  })().finally(() => running.delete(scope))
  running.set(scope, fillTask)
  return fillTask
}

const checkInBackground = () =>
  void fillPrices('upcoming').catch((error) => console.error('Price check failed:', error))

/** First check shortly after start (not during it), then every 12 hours. */
export function startPriceWatch() {
  setTimeout(checkInBackground, FIRST_CHECK_DELAY_MILLISECONDS).unref()
  setInterval(checkInBackground, CHECK_INTERVAL_MILLISECONDS).unref()
}
