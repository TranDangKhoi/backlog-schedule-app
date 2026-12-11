import {
  duplicateMessage,
  findDuplicate,
  GameInput,
  GameUpdate,
  localToday,
  playedHours,
  type Game,
  type GameDetail,
  type GameWithStats,
  titleKey,
  type Schedule,
} from '@backlog/shared'
import { and, asc, desc, eq, gt, lte } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { db, schema } from '../db'
import { IdParam, notFound, now, validate } from '../lib'

const { games, schedules } = schema

/** The fields duplicates are checked on, for every game. */
export const duplicateCheckList = () =>
  db.select({ id: games.id, title: games.title, steamAppId: games.steamAppId }).from(games)

/** 409 Conflict if the title or Steam app is already used by another game. */
async function refuseDuplicate(
  candidate: { title?: string; steamAppId?: number | null },
  ignoreId?: number,
) {
  const duplicate = findDuplicate(await duplicateCheckList(), candidate, ignoreId)
  if (duplicate) throw new HTTPException(409, { message: duplicateMessage(duplicate) })
}

/**
 * Adds the computed stats to a game. Played hours aren't logged by hand: they're
 * derived from the schedules (see packages/shared/src/played.ts).
 */
function withStats(game: Game, gameSchedules: Schedule[], today: string): GameWithStats {
  const starts = gameSchedules.map((schedule) => schedule.startDate).toSorted()
  const ends = gameSchedules.map((schedule) => schedule.endDate).toSorted()
  return {
    ...game,
    playedHours: playedHours(gameSchedules, today),
    scheduleCount: gameSchedules.length,
    scheduledFrom: starts[0] ?? null,
    scheduledTo: ends.at(-1) ?? null,
  }
}

export const gamesRoutes = new Hono()
  .get('/', async (context) => {
    const [allGames, allSchedules] = await Promise.all([
      db.select().from(games).orderBy(desc(games.updatedAt)),
      db.select().from(schedules),
    ])
    const today = localToday()
    const rows = allGames.map((game) =>
      withStats(
        game,
        allSchedules.filter((schedule) => schedule.gameId === game.id),
        today,
      ),
    )
    return context.json(rows)
  })

  .get('/:id', validate('param', IdParam), async (context) => {
    const { id } = context.req.valid('param')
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
    return context.json(detail)
  })

  .post('/', validate('json', GameInput), async (context) => {
    const input = context.req.valid('json')
    await refuseDuplicate(input)
    const [game] = await db.insert(games).values(input).returning()
    return context.json(game, 201)
  })

  .patch('/:id', validate('param', IdParam), validate('json', GameUpdate), async (context) => {
    const { id } = context.req.valid('param')
    const patch = context.req.valid('json')
    // Only what actually changes is checked, so a game that already had a twin before this
    // rule existed can still be edited (status, notes…) without being blocked.
    if (patch.title !== undefined || patch.steamAppId !== undefined) {
      const [current] = await db.select().from(games).where(eq(games.id, id))
      if (!current) notFound('Game')
      // Compared as keys: fixing a typo in case or punctuation isn't a new title.
      const titleChanged =
        patch.title !== undefined && titleKey(patch.title) !== titleKey(current.title)
      const steamChanged = patch.steamAppId !== undefined && patch.steamAppId !== current.steamAppId
      await refuseDuplicate(
        {
          title: titleChanged ? patch.title : undefined,
          steamAppId: steamChanged ? patch.steamAppId : undefined,
        },
        id,
      )
    }
    const [game] = await db
      .update(games)
      .set({ ...patch, updatedAt: now() })
      .where(eq(games.id, id))
      .returning()
    if (!game) notFound('Game')
    return context.json(game)
  })

  /**
   * "Finished early": mark the game completed and end its plans today.
   * A plan running today now ends today; plans that haven't started yet are removed.
   */
  .post('/:id/finish', validate('param', IdParam), async (context) => {
    const { id } = context.req.valid('param')
    const today = localToday()
    const result = await db.transaction(async (transaction) => {
      const [game] = await transaction
        .update(games)
        .set({ status: 'completed', updatedAt: now() })
        .where(eq(games.id, id))
        .returning()
      if (!game) notFound('Game')
      const ended = await transaction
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
      const removed = await transaction
        .delete(schedules)
        .where(and(eq(schedules.gameId, id), gt(schedules.startDate, today)))
        .returning({ id: schedules.id })
      return { game, endedPlans: ended.length, removedPlans: removed.length }
    })
    return context.json(result)
  })

  .delete('/:id', validate('param', IdParam), async (context) => {
    const { id } = context.req.valid('param')
    const [game] = await db.delete(games).where(eq(games.id, id)).returning({ id: games.id })
    if (!game) notFound('Game')
    return context.body(null, 204)
  })
