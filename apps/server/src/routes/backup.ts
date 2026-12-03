import { BackupFile } from '@backlog/shared'
import { Hono } from 'hono'
import { db, schema } from '../db'
import { validate } from '../lib'

const { games, schedules } = schema

export const backupRoutes = new Hono()
  /** Download everything as one JSON file. */
  .get('/export', async (c) => {
    const backup: BackupFile = {
      version: 1,
      exportedAt: new Date().toISOString(),
      games: await db.select().from(games),
      schedules: await db.select().from(schedules),
    }
    c.header(
      'Content-Disposition',
      `attachment; filename="backlog-${backup.exportedAt.slice(0, 10)}.json"`,
    )
    return c.json(backup)
  })

  /** Replace ALL data with the contents of a backup file. */
  .post('/import', validate('json', BackupFile), async (c) => {
    const backup = c.req.valid('json')
    await db.transaction(async (tx) => {
      await tx.delete(schedules)
      await tx.delete(games)
      if (backup.games.length) await tx.insert(games).values(backup.games)
      if (backup.schedules.length) await tx.insert(schedules).values(backup.schedules)
    })
    return c.json({ games: backup.games.length, schedules: backup.schedules.length })
  })
