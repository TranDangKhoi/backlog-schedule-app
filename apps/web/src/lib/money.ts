import { DISPLAY_CURRENCY, salePrice, type GameStatus } from '@backlog/shared'
import { queryOptions, useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from './api'

/** Vietnamese number style for every currency: "1.799 ₴", "1.031.000 ₫". */
export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: currency === 'VND' ? 0 : 2,
  }).format(amount)
}

/** Converted amounts are estimates, so VND is rounded to the nearest 1.000 ₫. */
export function formatConverted(amount: number, currency: string) {
  return formatMoney(currency === 'VND' ? Math.round(amount / 1000) * 1000 : amount, currency)
}

export const rateQuery = (from: string, to = DISPLAY_CURRENCY) =>
  queryOptions({
    queryKey: ['prices', 'rate', from, to],
    queryFn: () => api.prices.rate(from, to),
    staleTime: 60 * 60_000, // rates change once a day
    retry: 1,
    enabled: from !== to,
  })

/**
 * Converts an amount to DISPLAY_CURRENCY (VND) at today's rate.
 * Returns null while the rate loads or if it can't be fetched (then only the original shows).
 */
export function useConverter(from: string) {
  const { data } = useQuery(rateQuery(from))
  if (from === DISPLAY_CURRENCY) return (amount: number) => amount
  return data ? (amount: number) => amount * data.rate : null
}

export type Priced = { price: number | null; priceCurrency: string; salePercent: number }

/** What you'd pay: the price after the sale, or null if there's no price. */
export const payPrice = (game: Priced) =>
  game.price == null ? null : salePrice(game.price, game.salePercent)

/**
 * Still to buy: not bought, and not a game you've finished with (completed or dropped).
 * These add up to the "Still to buy" totals.
 */
export const isToBuy = (game: { owned: boolean; status: GameStatus }) =>
  !game.owned && game.status !== 'completed' && game.status !== 'dropped'

/**
 * Converts amounts in any of `currencies` to DISPLAY_CURRENCY (VND). The converter returns null
 * for a currency whose rate hasn't loaded (or can't be fetched).
 */
export function useDisplayConverter(currencies: string[]) {
  const foreign = [...new Set(currencies)]
    .filter((currency) => currency !== DISPLAY_CURRENCY)
    .toSorted()
  const results = useQueries({ queries: foreign.map((currency) => rateQuery(currency)) })
  // Same rates → same function, so it can be a memo dependency (the Backlog table uses it).
  const known = JSON.stringify(
    foreign.map((currency, index) => [currency, results[index]?.data?.rate ?? null]),
  )
  return useMemo(() => {
    const rates = new Map<string, number>([[DISPLAY_CURRENCY, 1]])
    for (const [currency, rate] of JSON.parse(known) as [string, number | null][])
      if (rate != null) rates.set(currency, rate)
    return (amount: number, currency: string) => {
      const rate = rates.get(currency)
      return rate == null ? null : amount * rate
    }
  }, [known])
}

/**
 * What `games` cost together, after sales: per currency (usually just UAH) and all of it in
 * VND (`converted`, null while a rate loads). Games without a price are counted in `unpriced`.
 */
export function usePriceTotal(games: Priced[]) {
  const byCurrency = new Map<string, number>()
  let priced = 0
  for (const game of games) {
    const amountToPay = payPrice(game)
    if (amountToPay == null) continue
    priced++
    byCurrency.set(game.priceCurrency, (byCurrency.get(game.priceCurrency) ?? 0) + amountToPay)
  }
  const currencies = [...byCurrency.keys()]
  const convert = useDisplayConverter(currencies)
  let converted: number | null = 0
  for (const [currency, amount] of byCurrency) {
    const amountInDisplayCurrency = convert(amount, currency)
    converted =
      amountInDisplayCurrency == null || converted == null
        ? null
        : converted + amountInDisplayCurrency
  }
  return {
    priced,
    unpriced: games.length - priced,
    /** "1.799 ₴", or "1.799 ₴ + 20 US$" for mixed currencies. Empty when nothing is priced. */
    text: currencies
      .map((currency) => formatMoney(byCurrency.get(currency)!, currency))
      .join(' + '),
    /** In VND. Only worth showing when some of it was in another currency (`foreign`). */
    converted,
    foreign: currencies.some((currency) => currency !== DISPLAY_CURRENCY),
  }
}
