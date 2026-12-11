import {
  DateRangeQuery,
  localToday,
  planGapClosing,
  ScheduleInput,
  ScheduleUpdate,
  type GapMoveWithGame,
  type ScheduleWithGame,
} from '@backlog/shared'
import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { Hono } from 'hono'
import { db, schema } from '../db'
import { IdParam, notFound, validate } from '../lib'

const { games, schedules } = schema

/** Works out which upcoming plans "Close gaps" would move (see packages/shared/src/gaps.ts). */
async function planGaps(): Promise<GapMoveWithGame[]> {
  const rows = await db
    .select({
      id: schedules.id,
      startDate: schedules.startDate,
      endDate: schedules.endDate,
      weekdays: schedules.weekdays,
      notBefore: games.releaseDate,
      gameTitle: games.title,
    })
    .from(schedules)
    .innerJoin(games, eq(games.id, schedules.gameId))
  const titles = new Map(rows.map((row) => [row.id, row.gameTitle]))
  return planGapClosing(rows, localToday()).map((move) => ({
    ...move,
    gameTitle: titles.get(move.id) ?? '',
  }))
}

/** A plan can't start before its game comes out. Returns an error message, or null if fine. */
async function releaseConflict(gameId: number, startDate: string) {
  const [game] = await db
    .select({ title: games.title, releaseDate: games.releaseDate })
    .from(games)
    .where(eq(games.id, gameId))
  if (!game) notFound('Game')
  return game.releaseDate && startDate < game.releaseDate
    ? `${game.title} comes out on ${game.releaseDate}. Start on or after that day.`
    : null
}

export const schedulesRoutes = new Hono()
  /** Preview: which plans would move, and to which dates. Changes nothing. */
  .get('/gaps', async (context) => context.json(await planGaps()))

  /** Apply: move those plans. Recomputed here so it always matches the current data. */
  .post('/close-gaps', async (context) => {
    const moves = await planGaps()
    await db.transaction(async (transaction) => {
      for (const move of moves) {
        await transaction
          .update(schedules)
          .set({ startDate: move.newStart, endDate: move.newEnd })
          .where(eq(schedules.id, move.id))
      }
    })
    return context.json(moves)
  })

  /** List schedules overlapping [from, to] (both optional), joined with their game. */
  .get('/', validate('query', DateRangeQuery), async (context) => {
    const { from, to, gameId } = context.req.valid('query')
    const rows: ScheduleWithGame[] = await db
      .select({
        id: schedules.id,
        gameId: schedules.gameId,
        startDate: schedules.startDate,
        endDate: schedules.endDate,
        hoursPerDay: schedules.hoursPerDay,
        weekdays: schedules.weekdays,
        note: schedules.note,
        createdAt: schedules.createdAt,
        gameTitle: games.title,
        gameStatus: games.status,
        gameCoverUrl: games.coverUrl,
      })
      .from(schedules)
      .innerJoin(games, eq(games.id, schedules.gameId))
      .where(
        and(
          // Overlap check: a schedule overlaps the range if it ends after `from` and starts before `to`.
          from ? gte(schedules.endDate, from) : undefined,
          to ? lte(schedules.startDate, to) : undefined,
          gameId ? eq(schedules.gameId, gameId) : undefined,
        ),
      )
      .orderBy(asc(schedules.startDate))
    return context.json(rows)
  })

  .post('/', validate('json', ScheduleInput), async (context) => {
    const input = context.req.valid('json')
    const conflict = await releaseConflict(input.gameId, input.startDate)
    if (conflict) return context.json({ error: conflict }, 400)
    const [schedule] = await db.insert(schedules).values(input).returning()
    return context.json(schedule, 201)
  })

  .patch('/:id', validate('param', IdParam), validate('json', ScheduleUpdate), async (context) => {
    const { id } = context.req.valid('param')
    const patch = context.req.valid('json')

    // Partial updates can still produce end < start, so check against the stored row.
    const [existing] = await db.select().from(schedules).where(eq(schedules.id, id))
    if (!existing) notFound('Schedule')
    const startDate = patch.startDate ?? existing.startDate
    const endDate = patch.endDate ?? existing.endDate
    if (endDate < startDate) {
      return context.json({ error: 'End date must be on or after start date' }, 400)
    }
    if (patch.startDate) {
      const conflict = await releaseConflict(existing.gameId, startDate)
      if (conflict) return context.json({ error: conflict }, 400)
    }

    const [schedule] = await db.update(schedules).set(patch).where(eq(schedules.id, id)).returning()
    return context.json(schedule)
  })

  .delete('/:id', validate('param', IdParam), async (context) => {
    const { id } = context.req.valid('param')
    const [row] = await db
      .delete(schedules)
      .where(eq(schedules.id, id))
      .returning({ id: schedules.id })
    if (!row) notFound('Schedule')
    return context.body(null, 204)
  })
