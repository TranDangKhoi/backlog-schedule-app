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
  const titles = new Map(rows.map((r) => [r.id, r.gameTitle]))
  return planGapClosing(rows, localToday()).map((m) => ({
    ...m,
    gameTitle: titles.get(m.id) ?? '',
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
  .get('/gaps', async (c) => c.json(await planGaps()))

  /** Apply: move those plans. Recomputed here so it always matches the current data. */
  .post('/close-gaps', async (c) => {
    const moves = await planGaps()
    await db.transaction(async (tx) => {
      for (const m of moves) {
        await tx
          .update(schedules)
          .set({ startDate: m.newStart, endDate: m.newEnd })
          .where(eq(schedules.id, m.id))
      }
    })
    return c.json(moves)
  })

  /** List schedules overlapping [from, to] (both optional), joined with their game. */
  .get('/', validate('query', DateRangeQuery), async (c) => {
    const { from, to, gameId } = c.req.valid('query')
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
    return c.json(rows)
  })

  .post('/', validate('json', ScheduleInput), async (c) => {
    const input = c.req.valid('json')
    const conflict = await releaseConflict(input.gameId, input.startDate)
    if (conflict) return c.json({ error: conflict }, 400)
    const [schedule] = await db.insert(schedules).values(input).returning()
    return c.json(schedule, 201)
  })

  .patch('/:id', validate('param', IdParam), validate('json', ScheduleUpdate), async (c) => {
    const { id } = c.req.valid('param')
    const patch = c.req.valid('json')

    // Partial updates can still produce end < start, so check against the stored row.
    const [existing] = await db.select().from(schedules).where(eq(schedules.id, id))
    if (!existing) notFound('Schedule')
    const startDate = patch.startDate ?? existing.startDate
    const endDate = patch.endDate ?? existing.endDate
    if (endDate < startDate) {
      return c.json({ error: 'End date must be on or after start date' }, 400)
    }
    if (patch.startDate) {
      const conflict = await releaseConflict(existing.gameId, startDate)
      if (conflict) return c.json({ error: conflict }, 400)
    }

    const [schedule] = await db.update(schedules).set(patch).where(eq(schedules.id, id)).returning()
    return c.json(schedule)
  })

  .delete('/:id', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const [row] = await db
      .delete(schedules)
      .where(eq(schedules.id, id))
      .returning({ id: schedules.id })
    if (!row) notFound('Schedule')
    return c.body(null, 204)
  })
