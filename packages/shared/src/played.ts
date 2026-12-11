/**
 * "Played so far" is not logged by hand: it's derived from your schedules.
 * Every scheduled day from a schedule's start date up to and including today counts
 * as played, at that schedule's hours/day. Used by the server (game stats) and the UI.
 */

type Plan = { startDate: string; endDate: string; hoursPerDay: number; weekdays: number[] }

export const MILLISECONDS_PER_DAY = 86_400_000
/** Parse `YYYY-MM-DD` as UTC midnight, so day arithmetic is never affected by DST. */
export const toUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
/** `YYYY-MM-DD` shifted by `days` (can be negative). */
export const addDaysIso = (iso: string, days: number) =>
  new Date(toUtc(iso) + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10)
/** 0 = Sunday … 6 = Saturday. */
export const weekdayOfIso = (iso: string) => new Date(toUtc(iso)).getUTCDay()

/** Hours played for one schedule, counting scheduled days from its start through `today`. */
export function playedHoursForSchedule(plan: Plan, today: string): number {
  const last = plan.endDate < today ? plan.endDate : today
  if (last < plan.startDate) return 0 // hasn't started yet
  let days = 0
  for (
    let dayTimestamp = toUtc(plan.startDate);
    dayTimestamp <= toUtc(last);
    dayTimestamp += MILLISECONDS_PER_DAY
  ) {
    if (plan.weekdays.includes(new Date(dayTimestamp).getUTCDay())) days++
  }
  return days * plan.hoursPerDay
}

/** Total hours played across a game's schedules. */
export const playedHours = (schedules: Plan[], today: string) =>
  schedules.reduce((sum, plan) => sum + playedHoursForSchedule(plan, today), 0)

const pad = (numberToPad: number) => String(numberToPad).padStart(2, '0')

/** Today's date as `YYYY-MM-DD` in local time. */
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
