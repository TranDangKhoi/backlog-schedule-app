import { z } from 'zod'
import type { GapMove } from './gaps'

export * from './played'
export * from './gaps'
export * from './tags'

/**
 * Shared zod schemas — the single source of truth for what the API accepts and returns.
 * The server validates requests with them, the web app validates forms with them.
 */

export const GAME_STATUSES = ['backlog', 'playing', 'paused', 'completed', 'dropped'] as const
export const GameStatus = z.enum(GAME_STATUSES)
export type GameStatus = z.infer<typeof GameStatus>

export const PRIORITIES = ['low', 'medium', 'high'] as const
export const Priority = z.enum(PRIORITIES)
export type Priority = z.infer<typeof Priority>

/** Dates are plain calendar days, stored as `YYYY-MM-DD` strings (no timezone headaches). */
export const IsoDate = z.iso.date({ error: 'Use the YYYY-MM-DD format' })

export const MIN_PLAN_DATE = '2000-01-01'
export const MAX_PLAN_DATE = '2100-12-31'
/**
 * A date you can plan on. Rejects half-typed values (e.g. year "0002") that are technically
 * valid ISO dates but would make the scheduling math loop over hundreds of thousands of days.
 */
export const PlanDate = z
  .string()
  .min(1, 'Pick a date')
  .pipe(IsoDate)
  .refine((d) => d >= MIN_PLAN_DATE && d <= MAX_PLAN_DATE, 'Pick a date between 2000 and 2100')

/** 0 = Sunday … 6 = Saturday (same as JS `Date.getDay()`). */
export const Weekday = z.number().int().min(0).max(6)
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]

// ---------- Games ----------

export const GameInput = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  /** Comma-separated tags, e.g. "Steam, PS5". See `splitTags` / `joinTags`. */
  platform: z.string().trim().max(300).default(''),
  /** Comma-separated tags, e.g. "Action, Souls-like". */
  genre: z.string().trim().max(300).default(''),
  status: GameStatus.default('backlog'),
  priority: Priority.default('medium'),
  /** Rough length to beat, e.g. from HowLongToBeat. */
  estimatedHours: z.number().min(0).max(10_000).nullable().default(null),
  coverUrl: z.url('Must be a valid URL').or(z.literal('')).default(''),
  /** Set when picked from Steam search. */
  steamAppId: z.number().int().positive().nullable().default(null),
  notes: z.string().max(5000).default(''),
})
export type GameInput = z.input<typeof GameInput>

export const GameUpdate = GameInput.partial()
export type GameUpdate = z.input<typeof GameUpdate>

export type Game = z.output<typeof GameInput> & {
  id: number
  createdAt: string
  updatedAt: string
}

/** Game as returned by list/detail endpoints, with aggregated play time. */
export type GameWithStats = Game & {
  /** Computed from schedules: scheduled days from start through today × hours/day. */
  playedHours: number
  scheduleCount: number
  /** Earliest schedule start (YYYY-MM-DD), or null if not scheduled. */
  scheduledFrom: string | null
  /** Latest schedule end (YYYY-MM-DD), or null if not scheduled. */
  scheduledTo: string | null
}

// ---------- Schedules ----------

const scheduleFields = z.object({
  gameId: z.number().int().positive(),
  startDate: PlanDate,
  endDate: PlanDate,
  hoursPerDay: z.number().gt(0, 'Must be more than 0').max(24, 'A day only has 24 hours'),
  /** Which days of the week this plan applies to. */
  weekdays: z.array(Weekday).min(1, 'Pick at least one day').default(ALL_WEEKDAYS),
  note: z.string().max(500).default(''),
})

const endAfterStart = (s: { startDate?: string; endDate?: string }) =>
  !s.startDate || !s.endDate || s.endDate >= s.startDate

export const ScheduleInput = scheduleFields.refine(endAfterStart, {
  message: 'End date must be on or after start date',
  path: ['endDate'],
})
export type ScheduleInput = z.input<typeof ScheduleInput>

export const ScheduleUpdate = scheduleFields
  .omit({ gameId: true })
  .partial()
  .refine(endAfterStart, {
    message: 'End date must be on or after start date',
    path: ['endDate'],
  })
export type ScheduleUpdate = z.input<typeof ScheduleUpdate>

export type Schedule = z.output<typeof scheduleFields> & { id: number; createdAt: string }

/** Schedule joined with a few game fields, for calendar views. */
export type ScheduleWithGame = Schedule & {
  gameTitle: string
  gameStatus: GameStatus
  gameCoverUrl: string
}

/** Result of "Finished early" (POST /games/:id/finish). */
export type FinishResult = { game: Game; endedPlans: number; removedPlans: number }

/** A planned "Close gaps" move, with the game's title for display. */
export type GapMoveWithGame = GapMove & { gameTitle: string }

export type GameDetail = GameWithStats & {
  schedules: Schedule[]
}

// ---------- Game lookup (Steam) ----------

export type GameSuggestion = { steamAppId: number; name: string; thumbnail: string }

export type GameLookupDetails = {
  steamAppId: number
  name: string
  coverUrl: string
  genre: string
  releaseDate: string
  comingSoon: boolean
}

/** Time to beat from IGDB, in hours (rounded to 0.5). null = IGDB has no number for that style. */
export type TimeToBeat = {
  rushed: number | null
  normal: number | null
  completionist: number | null
  /** How many players submitted times. Low counts are rough estimates. */
  submissions: number
  /** The IGDB game it matched, so you can tell if it picked the right one. */
  igdbName: string
  igdbUrl: string
}

/** `configured: false` = no Twitch/IGDB keys in apps/server/.env. `result: null` = not found. */
export type TimeToBeatLookup = { configured: boolean; result: TimeToBeat | null }

// ---------- Query params ----------

export const DateRangeQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  gameId: z.coerce.number().int().positive().optional(),
})

// ---------- Backup ----------

const kept = { id: z.number(), createdAt: z.string().optional() }

export const BackupFile = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  games: z.array(GameInput.extend({ ...kept, updatedAt: z.string().optional() })),
  schedules: z.array(scheduleFields.extend(kept)),
  /** Old backups may still contain manually logged sessions; they're ignored now. */
  sessions: z.array(z.unknown()).optional(),
})
export type BackupFile = z.infer<typeof BackupFile>
