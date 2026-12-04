/**
 * Pure scheduling math. No React, no fetching — easy to read and to test.
 * All dates are `YYYY-MM-DD` strings, which also sort/compare correctly as plain strings.
 */
import type { GameWithStats, Schedule } from '@backlog/shared'
import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'

export const toIso = (d: Date) => format(d, 'yyyy-MM-dd')
export const todayIso = () => toIso(new Date())
export const shiftIso = (iso: string, days: number) => toIso(addDays(parseISO(iso), days))
export const weekdayOf = (iso: string) => parseISO(iso).getDay()

/** Every date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = []
  const count = differenceInCalendarDays(parseISO(to), parseISO(from))
  for (let i = 0; i <= count; i++) days.push(shiftIso(from, i))
  return days
}

type Plan = Pick<Schedule, 'startDate' | 'endDate' | 'weekdays' | 'hoursPerDay'>

/** Is this schedule active on that day (inside the range AND on one of its weekdays)? */
export const isScheduledOn = (s: Plan, iso: string) =>
  iso >= s.startDate && iso <= s.endDate && s.weekdays.includes(weekdayOf(iso))

/** Number of play days and total hours a schedule adds up to. */
export function scheduleTotals(s: Plan) {
  const days = eachDay(s.startDate, s.endDate).filter((d) => isScheduledOn(s, d)).length
  return { days, hours: days * s.hoursPerDay }
}

export type DayLoad<S extends Plan> = { date: string; total: number; items: S[] }

/** For each day in the range: which schedules are active and how many hours they add up to. */
export function dailyLoad<S extends Plan>(schedules: S[], from: string, to: string): DayLoad<S>[] {
  return eachDay(from, to).map((date) => {
    const items = schedules.filter((s) => isScheduledOn(s, date))
    return { date, items, total: items.reduce((sum, s) => sum + s.hoursPerDay, 0) }
  })
}

/** Days within the plan where total planned hours (incl. `plan`) exceed the budget. */
export function findOverbookedDays(plan: Plan, others: Plan[], budget: number) {
  return dailyLoad([plan, ...others], plan.startDate, plan.endDate).filter(
    (d) => isScheduledOn(plan, d.date) && d.total > budget,
  )
}

/** Hours left to beat a game, or null if there's no estimate. */
export function remainingHours(game: Pick<GameWithStats, 'estimatedHours' | 'playedHours'>) {
  if (game.estimatedHours == null) return null
  return Math.max(0, game.estimatedHours - game.playedHours)
}

/** Progress percentage (0–100), or null if there's no estimate. */
export function progressPercent(game: Pick<GameWithStats, 'estimatedHours' | 'playedHours'>) {
  if (!game.estimatedHours) return null
  return Math.min(100, Math.round((game.playedHours / game.estimatedHours) * 100))
}

/**
 * Walks forward through the game's future schedules and returns the day the remaining hours
 * are used up — i.e. when you'll probably finish. Null if the schedules don't cover it.
 */
export function projectFinishDate(
  remaining: number,
  schedules: Plan[],
  // Today already counts as played (see playedHours), so look ahead from tomorrow.
  from = shiftIso(todayIso(), 1),
) {
  if (remaining <= 0) return from
  const future = schedules.filter((s) => s.endDate >= from)
  if (!future.length) return null
  const start = future.reduce(
    (min, s) => (s.startDate < min ? s.startDate : min),
    future[0]!.startDate,
  )
  const end = future.reduce((max, s) => (s.endDate > max ? s.endDate : max), future[0]!.endDate)

  let left = remaining
  for (const day of eachDay(start > from ? start : from, end)) {
    for (const s of future) if (isScheduledOn(s, day)) left -= s.hoursPerDay
    if (left <= 0) return day
  }
  return null
}

/** The end date needed to fit `hoursNeeded` into a plan starting at `start`. */
export function suggestEndDate(
  start: string,
  hoursPerDay: number,
  weekdays: number[],
  hoursNeeded: number,
) {
  if (hoursPerDay <= 0 || !weekdays.length) return null
  let left = hoursNeeded
  let day = start
  for (let i = 0; i < 365 * 5; i++) {
    if (weekdays.includes(weekdayOf(day))) left -= hoursPerDay
    if (left <= 0) return day
    day = shiftIso(day, 1)
  }
  return null
}

export const formatHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1)}h`
export const formatDay = (iso: string, pattern = 'EEE, MMM d') => format(parseISO(iso), pattern)

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** "every day", "weekdays", "weekends" or "Mon, Wed, Fri". */
export function describeWeekdays(weekdays: number[]) {
  const key = weekdays.toSorted((a, b) => a - b).join()
  if (key === '0,1,2,3,4,5,6') return 'every day'
  if (key === '1,2,3,4,5') return 'weekdays'
  if (key === '0,6') return 'weekends'
  return weekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')
}

/**
 * The calendar page for a month (`yyyy-MM`, default this month): it shows whole weeks,
 * so it starts/ends a few days outside the month. Shared by the page and its prefetching.
 */
export function calendarRange(month: string | undefined, weekStartsOn: 0 | 1) {
  const monthStart = month ? parseISO(`${month}-01`) : startOfMonth(new Date())
  return {
    monthStart,
    from: toIso(startOfWeek(monthStart, { weekStartsOn })),
    to: toIso(endOfWeek(endOfMonth(monthStart), { weekStartsOn })),
  }
}
