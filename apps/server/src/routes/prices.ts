import {
  DISPLAY_CURRENCY,
  STORE_CURRENCY,
  type ExchangeRate,
  type PriceCheckResult,
} from '@backlog/shared'
import { Hono } from 'hono'
import { z } from 'zod'
import { validate } from '../lib'
import { exchangeRate, fillPrices } from '../prices'

const Currency = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code')

export const pricesRoutes = new Hono()
  /** Exchange rate, e.g. ?from=UAH&to=VND (those are the defaults). */
  .get(
    '/rate',
    validate(
      'query',
      z.object({
        from: Currency.default(STORE_CURRENCY),
        to: Currency.default(DISPLAY_CURRENCY),
      }),
    ),
    async (context) => {
      const { from, to } = context.req.valid('query')
      return context.json<ExchangeRate>(await exchangeRate(from, to))
    },
  )

  /**
   * Fill in Steam prices for Steam games that have none yet (see ../prices.ts).
   * ?scope=upcoming (default) or ?scope=all.
   */
  .post(
    '/check',
    validate('query', z.object({ scope: z.enum(['upcoming', 'all']).default('upcoming') })),
    async (context) =>
      context.json<PriceCheckResult>(await fillPrices(context.req.valid('query').scope)),
  )
