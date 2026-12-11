import type { ScheduleWithGame } from '@backlog/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { addMonths, differenceInCalendarDays, endOfMonth, format, parseISO } from 'date-fns'
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PageHeader } from '@/components/app-layout'
import { CloseGapsButton } from '@/components/close-gaps-button'
import { GameCover } from '@/components/game-badges'
import { ScheduleFormDialog } from '@/components/schedule-form-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useDialog } from '@/hooks/use-dialog'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { gameColor } from '@/lib/game-meta'
import { scheduleQueries } from '@/lib/queries'
import {
  WEEKDAY_LABELS,
  calendarRange,
  dailyLoad,
  describeWeekdays,
  formatDay,
  formatHours,
  toIso,
  todayIso,
} from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { useSettings } from '@/store/settings'

const route = getRouteApi('/calendar')
const MAX_CHIPS = 3
const NO_SCHEDULES: ScheduleWithGame[] = []

const formatRange = (dateRange: { startDate: string; endDate: string }) =>
  `${formatDay(dateRange.startDate, 'MMM d')} – ${formatDay(dateRange.endDate, 'MMM d')}`

/** "Playing now", "Starts in 3 days", "Done"… relative to today. */
function phaseLabel(dateRange: { startDate: string; endDate: string }, today: string) {
  const days = (iso: string) => differenceInCalendarDays(parseISO(iso), parseISO(today))
  if (dateRange.endDate < today) return 'Done'
  if (dateRange.startDate > today) {
    const daysUntilStart = days(dateRange.startDate)
    return daysUntilStart === 1 ? 'Starts tomorrow' : `Starts in ${daysUntilStart} days`
  }
  const left = days(dateRange.endDate)
  return left === 0 ? 'Last day today' : `Playing now · ${left} day${left > 1 ? 's' : ''} left`
}

