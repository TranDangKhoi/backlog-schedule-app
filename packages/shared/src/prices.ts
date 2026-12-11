/**
 * Game prices. They're kept in the currency you actually pay in (your Steam store's), and shown
 * converted to the currency you think in, at the day's exchange rate.
 *
 * To use another Steam store, change STORE_COUNTRY and STORE_CURRENCY (e.g. 'US' / 'USD').
 */

/** Steam store region that prices are read from (two-letter country code). */
export const STORE_COUNTRY = 'UA'
/** Currency of that store, and the default for prices you type in yourself. */
export const STORE_CURRENCY = 'UAH'
/** Currency prices are converted to for display. */
export const DISPLAY_CURRENCY = 'VND'

/** Price after a `salePercent` discount, rounded to 2 decimals. */
export const salePrice = (price: number, salePercent: number) =>
  Math.round(price * (100 - salePercent)) / 100

/** A game's price on Steam, in currency units (not cents). */
export type SteamPrice = {
  currency: string
  /** Full price. */
  initial: number
  /** Price right now (lower during a sale or pre-purchase discount). */
  final: number
  discountPercent: number
}

/** How many `to` you get for one `from`, e.g. 1 UAH = 573 VND. */
export type ExchangeRate = {
  from: string
  to: string
  rate: number
  /** Day the rate was published (YYYY-MM-DD). */
  date: string
  source: string
}

/** Which games "Fill prices from Steam" looks at: only upcoming ones, or every game. */
export type PriceFillScope = 'upcoming' | 'all'

/**
 * Result of filling prices from Steam: Steam games without a price that were checked, how many
 * got one, and how many Steam has no price for (free, not out yet, or not sold in your region).
 */
export type PriceCheckResult = { checked: number; filled: number; noPrice: number }
