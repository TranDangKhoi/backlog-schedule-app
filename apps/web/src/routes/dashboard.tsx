import { PageHeader } from '@/components/app-layout'
import { GameCover, releaseCountdown } from '@/components/game-badges'
import { GameFormDialog } from '@/components/game-form-dialog'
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
import type { GameWithStats, ScheduleWithGame } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { CalendarClockIcon, CalendarPlusIcon, CheckIcon, PlusIcon } from 'lucide-react'

export function DashboardPage() {
  useDocumentTitle('Dashboard')
  const today = todayIso()
  const budget = useSettings((s) => s.dailyBudget)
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

  const count = (status: GameWithStats['status']) => games.filter((g) => g.status === status).length
  // Played hours are automatic: every scheduled day up to today counts.
  const playedLast7Days = dailyLoad(schedules, shiftIso(today, -6), today).reduce(
    (a, d) => a + d.total,
    0,
  )
  const plannedThisWeek = week.reduce((a, d) => a + d.total, 0)

  const playing = games.filter((g) => g.status === 'playing')
  // Plans that haven't started yet, soonest first (skipping games you've finished or dropped).
  const upNext = schedules
    .filter(
      (s) => s.startDate > today && s.gameStatus !== 'completed' && s.gameStatus !== 'dropped',
    )
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 5)
  // Games on your list that aren't out yet, next release first.
  const releasingSoon = games
    .filter(
      (g) =>
        g.releaseDate &&
        g.releaseDate > today &&
        g.status !== 'completed' &&
        g.status !== 'dropped',
    )
    .toSorted((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))
    .slice(0, 6)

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
        <GameFormDialog {...addGame.props} />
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
            {todayPlan.items.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-lg border p-2">
                <GameCover url={s.gameCoverUrl} title={s.gameTitle} />
                <div className="min-w-0 flex-1">
                  <Link
                    to="/games/$gameId"
                    params={{ gameId: s.gameId }}
                    className="block truncate font-medium hover:underline"
                  >
                    {s.gameTitle}
                  </Link>
                  <p className="text-xs text-muted-foreground">Counted as played automatically</p>
                </div>
                <span className="flex items-center gap-1 text-sm font-medium tabular-nums">
                  <CheckIcon className="size-4 text-emerald-600" />
                  {formatHours(s.hoursPerDay)}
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
            {playing.map((g) => (
              <PlayingRow key={g.id} game={g} schedules={schedules} />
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
            {upNext.map((s) => {
              const days = differenceInCalendarDays(parseISO(s.startDate), parseISO(today))
              return (
                <div key={s.id} className="flex items-center gap-3">
                  <GameCover url={s.gameCoverUrl} title={s.gameTitle} className="size-10" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/games/$gameId"
                      params={{ gameId: s.gameId }}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {s.gameTitle}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {formatDay(s.startDate, 'MMM d')} – {formatDay(s.endDate, 'MMM d')} ·{' '}
                      {formatHours(s.hoursPerDay)}/day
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

      {releasingSoon.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClockIcon className="size-5 text-sky-600 dark:text-sky-400" /> Releasing soon
            </CardTitle>
            <CardDescription>
              Games on your list that aren't out yet. They can be scheduled from release day.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {releasingSoon.map((g) => (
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
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <GameFormDialog {...addGame.props} />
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

function WeekLoad({ week, budget }: { week: DayLoad<ScheduleWithGame>[]; budget: number }) {
  // Scale bars so the budget line and the busiest day both fit.
  const max = Math.max(budget, ...week.map((d) => d.total)) || 1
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
                {day.items.map((s) => (
                  <Tooltip key={s.id}>
                    <TooltipTrigger asChild>
                      <div
                        className={cn('h-full border-r border-background/50', gameColor(s.gameId))}
                        style={{ width: `${(s.hoursPerDay / max) * 100}%` }}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      {s.gameTitle} · {formatHours(s.hoursPerDay)}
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
  const pct = progressPercent(game)
  const remaining = remainingHours(game)
  const finish =
    remaining != null
      ? projectFinishDate(
          remaining,
          schedules.filter((s) => s.gameId === game.id),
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
        {pct != null && <Progress value={pct} className="h-1.5" />}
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
