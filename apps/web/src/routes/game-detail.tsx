import { PageHeader } from '@/components/app-layout'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  GameCover,
  isUnreleased,
  NotBoughtBadge,
  PriorityLabel,
  releaseCountdown,
} from '@/components/game-badges'
import { GameFormDialog } from '@/components/game-form-dialog'
import { PriceTag } from '@/components/price-tag'
import { ScheduleFormDialog } from '@/components/schedule-form-dialog'
import { GameDetailSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useDialog } from '@/hooks/use-dialog'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { STATUS_META, gameColor } from '@/lib/game-meta'
import {
  gameQueries,
  useDeleteGame,
  useDeleteSchedule,
  useFinishGame,
  useSetOwned,
  useUpdateGame,
} from '@/lib/queries'
import { isToBuy } from '@/lib/money'
import {
  WEEKDAY_LABELS,
  formatDay,
  formatHours,
  progressPercent,
  projectFinishDate,
  remainingHours,
  scheduleTotals,
  shiftIso,
  todayIso,
} from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { GAME_STATUSES, type GameStatus, type Schedule } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  CalendarPlusIcon,
  CheckIcon,
  ExternalLinkIcon,
  PencilIcon,
  PlusIcon,
  TagIcon,
  Trash2Icon,
  TrophyIcon,
} from 'lucide-react'

const route = getRouteApi('/games/$gameId')

