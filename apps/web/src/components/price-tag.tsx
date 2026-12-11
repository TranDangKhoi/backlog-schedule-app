import { DISPLAY_CURRENCY } from '@backlog/shared'
import { formatConverted, formatMoney, payPrice, useConverter, type Priced } from '@/lib/money'
import { cn } from '@/lib/utils'

/**
 * "1.799 ₴ −25% 1.349 ₴ ≈ 773.000 ₫": the full price struck through when there's a sale,
 * what you pay, and roughly what that is in VND. Renders nothing when there's no price.
 */
export function PriceTag({
  game,
  className,
  converted = true,
}: {
  game: Priced
  className?: string
  /** Show the ≈ VND part. */
  converted?: boolean
}) {
  const convert = useConverter(game.priceCurrency)
  const amountToPay = payPrice(game)
  if (game.price == null || amountToPay == null) return null
  const currency = game.priceCurrency
  return (
    <span className={cn('inline-flex flex-wrap items-baseline gap-x-1.5 tabular-nums', className)}>
      {game.salePercent > 0 && (
        <>
          <s className="text-muted-foreground">{formatMoney(game.price, currency)}</s>
          <span className="rounded bg-emerald-500/15 px-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            −{game.salePercent}%
          </span>
        </>
      )}
      <span className="font-medium">
        {amountToPay === 0 ? 'Free' : formatMoney(amountToPay, currency)}
      </span>
      {converted && convert && amountToPay > 0 && currency !== DISPLAY_CURRENCY && (
        <span className="text-muted-foreground">
          ≈ {formatConverted(convert(amountToPay), DISPLAY_CURRENCY)}
        </span>
      )}
    </span>
  )
}
