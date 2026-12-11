import { z } from 'zod'
import type { GapMove } from './gaps'
import { STORE_CURRENCY, type SteamPrice } from './prices'

export * from './played'
export * from './gaps'
export * from './tags'
export * from './duplicates'
export * from './prices'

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
  .refine(
    (date) => date >= MIN_PLAN_DATE && date <= MAX_PLAN_DATE,
    'Pick a date between 2000 and 2100',
  )

/** 0 = Sunday … 6 = Saturday (same as JS `Date.getDay()`). */
export const Weekday = z.number().int().min(0).max(6)
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]

// ---------- Games ----------

/**
 * Update schemas are built from these plain fields, NOT from the input schemas: `.partial()`
 * keeps `.default()`s, so `{ status: 'playing' }` would come out with every other field reset
 * to its default and wipe the game's notes, cover, hours…
 */
const gameFields = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  /** Comma-separated tags, e.g. "Steam, PS5". See `splitTags` / `joinTags`. */
  platform: z.string().trim().max(300),
  /** Comma-separated tags, e.g. "Action, Souls-like". */
  genre: z.string().trim().max(300),
  status: GameStatus,
  priority: Priority,
  /** Rough length to beat, e.g. from HowLongToBeat. */
  estimatedHours: z.number().min(0).max(10_000).nullable(),
  coverUrl: z.url('Must be a valid URL').or(z.literal('')),
  /** Set when picked from Steam search. */
  steamAppId: z.number().int().positive().nullable(),
  /** YYYY-MM-DD. A date in the future = not out yet: it can't be scheduled before then. */
  releaseDate: IsoDate.nullable(),
  /** Full price before any sale, in `priceCurrency` (e.g. 1799 = ₴1,799). null = unknown. */
  price: z.number().min(0, "Price can't be negative").max(1_000_000_000).nullable(),
  /** ISO 4217 code. Prices from Steam come in your store's currency (UAH for Ukraine). */
  priceCurrency: z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code'),
  /** Discount off `price`, 0–100. See `salePrice`. */
  salePercent: z
    .number()
    .int('Whole percent only')
    .min(0, "Sale can't be negative")
    .max(100, "Sale can't be more than 100%"),
  /** You've bought it (on any store). Not-bought games add up to the "Still to buy" total. */
  owned: z.boolean(),
  notes: z.string().max(5000),
})

const fieldSchemas = gameFields.shape
export const GameInput = gameFields.extend({
  platform: fieldSchemas.platform.default(''),
  genre: fieldSchemas.genre.default(''),
  status: fieldSchemas.status.default('backlog'),
  priority: fieldSchemas.priority.default('medium'),
  estimatedHours: fieldSchemas.estimatedHours.default(null),
  coverUrl: fieldSchemas.coverUrl.default(''),
  steamAppId: fieldSchemas.steamAppId.default(null),
  releaseDate: fieldSchemas.releaseDate.default(null),
  price: fieldSchemas.price.default(null),
  priceCurrency: fieldSchemas.priceCurrency.default(STORE_CURRENCY),
  salePercent: fieldSchemas.salePercent.default(0),
  owned: fieldSchemas.owned.default(false),
  notes: fieldSchemas.notes.default(''),
})
export type GameInput = z.input<typeof GameInput>

export const GameUpdate = gameFields.partial()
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

const weekdaysField = z.array(Weekday).min(1, 'Pick at least one day')
const noteField = z.string().max(500)

const scheduleFields = z.object({
  gameId: z.number().int().positive(),
  startDate: PlanDate,
  endDate: PlanDate,
  hoursPerDay: z.number().gt(0, 'Must be more than 0').max(24, 'A day only has 24 hours'),
  /** Which days of the week this plan applies to. */
  weekdays: weekdaysField.default(ALL_WEEKDAYS),
  note: noteField.default(''),
})

const endAfterStart = (dateRange: { startDate?: string; endDate?: string }) =>
  !dateRange.startDate || !dateRange.endDate || dateRange.endDate >= dateRange.startDate

export const ScheduleInput = scheduleFields.refine(endAfterStart, {
  message: 'End date must be on or after start date',
  path: ['endDate'],
})
export type ScheduleInput = z.input<typeof ScheduleInput>

// Defaults removed before `.partial()`, for the same reason as GameUpdate.
export const ScheduleUpdate = scheduleFields
  .omit({ gameId: true })
  .extend({ weekdays: weekdaysField, note: noteField })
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

// ---------- Game lookup (Steam, plus IGDB for games Steam doesn't sell) ----------