export function GameDetailPage() {
  const { gameId } = route.useParams()
  const navigate = useNavigate()
  const { data: game, isPending, isError } = useQuery(gameQueries.detail(gameId))
  const updateGame = useUpdateGame()
  const deleteGame = useDeleteGame()
  const finishGame = useFinishGame()
  const deleteSchedule = useDeleteSchedule()
  const setOwned = useSetOwned()

  const editDialog = useDialog()
  const scheduleDialog = useDialog<Schedule | undefined>()
  useDocumentTitle(isPending ? undefined : (game?.title ?? 'Game not found'))

  if (isPending) return <GameDetailSkeleton />
  if (isError || !game)
    return (
      <div className="grid justify-items-start gap-3">
        <p>Game not found.</p>
        <Button variant="outline" asChild>
          <Link to="/games">Back to backlog</Link>
        </Button>
      </div>
    )

  const today = todayIso()
  const percentComplete = progressPercent(game)
  const remaining = remainingHours(game)
  const finish = remaining != null ? projectFinishDate(remaining, game.schedules) : null
  // Hours still to come (today already counts as played).
  const tomorrow = shiftIso(today, 1)
  const futurePlanned = game.schedules
    .filter((plan) => plan.endDate >= tomorrow)
    .reduce(
      (sum, plan) =>
        sum +
        scheduleTotals({
          ...plan,
          startDate: plan.startDate > tomorrow ? plan.startDate : tomorrow,
        }).hours,
      0,
    )

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-2 -ml-2" asChild>
        <Link to="/games">
          <ArrowLeftIcon /> Backlog
        </Link>
      </Button>

      <div className="mb-6 flex flex-wrap items-start gap-4">
        <GameCover url={game.coverUrl} title={game.title} className="h-24 w-52 rounded-lg" />
        <div className="min-w-0 flex-1">
          <PageHeader
            title={game.title}
            description={[game.platform, game.genre].filter(Boolean).join(' · ') || undefined}
          >
            {game.status !== 'completed' && (
              <Button
                variant="outline"
                disabled={finishGame.isPending}
                onClick={() => finishGame.mutate(game.id)}
                title="Mark as completed and end its schedule today"
              >
                <TrophyIcon /> Finished early
              </Button>
            )}
            <Button variant="outline" onClick={() => scheduleDialog.show(undefined)}>
              <CalendarPlusIcon /> Schedule
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Edit"
              onClick={() => editDialog.show(true)}
            >
              <PencilIcon />
            </Button>
            <ConfirmDialog
              title={`Delete ${game.title}?`}
              description="This also deletes its schedules. This can't be undone."
              onConfirm={() =>
                deleteGame.mutate(game.id, { onSuccess: () => navigate({ to: '/games' }) })
              }
            >
              <Button variant="destructive" size="icon" aria-label="Delete">
                <Trash2Icon />
              </Button>
            </ConfirmDialog>
          </PageHeader>
          <div className="-mt-3 flex flex-wrap items-center gap-3">
            <Select
              value={game.status}
              onValueChange={(selectedStatus) =>
                updateGame.mutate({ id: game.id, data: { status: selectedStatus as GameStatus } })
              }
            >
              <SelectTrigger
                size="sm"
                className={cn('w-36 border-transparent', STATUS_META[game.status].className)}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GAME_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {STATUS_META[status].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground">
              Priority: <PriorityLabel priority={game.priority} />
            </span>
            {game.releaseDate && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-sm',
                  isUnreleased(game.releaseDate)
                    ? 'font-medium text-sky-700 dark:text-sky-300'
                    : 'text-muted-foreground',
                )}
              >
                <CalendarClockIcon className="size-3.5" />
                {isUnreleased(game.releaseDate)
                  ? `Releases ${formatDay(game.releaseDate, 'MMM d, yyyy')} · ${releaseCountdown(game.releaseDate)}`
                  : `Released ${formatDay(game.releaseDate, 'MMM d, yyyy')}`}
              </span>
            )}
            {game.price != null && (
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <TagIcon className="size-3.5" />
                <PriceTag game={game} className="text-foreground" />
              </span>
            )}
            {isToBuy(game) ? (
              <span className="inline-flex items-center gap-1.5">
                <NotBoughtBadge />
                <Button variant="outline" size="xs" onClick={() => setOwned(game, true)}>
                  Mark as bought
                </Button>
              </span>
            ) : (
              game.owned && (
                <span className="inline-flex items-center gap-1.5 text-sm">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckIcon className="size-3.5" /> Bought
                  </span>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    onClick={() => setOwned(game, false)}
                  >
                    Mark as not bought
                  </button>
                </span>
              )
            )}
            {game.steamAppId && (
              <a
                href={`https://store.steampowered.com/app/${game.steamAppId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                Steam Store <ExternalLinkIcon className="size-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Progress</CardTitle>
            <CardDescription>
              {formatHours(game.playedHours)} played
              {game.estimatedHours != null && ` of ~${formatHours(game.estimatedHours)}`}
              <span className="block text-xs">Counted from your schedules, through today</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {percentComplete != null && (
              <div className="grid gap-1">
                <Progress value={percentComplete} />
                <span className="text-xs text-muted-foreground">{percentComplete}%</span>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-y-2">
              <dt className="text-muted-foreground">Remaining</dt>
              <dd className="text-right">{remaining == null ? '—' : formatHours(remaining)}</dd>
              <dt className="text-muted-foreground">Scheduled ahead</dt>
              <dd className="text-right">{formatHours(futurePlanned)}</dd>
              <dt className="text-muted-foreground">Projected finish</dt>
              <dd className="text-right">
                {remaining == null
                  ? 'Add an estimate'
                  : remaining === 0
                    ? 'Estimate reached'
                    : finish
                      ? formatDay(finish, 'MMM d, yyyy')
                      : 'Not enough scheduled'}
              </dd>
            </dl>
            {remaining != null && remaining > 0 && !finish && (
              <Button variant="outline" size="sm" onClick={() => scheduleDialog.show(undefined)}>
                <CalendarPlusIcon /> Schedule the remaining{' '}
                {formatHours(Math.max(0, remaining - futurePlanned))}
              </Button>
            )}
            {game.status !== 'completed' && remaining === 0 && (
              <Button
                size="sm"
                onClick={() => updateGame.mutate({ id: game.id, data: { status: 'completed' } })}
              >
                Mark as completed
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Schedule</CardTitle>
            <CardDescription>When you plan to play this game</CardDescription>
            <CardAction>
              <Button size="sm" variant="outline" onClick={() => scheduleDialog.show(undefined)}>
                <PlusIcon /> Add
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {game.schedules.length === 0 && (
              <p className="text-sm text-muted-foreground">Not scheduled yet.</p>
            )}
            {game.schedules.map((plan) => {
              const totals = scheduleTotals(plan)
              const phase =
                plan.endDate < today ? 'Past' : plan.startDate > today ? 'Upcoming' : 'Active'
              return (
                <div key={plan.id} className="flex items-center gap-3 rounded-lg border p-3">
                  <div className={cn('h-10 w-1 rounded-full', gameColor(game.id))} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {formatDay(plan.startDate, 'MMM d')} –{' '}
                      {formatDay(plan.endDate, 'MMM d, yyyy')}
                      <Badge
                        variant={phase === 'Active' ? 'default' : 'secondary'}
                        className="ml-2"
                      >
                        {phase}
                      </Badge>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatHours(plan.hoursPerDay)}/day ·{' '}
                      {plan.weekdays.length === 7
                        ? 'every day'
                        : plan.weekdays
                            .map((weekdayNumber) => WEEKDAY_LABELS[weekdayNumber])
                            .join(', ')}{' '}
                      · {totals.days} days, {formatHours(totals.hours)} total
                    </p>
                    {plan.note && <p className="mt-1 text-sm">{plan.note}</p>}
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label="View in calendar" asChild>
                    <Link
                      to="/calendar"
                      search={{ month: plan.startDate.slice(0, 7), game: game.id }}
                      title="View in calendar"
                    >
                      <CalendarDaysIcon />
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Edit schedule"
                    onClick={() => scheduleDialog.show(plan)}
                  >
                    <PencilIcon />
                  </Button>
                  <ConfirmDialog
                    title="Remove this schedule?"
                    onConfirm={() => deleteSchedule.mutate(plan.id)}
                  >
                    <Button variant="ghost" size="icon-sm" aria-label="Delete schedule">
                      <Trash2Icon />
                    </Button>
                  </ConfirmDialog>
                </div>
              )
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notes</CardTitle>
          </CardHeader>
          <CardContent>
            {game.notes ? (
              <p className="text-sm whitespace-pre-wrap">{game.notes}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No notes.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <GameFormDialog {...editDialog.props} game={game} />
      <ScheduleFormDialog
        {...scheduleDialog.props}
        gameId={game.id}
        schedule={scheduleDialog.data}
      />
    </>
  )
}
