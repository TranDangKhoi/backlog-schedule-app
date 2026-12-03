import {
  GameInput,
  GameUpdate,
  localToday,
  playedHours,
  type Game,
  type GameDetail,
  type GameWithStats,
  type Schedule,
} from '@backlog/shared'
import { and, asc, desc, eq, gt, lte } from 'drizzle-orm'
import { Hono } from 'hono'
import { db, schema } from '../db'
import { IdParam, notFound, now, validate } from '../lib'

const { games, schedules } = schema

/**
 * Adds the computed stats to a game. Played hours aren't logged by hand: they're
 * derived from the schedules (see packages/shared/src/played.ts).
 */
function withStats(game: Game, gameSchedules: Schedule[], today: string): GameWithStats {
  const starts = gameSchedules.map((s) => s.startDate).toSorted()
  const ends = gameSchedules.map((s) => s.endDate).toSorted()
  return {
    ...game,
    playedHours: playedHours(gameSchedules, today),
    scheduleCount: gameSchedules.length,
    scheduledFrom: starts[0] ?? null,
    scheduledTo: ends.at(-1) ?? null,
  }
}

export const gamesRoutes = new Hono()
  .get('/', async (c) => {
    const [allGames, allSchedules] = await Promise.all([
      db.select().from(games).orderBy(desc(games.updatedAt)),
      db.select().from(schedules),
    ])
    const today = localToday()
    const rows = allGames.map((g) =>
      withStats(
        g,
        allSchedules.filter((s) => s.gameId === g.id),
        today,
      ),
    )
    return c.json(rows)
  })

  .get('/:id', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const [game] = await db.select().from(games).where(eq(games.id, id))
    if (!game) notFound('Game')

    const gameSchedules = await db
      .select()
      .from(schedules)
      .where(eq(schedules.gameId, id))
      .orderBy(asc(schedules.startDate))
    const detail: GameDetail = {
      ...withStats(game, gameSchedules, localToday()),
      schedules: gameSchedules,
    }
    return c.json(detail)
  })

  .post('/', validate('json', GameInput), async (c) => {
    const [game] = await db.insert(games).values(c.req.valid('json')).returning()
    return c.json(game, 201)
  })

  .patch('/:id', validate('param', IdParam), validate('json', GameUpdate), async (c) => {
    const { id } = c.req.valid('param')
    const [game] = await db
      .update(games)
      .set({ ...c.req.valid('json'), updatedAt: now() })
      .where(eq(games.id, id))
      .returning()
    if (!game) notFound('Game')
    return c.json(game)
  })

  /**
   * "Finished early": mark the game completed and end its plans today.
   * A plan running today now ends today; plans that haven't started yet are removed.
   */
  .post('/:id/finish', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const today = localToday()
    const result = await db.transaction(async (tx) => {
      const [game] = await tx
        .update(games)
        .set({ status: 'completed', updatedAt: now() })
        .where(eq(games.id, id))
        .returning()
      if (!game) notFound('Game')
      const ended = await tx
        .update(schedules)
        .set({ endDate: today })
        .where(
          and(
            eq(schedules.gameId, id),
            lte(schedules.startDate, today),
            gt(schedules.endDate, today),
          ),
        )
        .returning({ id: schedules.id })
      const removed = await tx
        .delete(schedules)
        .where(and(eq(schedules.gameId, id), gt(schedules.startDate, today)))
        .returning({ id: schedules.id })
      return { game, endedPlans: ended.length, removedPlans: removed.length }
    })
    return c.json(result)
  })

  .delete('/:id', validate('param', IdParam), async (c) => {
    const { id } = c.req.valid('param')
    const [game] = await db.delete(games).where(eq(games.id, id)).returning({ id: games.id })
    if (!game) notFound('Game')
    return c.body(null, 204)
  })
