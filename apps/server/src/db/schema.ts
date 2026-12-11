import type { GameStatus, Priority, Theme } from '@backlog/shared'
import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const timestamps = {
  createdAt: text('created_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
}

export const games = sqliteTable('games', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  platform: text('platform').notNull().default(''),
  genre: text('genre').notNull().default(''),
  status: text('status').$type<GameStatus>().notNull().default('backlog'),
  priority: text('priority').$type<Priority>().notNull().default('medium'),
  estimatedHours: real('estimated_hours'),
  coverUrl: text('cover_url').notNull().default(''),
  /** Set when the game was picked from Steam search; links to its store page. */
  steamAppId: integer('steam_app_id'),
  /** YYYY-MM-DD; in the future = not released yet. */
  releaseDate: text('release_date'),
  /** Full price in `priceCurrency` units (1799 = ₴1,799); null = unknown. */
  price: real('price'),
  priceCurrency: text('price_currency').notNull().default('UAH'),
  /** 0–100, applied to `price`. */
  salePercent: integer('sale_percent').notNull().default(0),
  /** Bought (on any store). Steam library imports and games found in your Steam library are. */
  owned: integer('owned', { mode: 'boolean' }).notNull().default(false),
  notes: text('notes').notNull().default(''),
  ...timestamps,
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
})

/** A plan: "play game X for N hours/day between these dates, on these weekdays". */
export const schedules = sqliteTable(
  'schedules',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    gameId: integer('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date').notNull(), // YYYY-MM-DD
    hoursPerDay: real('hours_per_day').notNull(),
    weekdays: text('weekdays', { mode: 'json' }).$type<number[]>().notNull(),
    note: text('note').notNull().default(''),
    ...timestamps,
  },
  (table) => [
    index('schedules_game_idx').on(table.gameId),
    index('schedules_dates_idx').on(table.startDate, table.endDate),
  ],
)

/**
 * App settings: a single row (id = 1). Before this table existed they lived in the browser's
 * localStorage, so each browser (and the desktop app window) had its own copy.
 */
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  dailyBudget: real('daily_budget').notNull(),
  weekStartsOn: integer('week_starts_on').$type<0 | 1>().notNull(),
  theme: text('theme').$type<Theme>().notNull(),
  lastScheduleStart: text('last_schedule_start'),
  steamId: text('steam_id').notNull().default(''),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
})