/**
 * One search suggestion. `steam`: from the Steam store. `igdb`: from IGDB, for games Steam doesn't
 * sell (Minecraft, Epic exclusives…). An IGDB game that IGDB knows is on Steam carries its
 * `steamAppId` too, and is then treated like a Steam pick.
 */
export type GameSuggestion = {
  source: 'steam' | 'igdb'
  steamAppId: number | null
  igdbId: number | null
  name: string
  thumbnail: string
  /** Release year, when IGDB knows it (helps tell remakes and reboots apart). */
  year: number | null
}

/** Details of an IGDB game, used when the game isn't on Steam. */
export type IgdbGameDetails = {
  igdbId: number
  name: string
  coverUrl: string
  genre: string
  /** YYYY-MM-DD, or null when IGDB has no release date. */
  releaseDateIso: string | null
  comingSoon: boolean
  steamAppId: number | null
}

export type GameLookupDetails = {
  steamAppId: number
  name: string
  coverUrl: string
  genre: string
  /** As Steam shows it: "Mar 20, 2026", "Q2 2026", "Coming soon"… */
  releaseDate: string
  /** The same as YYYY-MM-DD, or null when Steam doesn't give an exact day. */
  releaseDateIso: string | null
  comingSoon: boolean
  /** Price in your Steam store (STORE_COUNTRY). null = not on sale there yet (no pre-purchase). */
  price: SteamPrice | null
  isFree: boolean
  /** In your Steam library? null = can't tell (Steam library not set up, or Steam didn't answer). */
  owned: boolean | null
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

// ---------- Settings ----------

export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

/** App settings, stored in the database (one row). */
export const SettingsFields = z.object({
  /** How many hours per day you're willing to game. Days planned above this get flagged. */
  dailyBudget: z.number().gt(0).max(24),
  /** 0 = Sunday, 1 = Monday: first column of the calendar. */
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  theme: z.enum(THEMES),
  /** The "From" date of the last schedule you saved; the default for the next one. */
  lastScheduleStart: IsoDate.nullable(),
  /** Steam profile URL, custom URL name or SteamID64, for the library import. */
  steamId: z.string().trim().max(200),
})
export type Settings = z.infer<typeof SettingsFields>
export const SettingsUpdate = SettingsFields.partial()
export type SettingsUpdate = z.infer<typeof SettingsUpdate>

export const DEFAULT_SETTINGS: Settings = {
  dailyBudget: 3,
  weekStartsOn: 1,
  theme: 'system',
  lastScheduleStart: null,
  steamId: '',
}

/** `settings: null` = never saved yet (the web app then uploads what it has locally). */
export type SettingsResponse = { settings: Settings | null }

// ---------- Automatic backups ----------

export type AutoBackup = { name: string; sizeBytes: number; createdAt: string }
export type AutoBackupList = { folder: string; keepDaily: number; backups: AutoBackup[] }

// ---------- Steam library import ----------

export type SteamOwnedGame = {
  steamAppId: number
  name: string
  /** Total playtime on Steam, in hours (1 decimal). */
  playtimeHours: number
  /** YYYY-MM-DD, or null if never played. */
  lastPlayed: string | null
  coverUrl: string
  /** Already a game in your backlog (matched by Steam app id). */
  inBacklog: boolean
}

export type SteamLibrary =
  | { status: 'not-configured' } // no STEAM_API_KEY in apps/server/.env
  | { status: 'no-profile' } // no Steam profile in settings yet
  | { status: 'ok'; steamId64: string; games: SteamOwnedGame[] }

export const SteamImportInput = z.object({
  games: z
    .array(
      z.object({
        steamAppId: z.number().int().positive(),
        name: z.string().trim().min(1).max(200),
      }),
    )
    .min(1, 'Pick at least one game')
    .max(10_000),
})
export type SteamImportInput = z.infer<typeof SteamImportInput>
export type SteamImportResult = { added: number; skipped: number }

/** Result of "mark games I own on Steam as bought". */
export type OwnedSyncResult =
  | { status: 'not-configured' } // no STEAM_API_KEY in apps/server/.env
  | { status: 'no-profile' } // no Steam profile in settings yet
  | { status: 'ok'; marked: number }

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
  /** Missing in backups made before settings moved into the database. */
  settings: SettingsUpdate.optional(),
  /** Old backups may still contain manually logged sessions; they're ignored now. */
  sessions: z.array(z.unknown()).optional(),
})
export type BackupFile = z.infer<typeof BackupFile>
