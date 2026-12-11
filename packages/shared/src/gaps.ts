/**
 * "Close gaps": pull upcoming plans earlier so each starts the day after the previous plan ends.
 *
 * Rules:
 * - Only plans that haven't started yet (start ≥ tomorrow) move. Started/finished plans stay put,
 *   because moving them would change hours that already count as played.
 * - A moved plan keeps its hours/day, weekdays and NUMBER OF PLAY DAYS, so its total playtime is
 *   unchanged. Only its dates shift (it finishes earlier).
 * - Plans that overlap the previous one (playing two games in parallel) are left alone.
 * - Plans never move into the past: the earliest new start is tomorrow.
 * - Plans never move before their game's release date (`notBefore`).
 */
import { addDaysIso, MILLISECONDS_PER_DAY, toUtc, weekdayOfIso } from './played'

type Movable = {
  id: number
  startDate: string
  endDate: string
  weekdays: number[]
  /** Earliest allowed start, e.g. the game's release date. */
  notBefore?: string | null
}

export type GapMove = {
  id: number
  oldStart: string
  oldEnd: string
  newStart: string
  newEnd: string
}

/** The end date that gives `playDays` play days when starting at `start`. */
export function endAfterPlayDays(start: string, weekdays: number[], playDays: number) {
  let playDayCount = 0
  let day = start
  while (true) {
    if (weekdays.includes(weekdayOfIso(day))) playDayCount++
    if (playDayCount >= playDays) return day
    day = addDaysIso(day, 1)
  }
}

export function planGapClosing(schedules: Movable[], today: string): GapMove[] {
  const tomorrow = addDaysIso(today, 1)
  const sorted = schedules.toSorted((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id)

  const moves: GapMove[] = []
  let lastEnd: string | null = null // latest end date of the plans processed so far

  for (const plan of sorted) {
    let { startDate, endDate } = plan
    const notStartedYet = startDate >= tomorrow

    if (notStartedYet && lastEnd) {
      const dayAfter = addDaysIso(lastEnd, 1)
      let target = dayAfter > tomorrow ? dayAfter : tomorrow
      if (plan.notBefore && plan.notBefore > target) target = plan.notBefore
      if (startDate > target) {
        const playDays = countPlayDays(startDate, endDate, plan.weekdays)
        // No play days in range (odd, but possible): keep the same calendar length instead.
        const lengthDays = Math.round((toUtc(endDate) - toUtc(startDate)) / MILLISECONDS_PER_DAY)
        const newEnd =
          playDays > 0
            ? endAfterPlayDays(target, plan.weekdays, playDays)
            : addDaysIso(target, lengthDays)
        moves.push({ id: plan.id, oldStart: startDate, oldEnd: endDate, newStart: target, newEnd })
        startDate = target
        endDate = newEnd
      }
    }

    if (!lastEnd || endDate > lastEnd) lastEnd = endDate
  }

  return moves
}

type DateRange = { startDate: string; endDate: string }

/** Plans whose date range shares at least one day with `range`. */
export const overlapping = <T extends DateRange>(others: T[], range: DateRange) =>
  others.filter(
    (otherPlan) => otherPlan.startDate <= range.endDate && otherPlan.endDate >= range.startDate,
  )

/** How many play days (matching `weekdays`) a range has, inclusive. */
export function countPlayDays(start: string, end: string, weekdays: number[]) {
  let playDayCount = 0
  for (let day = start; day <= end; day = addDaysIso(day, 1))
    if (weekdays.includes(weekdayOfIso(day))) playDayCount++
  return playDayCount
}

/**
 * The earliest range starting on/after `from`, with the same number of play days, that doesn't
 * overlap any of `others`. Used by "Move to a free slot" in the schedule form.
 */
export function findFreeSlot(
  others: DateRange[],
  from: string,
  weekdays: number[],
  playDays: number,
): DateRange {
  let start = from
  for (;;) {
    const end =
      playDays > 0 && weekdays.length ? endAfterPlayDays(start, weekdays, playDays) : start
    const blocking = overlapping(others, { startDate: start, endDate: end })
    if (!blocking.length) return { startDate: start, endDate: end }
    // Jump past the latest-ending plan in the way and try again.
    start = addDaysIso(
      blocking
        .map((blockingPlan) => blockingPlan.endDate)
        .toSorted()
        .at(-1)!,
      1,
    )
  }
}
