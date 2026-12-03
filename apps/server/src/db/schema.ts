import type { GameStatus, Priority } from '@backlog/shared'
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
  (t) => [
    index('schedules_game_idx').on(t.gameId),
    index('schedules_dates_idx').on(t.startDate, t.endDate),
  ],
)
