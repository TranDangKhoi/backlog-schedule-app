import { DISPLAY_CURRENCY, salePrice } from '@backlog/shared'
import { queryOptions, useQuery } from '@tanstack/react-query'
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
export const payPrice = (g: Priced) => (g.price == null ? null : salePrice(g.price, g.salePercent))
