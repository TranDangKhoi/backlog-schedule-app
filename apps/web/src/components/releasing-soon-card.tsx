import { DISPLAY_CURRENCY, type GameWithStats } from '@backlog/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarClockIcon, CheckIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { GameCover, NotBoughtBadge, releaseCountdown } from '@/components/game-badges'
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
import { formatConverted, isToBuy, usePriceTotal } from '@/lib/money'
import { formatDay } from '@/lib/schedule'

/**
 * Upcoming games (release date in the future), next release first, each with its price and
 * whether you've pre-purchased it, plus what the ones still to buy cost together.
 */
export function ReleasingSoonCard({ games, today }: { games: GameWithStats[]; today: string }) {
  const upcoming = games
    .filter(
      (game) =>
        game.releaseDate &&
        game.releaseDate > today &&
        game.status !== 'completed' &&
        game.status !== 'dropped',
    )
    .toSorted((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))

  const toBuy = upcoming.filter(isToBuy)
  const total = usePriceTotal(toBuy)
  const canCheck = upcoming.some((game) => game.steamAppId && game.price == null)

  const queryClient = useQueryClient()
  const check = useMutation({
    mutationFn: api.prices.check,
    onSuccess: ({ checked, filled }) => {
      if (filled) toast.success(`Found Steam prices for ${filled} of ${checked} games`)
      else
        toast.info('No new prices on Steam yet', {
          description:
            'Pre-purchases appear when the publisher opens them. Checked again every 12 hours.',
        })
      return queryClient.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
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
        {upcoming.map((game) => (
          <div key={game.id} className="flex items-center gap-3">
            <GameCover url={game.coverUrl} title={game.title} className="h-10 w-20" />
            <div className="min-w-0 flex-1">
              <Link
                to="/games/$gameId"
                params={{ gameId: game.id }}
                className="block truncate text-sm font-medium hover:underline"
              >
                {game.title}
              </Link>
              <p className="text-xs text-muted-foreground">
                {formatDay(game.releaseDate!, 'EEE, MMM d, yyyy')} ·{' '}
                {releaseCountdown(game.releaseDate!, today)}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {game.price != null ? (
                  <PriceTag game={game} className="text-xs" />
                ) : (
                  <span className="text-xs text-muted-foreground italic">No price yet</span>
                )}
                {isToBuy(game) ? (
                  <NotBoughtBadge />
                ) : (
                  <span className="inline-flex items-center gap-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                    <CheckIcon className="size-3" /> Pre-purchased
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </CardContent>
      {total.priced > 0 && (
        <CardFooter className="flex-wrap gap-x-2 border-t text-sm">
          <span className="text-muted-foreground">
            Still to buy, {total.priced} game{total.priced === 1 ? '' : 's'}:
          </span>
          <span className="font-semibold tabular-nums">{total.text}</span>
          {total.foreign && total.converted != null && (
            <span className="text-muted-foreground tabular-nums">
              ≈ {formatConverted(total.converted, DISPLAY_CURRENCY)}
            </span>
          )}
          {total.unpriced > 0 && (
            <span className="text-xs text-muted-foreground">
              (+{total.unpriced} without a price)
            </span>
          )}
        </CardFooter>
      )}
    </Card>
  )
}
