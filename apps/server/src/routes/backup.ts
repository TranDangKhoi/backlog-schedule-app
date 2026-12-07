import { BackupFile, type AutoBackupList } from '@backlog/shared'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { backupBeforeRestore, listAutoBackups } from '../auto-backup'
import { db, schema } from '../db'
import { validate } from '../lib'
import { currentSettings, writeSettings } from './settings'

const { games, schedules } = schema

export const backupRoutes = new Hono()
  /** Download everything as one JSON file. */
  .get('/export', async (c) => {
    const backup: BackupFile = {
      version: 1,
      exportedAt: new Date().toISOString(),
      games: await db.select().from(games),
      schedules: await db.select().from(schedules),
      settings: await currentSettings(),
    }
    c.header(
      'Content-Disposition',
      `attachment; filename="backlog-${backup.exportedAt.slice(0, 10)}.json"`,
    )
    return c.json(backup)
  })

  /** The automatic database copies in apps/server/data/backups/, newest first. */
  .get('/auto', (c) => c.json<AutoBackupList>(listAutoBackups()))

  /** Replace ALL data with the contents of a backup file. */
  .post('/import', validate('json', BackupFile), async (c) => {
    const backup = c.req.valid('json')
    // Safety net: a copy of the current database, so a wrong import can be undone.
    try {
      await backupBeforeRestore()
    } catch (err) {
      console.error('Backup before restore failed:', err)
      throw new HTTPException(500, {
        message: "Couldn't back up the current data first, so nothing was replaced",
      })
    }
    // Backups made before settings moved into the database have none: keep the current ones.
    const settings = { ...(await currentSettings()), ...backup.settings }
    await db.transaction(async (tx) => {
      await tx.delete(schedules)
      await tx.delete(games)
      if (backup.games.length) await tx.insert(games).values(backup.games)
      if (backup.schedules.length) await tx.insert(schedules).values(backup.schedules)
      await writeSettings(settings, tx)
    })
    return c.json({ games: backup.games.length, schedules: backup.schedules.length })
  })
