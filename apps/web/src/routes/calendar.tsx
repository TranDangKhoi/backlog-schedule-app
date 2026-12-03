import type { ScheduleWithGame } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import {
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageHeader } from '@/components/app-layout'
import { CloseGapsButton } from '@/components/close-gaps-button'
import { GameCover } from '@/components/game-badges'
import { ScheduleFormDialog } from '@/components/schedule-form-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useDialog } from '@/hooks/use-dialog'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { gameColor } from '@/lib/game-meta'
import { scheduleQueries } from '@/lib/queries'
import {
  WEEKDAY_LABELS,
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

const formatRange = (s: { startDate: string; endDate: string }) =>
  `${formatDay(s.startDate, 'MMM d')} – ${formatDay(s.endDate, 'MMM d')}`

/** "Playing now", "Starts in 3 days", "Done"… relative to today. */
function phaseLabel(s: { startDate: string; endDate: string }, today: string) {
  const days = (iso: string) => differenceInCalendarDays(parseISO(iso), parseISO(today))
  if (s.endDate < today) return 'Done'
  if (s.startDate > today) {
    const n = days(s.startDate)
    return n === 1 ? 'Starts tomorrow' : `Starts in ${n} days`
  }
  const left = days(s.endDate)
  return left === 0 ? 'Last day today' : `Playing now · ${left} day${left > 1 ? 's' : ''} left`
}

export function CalendarPage() {
  const { month, game: focusedGame } = route.useSearch()
  const navigate = useNavigate({ from: '/calendar' })
  const budget = useSettings((s) => s.dailyBudget)
  const weekStartsOn = useSettings((s) => s.weekStartsOn)
  const scheduleDialog = useDialog<string>()
  // Hovering a game (chip or legend) highlights all of its days; clicking pins it (in the URL).
  const [hoveredGame, setHoveredGame] = useState<number | null>(null)
  const activeGame = hoveredGame ?? focusedGame ?? null

  const today = todayIso()
  const monthStart = month ? parseISO(`${month}-01`) : startOfMonth(new Date())
  const thisMonth = format(monthStart, 'yyyy-MM')
  const isCurrentMonth = thisMonth === today.slice(0, 7)
  useDocumentTitle(`Calendar · ${format(monthStart, 'MMMM yyyy')}`)

  // The grid shows full weeks, so it starts/ends a few days outside the month.
  const from = toIso(startOfWeek(monthStart, { weekStartsOn }))
  const to = toIso(endOfWeek(endOfMonth(monthStart), { weekStartsOn }))
  const monthFirst = `${thisMonth}-01`
  const monthLast = toIso(endOfMonth(monthStart))

  const schedulesQuery = useQuery(scheduleQueries.list({ from, to }))
  const allQuery = useQuery(scheduleQueries.list())
  const loading = schedulesQuery.isPending
  const schedules = schedulesQuery.data ?? NO_SCHEDULES
  const allSchedules = allQuery.data ?? NO_SCHEDULES
  const days = dailyLoad(schedules, from, to)
  const monthDays = days.filter((d) => d.date.startsWith(thisMonth))
  const monthTotal = monthDays.reduce((sum, d) => sum + d.total, 0)

  // Plans that touch this month, with the hours each adds this month.
  const hoursThisMonth = new Map<number, number>()
  for (const d of monthDays)
    for (const s of d.items)
      hoursThisMonth.set(s.id, (hoursThisMonth.get(s.id) ?? 0) + s.hoursPerDay)
  const monthPlans = schedules
    .filter((s) => s.startDate <= monthLast && s.endDate >= monthFirst)
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate))

  const setMonth = (m: string | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, month: m }) })
  const shiftMonth = (n: number) => setMonth(format(addMonths(monthStart, n), 'yyyy-MM'))
  const goToday = () => setMonth(undefined)
  const setFocus = (gameId: number | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, game: gameId }) })

  /** Jump to the month where a game's current (or next, or last) plan is, and highlight it. */
  const jumpToGame = (gameId: number) => {
    const plans = allSchedules
      .filter((s) => s.gameId === gameId)
      .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    const target = plans.find((p) => p.endDate >= today) ?? plans.at(-1)
    if (!target) return
    const iso =
      target.startDate > today ? target.startDate : target.endDate < today ? target.endDate : today
    void navigate({ search: { month: iso.slice(0, 7), game: gameId } })
  }

  // Keyboard: ← / → change month, T jumps to today, Esc clears the highlight.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"], [role="listbox"], [role="menu"]')) return
      if (e.key === 'ArrowLeft') shiftMonth(-1)
      else if (e.key === 'ArrowRight') shiftMonth(1)
      else if (e.key === 't' || e.key === 'T') goToday()
      else if (e.key === 'Escape') setFocus(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Every game that has a plan, for the "Find a game" picker.
  const scheduledGames = [
    ...new Map(allSchedules.map((s) => [s.gameId, s.gameTitle] as const)).entries(),
  ].toSorted((a, b) => a[1].localeCompare(b[1]))
  const focusedPlans = focusedGame
    ? allSchedules
        .filter((s) => s.gameId === focusedGame)
        .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
    : []

  const weekdayHeaders = Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % 7)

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
        <Button onClick={() => scheduleDialog.show(isCurrentMonth ? today : monthFirst)}>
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
          <Select
            value={focusedGame ? String(focusedGame) : ''}
            onValueChange={(v) => jumpToGame(Number(v))}
            disabled={scheduledGames.length === 0}
          >
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Find a game…" />
            </SelectTrigger>
            <SelectContent>
              {scheduledGames.map(([id, title]) => (
                <SelectItem key={id} value={String(id)}>
                  <span className={cn('size-2 shrink-0 rounded-full', gameColor(id))} />
                  {title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Highlighted game: every plan it has, each one a jump link. */}
      {focusedPlans.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <span className={cn('size-2.5 rounded-full', gameColor(focusedGame!))} />
          <Link
            to="/games/$gameId"
            params={{ gameId: focusedGame! }}
            className="font-medium hover:underline"
          >
            {focusedPlans[0]!.gameTitle}
          </Link>
          {focusedPlans.map((p) => (
            <button
              key={p.id}
              type="button"
              className={cn(
                'rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground',
                p.startDate <= monthLast && p.endDate >= monthFirst && 'text-foreground',
              )}
              onClick={() =>
                setMonth(
                  (p.startDate <= today && p.endDate >= today ? today : p.startDate).slice(0, 7),
                )
              }
              title="Show this plan"
            >
              {formatRange(p)} · {formatHours(p.hoursPerDay)}/day ·{' '}
              <span className="text-xs">{phaseLabel(p, today)}</span>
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
          {weekdayHeaders.map((d) => (
            <div key={d} className={cn('py-2', (d === 0 || d === 6) && 'text-foreground/70')}>
              {WEEKDAY_LABELS[d]}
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
            const hasActive = activeGame != null && day.items.some((s) => s.gameId === activeGame)
            // Keep the highlighted game visible even when the day is crowded.
            const items = activeGame
              ? day.items.toSorted(
                  (a, b) => Number(b.gameId === activeGame) - Number(a.gameId === activeGame),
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
                      day.date === today && 'bg-primary font-semibold text-primary-foreground',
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
                  {items.slice(0, MAX_CHIPS).map((s) => (
                    <PlanChip
                      key={s.id}
                      plan={s}
                      date={day.date}
                      dimmed={activeGame != null && s.gameId !== activeGame}
                      active={s.gameId === activeGame}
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
                        {items.map((s) => (
                          <PlanChip key={s.id} plan={s} date={day.date} onHover={setHoveredGame} />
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
              onClick={() => scheduleDialog.show(isCurrentMonth ? today : monthFirst)}
            >
              Schedule a game
            </button>
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {monthPlans.map((s) => {
              const pinned = focusedGame === s.gameId
              return (
                <div
                  key={s.id}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-2 transition-colors hover:bg-muted/50',
                    pinned && 'border-primary/50 bg-primary/5',
                  )}
                  onMouseEnter={() => setHoveredGame(s.gameId)}
                  onMouseLeave={() => setHoveredGame(null)}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => setFocus(pinned ? undefined : s.gameId)}
                    aria-pressed={pinned}
                    title={pinned ? 'Clear highlight' : 'Highlight on the calendar'}
                  >
                    <div className="relative">
                      <GameCover url={s.gameCoverUrl} title={s.gameTitle} className="size-11" />
                      <span
                        className={cn(
                          'absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-background',
                          gameColor(s.gameId),
                        )}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{s.gameTitle}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatRange(s)} · {formatHours(s.hoursPerDay)}/day,{' '}
                        {describeWeekdays(s.weekdays)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {phaseLabel(s, today)} · {formatHours(hoursThisMonth.get(s.id) ?? 0)} this
                        month
                      </p>
                    </div>
                  </button>
                  <Button variant="ghost" size="icon-sm" aria-label="Open game" asChild>
                    <Link to="/games/$gameId" params={{ gameId: s.gameId }}>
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
        Hover a game to see all its days; click it to keep it highlighted. Use ← / → to change month
        and T for today. Days in red go over your daily budget of {formatHours(budget)} (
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
  plan: s,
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
  const marker = date === s.startDate ? 'Start' : date === s.endDate ? 'End' : null
  return (
    <Link
      to="/games/$gameId"
      params={{ gameId: s.gameId }}
      className={cn(
        'flex items-center gap-1 truncate rounded px-1 py-0.5 text-xs transition-opacity hover:bg-muted',
        dimmed && 'opacity-30',
        active && 'bg-background font-medium shadow-xs ring-1 ring-border',
      )}
      title={`${s.gameTitle} · ${formatHours(s.hoursPerDay)}/day · ${formatRange(s)}`}
      onMouseEnter={() => onHover(s.gameId)}
      onMouseLeave={() => onHover(null)}
    >
      <span className={cn('size-2 shrink-0 rounded-full', gameColor(s.gameId))} />
      <span className="truncate">{s.gameTitle}</span>
      <span className="ml-auto shrink-0 text-muted-foreground">
        {marker ? (
          <span className="text-[10px] font-medium tracking-wide uppercase">{marker}</span>
        ) : (
          formatHours(s.hoursPerDay)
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
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setYear(value.getFullYear())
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
            onClick={() => setYear((y) => y - 1)}
          >
            <ChevronLeftIcon />
          </Button>
          <span className="text-sm font-medium tabular-nums">{year}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next year"
            onClick={() => setYear((y) => y + 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, i) => {
            const m = `${year}-${String(i + 1).padStart(2, '0')}`
            return (
              <Button
                key={m}
                size="sm"
                variant={m === current ? 'default' : 'ghost'}
                className={cn(m === now && m !== current && 'ring-1 ring-primary/40')}
                onClick={() => {
                  onChange(m)
                  setOpen(false)
                }}
              >
                {format(new Date(year, i, 1), 'MMM')}
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
