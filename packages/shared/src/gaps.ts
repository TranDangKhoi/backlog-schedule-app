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
import { addDaysIso, DAY_MS, toUtc, weekdayOfIso } from './played'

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

/** Number of play days (days on one of the plan's weekdays) between start and end. */
function countPlayDays(s: Movable) {
  let n = 0
  for (let d = s.startDate; d <= s.endDate; d = addDaysIso(d, 1)) {
    if (s.weekdays.includes(weekdayOfIso(d))) n++
  }
  return n
}

/** The end date that gives `playDays` play days when starting at `start`. */
function endAfterPlayDays(start: string, weekdays: number[], playDays: number) {
  let n = 0
  let d = start
  while (true) {
    if (weekdays.includes(weekdayOfIso(d))) n++
    if (n >= playDays) return d
    d = addDaysIso(d, 1)
  }
}

export function planGapClosing(schedules: Movable[], today: string): GapMove[] {
  const tomorrow = addDaysIso(today, 1)
  const sorted = schedules.toSorted((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id)

  const moves: GapMove[] = []
  let lastEnd: string | null = null // latest end date of the plans processed so far

  for (const s of sorted) {
    let { startDate, endDate } = s
    const notStartedYet = startDate >= tomorrow

    if (notStartedYet && lastEnd) {
      const dayAfter = addDaysIso(lastEnd, 1)
      let target = dayAfter > tomorrow ? dayAfter : tomorrow
      if (s.notBefore && s.notBefore > target) target = s.notBefore
      if (startDate > target) {
        const playDays = countPlayDays(s)
        // No play days in range (odd, but possible): keep the same calendar length instead.
        const lengthDays = Math.round((toUtc(endDate) - toUtc(startDate)) / DAY_MS)
        const newEnd =
          playDays > 0
            ? endAfterPlayDays(target, s.weekdays, playDays)
            : addDaysIso(target, lengthDays)
        moves.push({ id: s.id, oldStart: startDate, oldEnd: endDate, newStart: target, newEnd })
        startDate = target
        endDate = newEnd
      }
    }

    if (!lastEnd || endDate > lastEnd) lastEnd = endDate
  }

  return moves
}
