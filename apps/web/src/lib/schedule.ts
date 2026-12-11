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

export const toIso = (date: Date) => format(date, 'yyyy-MM-dd')
export const todayIso = () => toIso(new Date())
export const shiftIso = (iso: string, days: number) => toIso(addDays(parseISO(iso), days))
export const weekdayOf = (iso: string) => parseISO(iso).getDay()

/** Every date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = []
  const count = differenceInCalendarDays(parseISO(to), parseISO(from))
  for (let dayOffset = 0; dayOffset <= count; dayOffset++) days.push(shiftIso(from, dayOffset))
  return days
}

type Plan = Pick<Schedule, 'startDate' | 'endDate' | 'weekdays' | 'hoursPerDay'>

/** Is this schedule active on that day (inside the range AND on one of its weekdays)? */
export const isScheduledOn = (plan: Plan, iso: string) =>
  iso >= plan.startDate && iso <= plan.endDate && plan.weekdays.includes(weekdayOf(iso))

/** Number of play days and total hours a schedule adds up to. */
export function scheduleTotals(plan: Plan) {
  const days = eachDay(plan.startDate, plan.endDate).filter((day) =>
    isScheduledOn(plan, day),
  ).length
  return { days, hours: days * plan.hoursPerDay }
}

export type DayLoad<S extends Plan> = { date: string; total: number; items: S[] }

/** For each day in the range: which schedules are active and how many hours they add up to. */
export function dailyLoad<S extends Plan>(schedules: S[], from: string, to: string): DayLoad<S>[] {
  return eachDay(from, to).map((date) => {
    const items = schedules.filter((plan) => isScheduledOn(plan, date))
    return { date, items, total: items.reduce((sum, plan) => sum + plan.hoursPerDay, 0) }
  })
}

/** Days within the plan where total planned hours (incl. `plan`) exceed the budget. */
export function findOverbookedDays(plan: Plan, others: Plan[], budget: number) {
  return dailyLoad([plan, ...others], plan.startDate, plan.endDate).filter(
    (dayLoad) => isScheduledOn(plan, dayLoad.date) && dayLoad.total > budget,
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
  const future = schedules.filter((plan) => plan.endDate >= from)
  if (!future.length) return null
  const start = future.reduce(
    (min, plan) => (plan.startDate < min ? plan.startDate : min),
    future[0]!.startDate,
  )
  const end = future.reduce(
    (max, plan) => (plan.endDate > max ? plan.endDate : max),
    future[0]!.endDate,
  )

  let left = remaining
  for (const day of eachDay(start > from ? start : from, end)) {
    for (const plan of future) if (isScheduledOn(plan, day)) left -= plan.hoursPerDay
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
  for (let dayOffset = 0; dayOffset < 365 * 5; dayOffset++) {
    if (weekdays.includes(weekdayOf(day))) left -= hoursPerDay
    if (left <= 0) return day
    day = shiftIso(day, 1)
  }
  return null
}

export const formatHours = (hours: number) =>
  `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`
export const formatDay = (iso: string, pattern = 'EEE, MMM d') => format(parseISO(iso), pattern)

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** "every day", "weekdays", "weekends" or "Mon, Wed, Fri". */
export function describeWeekdays(weekdays: number[]) {
  const key = weekdays.toSorted((a, b) => a - b).join()
  if (key === '0,1,2,3,4,5,6') return 'every day'
  if (key === '1,2,3,4,5') return 'weekdays'
  if (key === '0,6') return 'weekends'
  return weekdays.map((weekdayNumber) => WEEKDAY_LABELS[weekdayNumber]).join(', ')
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
