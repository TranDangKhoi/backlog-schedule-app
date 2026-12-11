import { DISPLAY_CURRENCY, type GameWithStats } from '@backlog/shared'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarClockIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { GameCover, releaseCountdown } from '@/components/game-badges'
import { PriceTag } from '@/components/price-tag'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { api } from '@/lib/api'
import { formatConverted, formatMoney, payPrice, rateQuery } from '@/lib/money'
import { formatDay } from '@/lib/schedule'

/**
 * Upcoming games (release date in the future), next release first, each with its price,
 * plus what they'd cost all together.
 */
export function ReleasingSoonCard({ games, today }: { games: GameWithStats[]; today: string }) {
  const upcoming = games
    .filter(
      (g) =>
        g.releaseDate &&
        g.releaseDate > today &&
        g.status !== 'completed' &&
        g.status !== 'dropped',
    )
    .toSorted((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))

  // Totals per currency (usually just UAH), then all of it in VND.
  const totals = new Map<string, number>()
  for (const g of upcoming) {
    const pay = payPrice(g)
    if (pay != null) totals.set(g.priceCurrency, (totals.get(g.priceCurrency) ?? 0) + pay)
  }
  const currencies = [...totals.keys()]
  const rates = useQueries({ queries: currencies.map((c) => rateQuery(c)) })
  const totalConverted = currencies.every((c, i) => c === DISPLAY_CURRENCY || rates[i]?.data)
    ? currencies.reduce(
        (sum, c, i) => sum + totals.get(c)! * (c === DISPLAY_CURRENCY ? 1 : rates[i]!.data!.rate),
        0,
      )
    : null
  const priced = upcoming.filter((g) => g.price != null).length
  const canCheck = upcoming.some((g) => g.steamAppId && g.price == null)

  const qc = useQueryClient()
  const check = useMutation({
    mutationFn: api.prices.check,
    onSuccess: ({ checked, filled }) => {
      if (filled) toast.success(`Found Steam prices for ${filled} of ${checked} games`)
      else
        toast.info('No new prices on Steam yet', {
          description:
            'Pre-purchases appear when the publisher opens them. Checked again every 12 hours.',
        })
      return qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
  })

  if (upcoming.length === 0) return null

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClockIcon className="size-5 text-sky-600 dark:text-sky-400" /> Releasing soon
        </CardTitle>
        <CardDescription>
          Games on your list that aren't out yet. They can be scheduled from release day.
        </CardDescription>
        {canCheck && (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              disabled={check.isPending}
              onClick={() => check.mutate()}
              title="Fill in prices for upcoming Steam games that don't have one yet"
            >
              <RefreshCwIcon className={check.isPending ? 'animate-spin' : undefined} />
              {check.isPending ? 'Checking…' : 'Check Steam prices'}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {upcoming.map((g) => (
          <div key={g.id} className="flex items-center gap-3">
            <GameCover url={g.coverUrl} title={g.title} className="h-10 w-20" />
            <div className="min-w-0 flex-1">
              <Link
                to="/games/$gameId"
                params={{ gameId: g.id }}
                className="block truncate text-sm font-medium hover:underline"
              >
                {g.title}
              </Link>
              <p className="text-xs text-muted-foreground">
                {formatDay(g.releaseDate!, 'EEE, MMM d, yyyy')} ·{' '}
                {releaseCountdown(g.releaseDate!, today)}
              </p>
              {g.price != null ? (
                <PriceTag game={g} className="text-xs" />
              ) : (
                <p className="text-xs text-muted-foreground italic">No price yet</p>
              )}
            </div>
          </div>
        ))}
      </CardContent>
      {priced > 0 && (
        <CardFooter className="flex-wrap gap-x-2 border-t text-sm">
          <span className="text-muted-foreground">
            Total for {priced} game{priced === 1 ? '' : 's'}:
          </span>
          <span className="font-semibold tabular-nums">
            {currencies.map((c) => formatMoney(totals.get(c)!, c)).join(' + ')}
          </span>
          {totalConverted != null &&
            !(currencies.length === 1 && currencies[0] === DISPLAY_CURRENCY) && (
              <span className="text-muted-foreground tabular-nums">
                ≈ {formatConverted(totalConverted, DISPLAY_CURRENCY)}
              </span>
            )}
          {priced < upcoming.length && (
            <span className="text-xs text-muted-foreground">
              ({upcoming.length - priced} without a price)
            </span>
          )}
        </CardFooter>
      )}
    </Card>
  )
}