export function CalendarPage() {
  const { month, game: focusedGame } = route.useSearch()
  const navigate = useNavigate({ from: '/calendar' })
  const budget = useSettings((settings) => settings.dailyBudget)
  const weekStartsOn = useSettings((settings) => settings.weekStartsOn)
  const scheduleDialog = useDialog<string | undefined>()
  // Hovering a game (chip or legend) highlights all of its days; clicking pins it (in the URL).
  const [hoveredGame, setHoveredGame] = useState<number | null>(null)
  const [finderOpen, setFinderOpen] = useState(false)
  const activeGame = hoveredGame ?? focusedGame ?? null

  const today = todayIso()
  const { monthStart, from, to } = calendarRange(month, weekStartsOn)
  const thisMonth = format(monthStart, 'yyyy-MM')
  const isCurrentMonth = thisMonth === today.slice(0, 7)
  useDocumentTitle(`Calendar · ${format(monthStart, 'MMMM yyyy')}`)

  const monthFirst = `${thisMonth}-01`
  const monthLast = toIso(endOfMonth(monthStart))

  // Prefetch the months on either side, so ← / → show instantly.
  const queryClient = useQueryClient()
  const previousMonth = format(addMonths(monthStart, -1), 'yyyy-MM')
  const nextMonth = format(addMonths(monthStart, 1), 'yyyy-MM')
  useEffect(() => {
    for (const monthKey of [previousMonth, nextMonth]) {
      const monthRange = calendarRange(monthKey, weekStartsOn)
      void queryClient.prefetchQuery(
        scheduleQueries.list({ from: monthRange.from, to: monthRange.to }),
      )
    }
  }, [queryClient, previousMonth, nextMonth, weekStartsOn])

  const schedulesQuery = useQuery(scheduleQueries.list({ from, to }))
  const allQuery = useQuery(scheduleQueries.list())
  const loading = schedulesQuery.isPending
  const schedules = schedulesQuery.data ?? NO_SCHEDULES
  const allSchedules = allQuery.data ?? NO_SCHEDULES
  const days = dailyLoad(schedules, from, to)
  const monthDays = days.filter((day) => day.date.startsWith(thisMonth))
  const monthTotal = monthDays.reduce((sum, day) => sum + day.total, 0)

  // Plans that touch this month, with the hours each adds this month.
  const hoursThisMonth = new Map<number, number>()
  for (const day of monthDays)
    for (const plan of day.items)
      hoursThisMonth.set(plan.id, (hoursThisMonth.get(plan.id) ?? 0) + plan.hoursPerDay)
  const monthPlans = schedules
    .filter((plan) => plan.startDate <= monthLast && plan.endDate >= monthFirst)
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate))

  const setMonth = (monthKey: string | undefined) =>
    void navigate({ search: (previousSearch) => ({ ...previousSearch, month: monthKey }) })
  const shiftMonth = (monthsToShift: number) =>
    setMonth(format(addMonths(monthStart, monthsToShift), 'yyyy-MM'))
  const goToday = () => setMonth(undefined)
  const setFocus = (gameId: number | undefined) =>
    void navigate({ search: (previousSearch) => ({ ...previousSearch, game: gameId }) })

  /** Jump to the month where a game's current (or next, or last) plan is, and highlight it. */
  const jumpToGame = (gameId: number) => {
    const plans = allSchedules
      .filter((plan) => plan.gameId === gameId)
      .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    const target = plans.find((plan) => plan.endDate >= today) ?? plans.at(-1)
    if (!target) return
    const iso =
      target.startDate > today ? target.startDate : target.endDate < today ? target.endDate : today
    void navigate({ search: { month: iso.slice(0, 7), game: gameId } })
  }

  // Keyboard: ← / → change month, T jumps to today, Esc clears the highlight.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"], [role="listbox"], [role="menu"]')) return
      if (event.key === 'ArrowLeft') shiftMonth(-1)
      else if (event.key === 'ArrowRight') shiftMonth(1)
      else if (event.key === 't' || event.key === 'T') goToday()
      else if (event.key === 'Escape') setFocus(undefined)
      else if (event.key === '/') {
        event.preventDefault() // don't type the "/" into the search box
        setFinderOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Every game that has a plan, for the "Find a game" search, with the plan that matters
  // most right now (the current or next one, else the last one).
  const plansByGame = new Map<number, ScheduleWithGame[]>()
  for (const plan of allSchedules)
    plansByGame.set(plan.gameId, [...(plansByGame.get(plan.gameId) ?? []), plan])
  const scheduledGames = [...plansByGame.values()]
    .map((plans) => {
      const sorted = plans.toSorted((a, b) => a.startDate.localeCompare(b.startDate))
      const plan = sorted.find((candidatePlan) => candidatePlan.endDate >= today) ?? sorted.at(-1)!
      return { id: plan.gameId, title: plan.gameTitle, coverUrl: plan.gameCoverUrl, plan }
    })
    // Upcoming/current first (soonest on top), finished games last.
    .toSorted(
      (a, b) =>
        Number(a.plan.endDate < today) - Number(b.plan.endDate < today) ||
        a.plan.startDate.localeCompare(b.plan.startDate),
    )
  const focusedPlans = focusedGame
    ? allSchedules
        .filter((plan) => plan.gameId === focusedGame)
        .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    : []

  const weekdayHeaders = Array.from(
    { length: 7 },
    (_, columnIndex) => (columnIndex + weekStartsOn) % 7,
  )

  return (
    <>
      <PageHeader
        title="Calendar"
        description={
          loading
            ? 'Loading…'
            : `${formatHours(monthTotal)} planned in ${format(monthStart, 'MMMM')}`
        }
      >
        <CloseGapsButton />
        <Button onClick={() => scheduleDialog.show(undefined)}>
          <PlusIcon /> Schedule game
        </Button>
      </PageHeader>

      {/* Navigation row: month switcher on the left, game finder on the right. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous month"
            title="Previous month (←)"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeftIcon />
          </Button>
          <MonthPicker value={monthStart} onChange={setMonth} />
          <Button
            variant="outline"
            size="icon"
            aria-label="Next month"
            title="Next month (→)"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <Button variant="outline" onClick={goToday} disabled={isCurrentMonth} title="Today (T)">
          Today
        </Button>

        <div className="ml-auto">
          <GameFinder
            games={scheduledGames}
            selected={focusedGame}
            today={today}
            open={finderOpen}
            onOpenChange={setFinderOpen}
            onPick={jumpToGame}
          />
        </div>
      </div>

      {/* Highlighted game: every plan it has, each one a jump link. */}
      {focusedPlans.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <GameThumb
            gameId={focusedGame!}
            url={focusedPlans[0]!.gameCoverUrl}
            className="h-6 w-12"
          />
          <Link
            to="/games/$gameId"
            params={{ gameId: focusedGame! }}
            className="font-medium hover:underline"
          >
            {focusedPlans[0]!.gameTitle}
          </Link>
          {focusedPlans.map((plan) => (
            <button
              key={plan.id}
              type="button"
              className={cn(
                'rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground',
                plan.startDate <= monthLast && plan.endDate >= monthFirst && 'text-foreground',
              )}
              onClick={() =>
                setMonth(
                  (plan.startDate <= today && plan.endDate >= today ? today : plan.startDate).slice(
                    0,
                    7,
                  ),
                )
              }
              title="Show this plan"
            >
              {formatRange(plan)} · {formatHours(plan.hoursPerDay)}/day ·{' '}
              <span className="text-xs">{phaseLabel(plan, today)}</span>
            </button>
          ))}
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Clear highlight"
            title="Clear highlight (Esc)"
            onClick={() => setFocus(undefined)}
          >
            <XIcon />
          </Button>
        </div>
      )}

      <Card className="gap-0 overflow-hidden py-0">
        <div className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs font-medium text-muted-foreground">
          {weekdayHeaders.map((weekdayNumber) => (
            <div
              key={weekdayNumber}
              className={cn(
                'py-2',
                (weekdayNumber === 0 || weekdayNumber === 6) && 'text-foreground/70',
              )}
            >
              {WEEKDAY_LABELS[weekdayNumber]}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day) => {
            const inMonth = day.date.startsWith(thisMonth)
            const isPast = day.date < today
            const over = day.total > budget
            // Scheduled days up to today count as played automatically.
            const played = day.date <= today ? day.total : 0
            const hasActive =
              activeGame != null && day.items.some((plan) => plan.gameId === activeGame)
            // Keep the pinned game visible even when the day is crowded. Only the pinned one:
            // reordering on hover would move a different chip under the mouse and flicker.
            const items = focusedGame
              ? day.items.toSorted(
                  (a, b) => Number(b.gameId === focusedGame) - Number(a.gameId === focusedGame),
                )
              : day.items
            return (
              <div
                key={day.date}
                className={cn(
                  'group relative min-h-28 border-r border-b p-1.5 transition-colors [&:nth-child(7n)]:border-r-0',
                  !inMonth && 'bg-muted/30 text-muted-foreground',
                  over && 'bg-destructive/5',
                  hasActive && 'bg-primary/5 dark:bg-primary/10',
                )}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-xs',
                      isPast && inMonth && 'text-muted-foreground',
                      day.date === today &&
                        'bg-primary font-semibold text-primary-foreground shadow-[0_0_10px] shadow-primary/60',
                    )}
                  >
                    {format(parseISO(day.date), 'd')}
                  </span>
                  <div className="flex items-center gap-1">
                    {day.total > 0 && (
                      <span
                        className={cn(
                          'text-xs tabular-nums',
                          over ? 'font-semibold text-destructive' : 'text-muted-foreground',
                        )}
                        title={over ? `Over your ${formatHours(budget)} budget` : 'Planned'}
                      >
                        {formatHours(day.total)}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Schedule a game starting ${day.date}`}
                      title="Schedule a game from this day"
                      className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100"
                      onClick={() => scheduleDialog.show(day.date)}
                    >
                      <PlusIcon className="size-3.5" />
                    </button>
                  </div>
                </div>
                {loading && inMonth && <Skeleton className="h-4 w-full" />}
                <div className="grid gap-0.5">
                  {items.slice(0, MAX_CHIPS).map((plan) => (
                    <PlanChip
                      key={plan.id}
                      plan={plan}
                      date={day.date}
                      dimmed={activeGame != null && plan.gameId !== activeGame}
                      active={plan.gameId === activeGame}
                      onHover={setHoveredGame}
                    />
                  ))}
                  {items.length > MAX_CHIPS && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="justify-self-start rounded px-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          +{items.length - MAX_CHIPS} more
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-64 gap-1" align="start">
                        <p className="px-1 text-xs font-medium">{formatDay(day.date)}</p>
                        {items.map((plan) => (
                          <PlanChip
                            key={plan.id}
                            plan={plan}
                            date={day.date}
                            onHover={setHoveredGame}
                          />
                        ))}
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
                {played > 0 && (
                  <p className="mt-1 px-1 text-xs text-emerald-600 dark:text-emerald-400">
                    ✓ {formatHours(played)} played
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </Card>

      {/* What's on this month: one row per plan. Hover to highlight, click to pin. */}
      <section className="mt-4">
        <h2 className="mb-2 text-sm font-medium">
          Plans in {format(monthStart, 'MMMM')}
          {!loading && (
            <span className="font-normal text-muted-foreground"> · {monthPlans.length}</span>
          )}
        </h2>
        {loading ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : monthPlans.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing planned this month.{' '}
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => scheduleDialog.show(undefined)}
            >
              Schedule a game
            </button>
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {monthPlans.map((plan) => {
              const pinned = focusedGame === plan.gameId
              return (
                <div
                  key={plan.id}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-2 transition-colors hover:bg-muted/50',
                    pinned && 'border-primary/50 bg-primary/5',
                  )}
                  onMouseEnter={() => setHoveredGame(plan.gameId)}
                  onMouseLeave={() => setHoveredGame(null)}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => setFocus(pinned ? undefined : plan.gameId)}
                    aria-pressed={pinned}
                    title={pinned ? 'Clear highlight' : 'Highlight on the calendar'}
                  >
                    <GameCover
                      url={plan.gameCoverUrl}
                      title={plan.gameTitle}
                      className="h-11 w-20"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{plan.gameTitle}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatRange(plan)} · {formatHours(plan.hoursPerDay)}/day,{' '}
                        {describeWeekdays(plan.weekdays)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {phaseLabel(plan, today)} · {formatHours(hoursThisMonth.get(plan.id) ?? 0)}{' '}
                        this month
                      </p>
                    </div>
                  </button>
                  <Button variant="ghost" size="icon-sm" aria-label="Open game" asChild>
                    <Link to="/games/$gameId" params={{ gameId: plan.gameId }}>
                      <ExternalLinkIcon />
                    </Link>
                  </Button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <p className="mt-4 text-xs text-muted-foreground">
        Hover a game to see all its days; click it to keep it highlighted. Press / to search, ← / →
        to change month and T for today. Days in red go over your daily budget of{' '}
        {formatHours(budget)} (
        <Link to="/settings" className="underline">
          Settings
        </Link>
        ).
      </p>

      <ScheduleFormDialog {...scheduleDialog.props} startDate={scheduleDialog.data} />
    </>
  )
}

/** One game on one day. Shows where the plan starts/ends so a run of days reads as one block. */
function PlanChip({
  plan,
  date,
  dimmed,
  active,
  onHover,
}: {
  plan: ScheduleWithGame
  date: string
  dimmed?: boolean
  active?: boolean
  onHover: (gameId: number | null) => void
}) {
  const marker = date === plan.startDate ? 'Start' : date === plan.endDate ? 'End' : null
  return (
    <Link
      to="/games/$gameId"
      params={{ gameId: plan.gameId }}
      className={cn(
        'flex items-center gap-1 truncate rounded px-1 py-0.5 text-xs transition-opacity hover:bg-muted',
        dimmed && 'opacity-30',
        active && 'bg-background font-medium shadow-xs ring-1 ring-border',
      )}
      title={`${plan.gameTitle} · ${formatHours(plan.hoursPerDay)}/day · ${formatRange(plan)}`}
      onMouseEnter={() => onHover(plan.gameId)}
      onMouseLeave={() => onHover(null)}
    >
      <GameThumb gameId={plan.gameId} url={plan.gameCoverUrl} className="h-3.5 w-6" />
      <span className="truncate">{plan.gameTitle}</span>
      <span className="ml-auto shrink-0 text-muted-foreground">
        {marker ? (
          <span className="text-[10px] font-medium tracking-wide uppercase">{marker}</span>
        ) : (
          formatHours(plan.hoursPerDay)
        )}
      </span>
    </Link>
  )
}

/** Click the month name to jump straight to any month/year. */
function MonthPicker({ value, onChange }: { value: Date; onChange: (month: string) => void }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(value.getFullYear())
  const current = format(value, 'yyyy-MM')
  const now = format(new Date(), 'yyyy-MM')

  return (
    <Popover
      open={open}
      onOpenChange={(isOpen) => {
        setOpen(isOpen)
        if (isOpen) setYear(value.getFullYear())
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" className="min-w-40 justify-between">
          <CalendarIcon />
          {format(value, 'MMMM yyyy')}
          <ChevronDownIcon className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64" align="start">
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous year"
            onClick={() => setYear((previousYear) => previousYear - 1)}
          >
            <ChevronLeftIcon />
          </Button>
          <span className="text-sm font-medium tabular-nums">{year}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next year"
            onClick={() => setYear((previousYear) => previousYear + 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, monthIndex) => {
            const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`
            return (
              <Button
                key={monthKey}
                size="sm"
                variant={monthKey === current ? 'default' : 'ghost'}
                className={cn(monthKey === now && monthKey !== current && 'ring-1 ring-primary/40')}
                onClick={() => {
                  onChange(monthKey)
                  setOpen(false)
                }}
              >
                {format(new Date(year, monthIndex, 1), 'MMM')}
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Small cover thumbnail; falls back to the game's color when there's no cover. */
function GameThumb({
  gameId,
  url,
  className,
}: {
  gameId: number
  url: string
  className?: string
}) {
  return url ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      className={cn('shrink-0 rounded-sm object-cover', className)}
    />
  ) : (
    <span className={cn('shrink-0 rounded-sm', gameColor(gameId), className)} />
  )
}

type FinderGame = {
  id: number
  title: string
  coverUrl: string
  plan: { startDate: string; endDate: string }
}

/** "Hollow Knight: Silksong" -> "hollowknightsilksong", so punctuation/spacing don't matter. */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

/** Search box for scheduled games. Picking one jumps to its plan and highlights it. */
function GameFinder({
  games,
  selected,
  today,
  open,
  onOpenChange,
  onPick,
}: {
  games: FinderGame[]
  selected: number | undefined
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (gameId: number) => void
}) {
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const searchTerm = normalize(query)
  const results = searchTerm
    ? games.filter((game) => normalize(game.title).includes(searchTerm))
    : games
  const current = games.find((game) => game.id === selected)

  const pick = (game: FinderGame) => {
    onPick(game.id)
    onOpenChange(false)
  }
  const move = (delta: number) => {
    if (!results.length) return
    const next = (highlightedIndex + delta + results.length) % results.length
    setHighlightedIndex(next)
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <Popover
      open={open}
      onOpenChange={(isOpen) => {
        onOpenChange(isOpen)
        if (isOpen) {
          setQuery('')
          setHighlightedIndex(0)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="w-72 justify-start font-normal"
          disabled={games.length === 0}
          title="Find a game (/)"
        >
          {current ? (
            <>
              <GameThumb gameId={current.id} url={current.coverUrl} className="h-5 w-10" />
              <span className="truncate">{current.title}</span>
            </>
          ) : (
            <>
              <SearchIcon />
              <span className="text-muted-foreground">Find a game…</span>
            </>
          )}
          <kbd className="ml-auto rounded border px-1.5 font-mono text-[10px] text-muted-foreground">
            /
          </kbd>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 gap-0 p-0" align="end">
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            placeholder="Search your scheduled games…"
            className="h-10 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            onChange={(event) => {
              setQuery(event.target.value)
              setHighlightedIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                move(1)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                move(-1)
              } else if (event.key === 'Enter' && results[highlightedIndex]) {
                event.preventDefault()
                pick(results[highlightedIndex])
              }
            }}
          />
        </div>
        <div ref={listRef} role="listbox" className="max-h-96 overflow-y-auto p-1.5">
          {results.length === 0 && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              No scheduled game matches “{query}”.
            </p>
          )}
          {results.map((game, resultIndex) => (
            <button
              key={game.id}
              type="button"
              role="option"
              aria-selected={resultIndex === highlightedIndex}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left',
                resultIndex === highlightedIndex && 'bg-muted',
              )}
              onMouseMove={() => setHighlightedIndex(resultIndex)}
              onClick={() => pick(game)}
            >
              <GameCover
                url={game.coverUrl}
                title={game.title}
                className="h-9 w-[4.25rem] rounded"
              />
              <div className="min-w-0 flex-1">
                <p className={cn('truncate text-sm', game.id === selected && 'font-medium')}>
                  {game.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatRange(game.plan)} · {phaseLabel(game.plan, today)}
                </p>
              </div>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
