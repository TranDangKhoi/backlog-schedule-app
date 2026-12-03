/**
 * "Played so far" is not logged by hand: it's derived from your schedules.
 * Every scheduled day from a schedule's start date up to and including today counts
 * as played, at that schedule's hours/day. Used by the server (game stats) and the UI.
 */

type Plan = { startDate: string; endDate: string; hoursPerDay: number; weekdays: number[] }

export const DAY_MS = 86_400_000
/** Parse `YYYY-MM-DD` as UTC midnight, so day arithmetic is never affected by DST. */
export const toUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
/** `YYYY-MM-DD` shifted by `days` (can be negative). */
export const addDaysIso = (iso: string, days: number) =>
  new Date(toUtc(iso) + days * DAY_MS).toISOString().slice(0, 10)
/** 0 = Sunday … 6 = Saturday. */
export const weekdayOfIso = (iso: string) => new Date(toUtc(iso)).getUTCDay()

/** Hours played for one schedule, counting scheduled days from its start through `today`. */
export function playedHoursForSchedule(s: Plan, today: string): number {
  const last = s.endDate < today ? s.endDate : today
  if (last < s.startDate) return 0 // hasn't started yet
  let days = 0
  for (let t = toUtc(s.startDate); t <= toUtc(last); t += DAY_MS) {
    if (s.weekdays.includes(new Date(t).getUTCDay())) days++
  }
  return days * s.hoursPerDay
}

/** Total hours played across a game's schedules. */
export const playedHours = (schedules: Plan[], today: string) =>
  schedules.reduce((sum, s) => sum + playedHoursForSchedule(s, today), 0)

const pad = (n: number) => String(n).padStart(2, '0')

/** Today's date as `YYYY-MM-DD` in local time. */
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
