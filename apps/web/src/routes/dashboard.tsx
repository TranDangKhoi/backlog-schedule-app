import { PageHeader } from '@/components/app-layout'
import { GameCover } from '@/components/game-badges'
import { GameDialog } from '@/components/game-dialog'
import { ReleasingSoonCard } from '@/components/releasing-soon-card'
import { ScheduleFormDialog } from '@/components/schedule-form-dialog'
import { DashboardSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDialog } from '@/hooks/use-dialog'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { gameColor } from '@/lib/game-meta'
import { formatConverted, formatMoney, isToBuy, usePriceTotal } from '@/lib/money'
import { gameQueries, scheduleQueries } from '@/lib/queries'
import {
  dailyLoad,
  type DayLoad,
  formatDay,
  formatHours,
  progressPercent,
  projectFinishDate,
  remainingHours,
  shiftIso,
  todayIso,
} from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { useSettings } from '@/store/settings'
import { DISPLAY_CURRENCY, type GameWithStats, type ScheduleWithGame } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { CalendarPlusIcon, CheckIcon, PlusIcon, ShoppingCartIcon } from 'lucide-react'

export function DashboardPage() {
  useDocumentTitle('Dashboard')
  const today = todayIso()
  const budget = useSettings((settings) => settings.dailyBudget)
  const gamesQuery = useQuery(gameQueries.list())
  const schedulesQuery = useQuery(scheduleQueries.list())

  const addGame = useDialog()
  const scheduleDialog = useDialog<number | undefined>()

  // Wait for everything, otherwise the page briefly shows zeros and "nothing scheduled".
  if (gamesQuery.isPending || schedulesQuery.isPending) {
    return <DashboardSkeleton />
  }
  const games = gamesQuery.data ?? []
  const schedules = schedulesQuery.data ?? []

  const week = dailyLoad(schedules, today, shiftIso(today, 6))
  const todayPlan = week[0]!

  const count = (status: GameWithStats['status']) =>
    games.filter((game) => game.status === status).length
  // Played hours are automatic: every scheduled day up to today counts.
  const playedLast7Days = dailyLoad(schedules, shiftIso(today, -6), today).reduce(
    (runningTotal, day) => runningTotal + day.total,
    0,
  )
  const plannedThisWeek = week.reduce((runningTotal, day) => runningTotal + day.total, 0)

  const playing = games.filter((game) => game.status === 'playing')
  // Plans that haven't started yet, soonest first (skipping games you've finished or dropped).
  const upNext = schedules
    .filter(
      (plan) =>
        plan.startDate > today && plan.gameStatus !== 'completed' && plan.gameStatus !== 'dropped',
    )
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 5)

  if (games.length === 0) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <Card className="items-center py-16 text-center">
          <CardContent className="grid justify-items-center gap-3">
            <p className="text-lg font-medium">Your backlog is empty</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add the games you want to play, then schedule when and how long you'll play each one.
            </p>
            <Button onClick={() => addGame.show(true)}>
              <PlusIcon /> Add your first game
            </Button>
          </CardContent>
        </Card>
        <GameDialog {...addGame.props} />
      </>
    )
  }

  return (
    <>
      <PageHeader title="Dashboard" description={formatDay(today, 'EEEE, MMMM d')}>
        <Button variant="outline" onClick={() => addGame.show(true)}>
          <PlusIcon /> Add game
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Playing" value={count('playing')} to="/games" status="playing" />
        <Stat label="In backlog" value={count('backlog')} to="/games" status="backlog" />
        <Stat label="Completed" value={count('completed')} to="/games" status="completed" />
        <Card>
          <CardHeader>
            <CardDescription>Last 7 days played</CardDescription>
            <CardTitle className="text-3xl">{formatHours(playedLast7Days)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {formatHours(plannedThisWeek)} planned for the next 7 days
          </CardContent>
        </Card>
        <ToBuyCard games={games} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Today's plan</CardTitle>
            <CardDescription>
              {todayPlan.items.length
                ? `${formatHours(todayPlan.total)} planned · budget ${formatHours(budget)}`
                : 'Nothing scheduled today. Enjoy the free time, or schedule something.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {todayPlan.items.map((plan) => (
              <div key={plan.id} className="flex items-center gap-3 rounded-lg border p-2">
                <GameCover url={plan.gameCoverUrl} title={plan.gameTitle} />
                <div className="min-w-0 flex-1">
                  <Link
                    to="/games/$gameId"
                    params={{ gameId: plan.gameId }}
                    className="block truncate font-medium hover:underline"
                  >
                    {plan.gameTitle}
                  </Link>
                  <p className="text-xs text-muted-foreground">Counted as played automatically</p>
                </div>
                <span className="flex items-center gap-1 text-sm font-medium tabular-nums">
                  <CheckIcon className="size-4 text-emerald-600" />
                  {formatHours(plan.hoursPerDay)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Next 7 days</CardTitle>
            <CardDescription>
              Planned hours vs. your {formatHours(budget)}/day budget
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WeekLoad week={week} budget={budget} />
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Currently playing</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {playing.length === 0 && (
              <p className="text-sm text-muted-foreground">No games in progress.</p>
            )}
            {playing.map((game) => (
              <PlayingRow key={game.id} game={game} schedules={schedules} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Up next</CardTitle>
            <CardDescription>Your scheduled games that haven't started yet</CardDescription>
            <CardAction>
              <Button variant="link" size="sm" asChild>
                <Link to="/calendar">Calendar</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {upNext.length === 0 && (
              <div className="grid justify-items-start gap-2">
                <p className="text-sm text-muted-foreground">Nothing scheduled ahead.</p>
                <Button size="sm" variant="outline" onClick={() => scheduleDialog.show(undefined)}>
                  <CalendarPlusIcon /> Schedule a game
                </Button>
              </div>
            )}
            {upNext.map((plan) => {
              const days = differenceInCalendarDays(parseISO(plan.startDate), parseISO(today))
              return (
                <div key={plan.id} className="flex items-center gap-3">
                  <GameCover url={plan.gameCoverUrl} title={plan.gameTitle} className="size-10" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/games/$gameId"
                      params={{ gameId: plan.gameId }}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {plan.gameTitle}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {formatDay(plan.startDate, 'MMM d')} – {formatDay(plan.endDate, 'MMM d')} ·{' '}
                      {formatHours(plan.hoursPerDay)}/day
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {days === 1 ? 'tomorrow' : `in ${days} days`}
                  </span>
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>

      <ReleasingSoonCard games={games} today={today} />

      <GameDialog {...addGame.props} />
      <ScheduleFormDialog {...scheduleDialog.props} gameId={scheduleDialog.data} />
    </>
  )
}

function Stat({
  label,
  value,
  to,
  status,
}: {
  label: string
  value: number
  to: '/games'
  status: GameWithStats['status']
}) {
  return (
    <Link to={to} search={{ status }}>
      <Card className="h-full transition-colors hover:bg-muted/50">
        <CardHeader>
          <CardDescription>{label}</CardDescription>
          <CardTitle className="text-3xl">{value}</CardTitle>
        </CardHeader>
      </Card>
    </Link>
  )
}

/** What the games you haven't bought yet cost together. Opens them on the Backlog page. */
function ToBuyCard({ games }: { games: GameWithStats[] }) {
  const toBuy = games.filter(isToBuy)
  const total = usePriceTotal(toBuy)
  const headline =
    toBuy.length === 0
      ? formatMoney(0, DISPLAY_CURRENCY)
      : total.priced === 0
        ? '—'
        : total.foreign && total.converted != null
          ? formatConverted(total.converted, DISPLAY_CURRENCY)
          : total.text
  const details =
    toBuy.length === 0
      ? ["You've bought every game on your list"]
      : [
          `${toBuy.length} game${toBuy.length === 1 ? '' : 's'}`,
          total.foreign && total.priced > 0 && total.text,
          total.unpriced > 0 && `${total.unpriced} without a price`,
        ]
  return (
    <Link to="/games" search={{ toBuy: true }} className="sm:col-span-2 lg:col-span-1">
      <Card className="h-full transition-colors hover:bg-muted/50">
        <CardHeader>
          <CardDescription className="flex items-center gap-1.5">
            <ShoppingCartIcon className="size-3.5" /> Still to buy
          </CardDescription>
          <CardTitle className="text-3xl tabular-nums">{headline}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          {details.filter(Boolean).join(' · ')}
        </CardContent>
      </Card>
    </Link>
  )
}

function WeekLoad({ week, budget }: { week: DayLoad<ScheduleWithGame>[]; budget: number }) {
  // Scale bars so the budget line and the busiest day both fit.
  const max = Math.max(budget, ...week.map((day) => day.total)) || 1
  return (
    <div className="grid gap-2">
      {week.map((day) => {
        const over = day.total > budget
        return (
          <div
            key={day.date}
            className="grid grid-cols-[3.5rem_1fr_2.5rem] items-center gap-2 text-sm"
          >
            <span className="text-muted-foreground">{formatDay(day.date, 'EEE d')}</span>
            <div className="relative h-5 overflow-hidden rounded bg-muted">
              <div className="flex h-full">
                {day.items.map((plan) => (
                  <Tooltip key={plan.id}>
                    <TooltipTrigger asChild>
                      <div
                        className={cn(
                          'h-full border-r border-background/50',
                          gameColor(plan.gameId),
                        )}
                        style={{ width: `${(plan.hoursPerDay / max) * 100}%` }}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      {plan.gameTitle} · {formatHours(plan.hoursPerDay)}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
              <div
                className="absolute inset-y-0 border-r-2 border-dashed border-foreground/40"
                style={{ left: `${(budget / max) * 100}%` }}
              />
            </div>
            <span
              className={cn('text-right tabular-nums', over && 'font-semibold text-destructive')}
            >
              {formatHours(day.total)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function PlayingRow({ game, schedules }: { game: GameWithStats; schedules: ScheduleWithGame[] }) {
  const percentComplete = progressPercent(game)
  const remaining = remainingHours(game)
  const finish =
    remaining != null
      ? projectFinishDate(
          remaining,
          schedules.filter((plan) => plan.gameId === game.id),
        )
      : null

  return (
    <div className="flex items-center gap-3">
      <GameCover url={game.coverUrl} title={game.title} />
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <Link
            to="/games/$gameId"
            params={{ gameId: game.id }}
            className="truncate font-medium hover:underline"
          >
            {game.title}
          </Link>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatHours(game.playedHours)}
            {game.estimatedHours != null && ` / ${formatHours(game.estimatedHours)}`}
          </span>
        </div>
        {percentComplete != null && <Progress value={percentComplete} className="h-1.5" />}
        <p className="text-xs text-muted-foreground">
          {remaining == null
            ? 'No length estimate'
            : remaining === 0
              ? 'Estimate reached, are you done?'
              : finish
                ? `On track to finish around ${formatDay(finish)}`
                : `${formatHours(remaining)} left, not enough time scheduled`}
        </p>
      </div>
    </div>
  )
}
