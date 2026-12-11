/**
 * Automatic backups: copies of the whole SQLite database in apps/server/data/backups/.
 *
 * - One "daily" copy, made when the server starts (and re-checked every few hours while it
 *   runs), at most one per day. The newest KEEP_DAILY are kept.
 * - One "before-restore" copy right before Settings → Import replaces all your data.
 *   The newest KEEP_BEFORE_RESTORE are kept.
 *
 * Copies are made with SQLite's `VACUUM INTO`, which writes a consistent snapshot even while
 * the database is open. To restore one, see "Backups" in the README.
 */
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AutoBackup, AutoBackupList } from '@backlog/shared'
import { localToday } from '@backlog/shared'
import { client, dbFile } from './db'

/** Next to the database file: apps/server/data/backups/ */
export const backupFolder = join(dirname(dbFile ?? '.'), 'backups')
const KEEP_DAILY = 14
const KEEP_BEFORE_RESTORE = 5
const CHECK_INTERVAL_MILLISECONDS = 6 * 60 * 60 * 1000

const DAILY = /^backlog-\d{4}-\d{2}-\d{2}\.db$/
const BEFORE_RESTORE = /^backlog-\d{4}-\d{2}-\d{2}-\d{6}-before-restore\.db$/

function listFiles() {
  try {
    return readdirSync(backupFolder).filter(
      (fileName) => DAILY.test(fileName) || BEFORE_RESTORE.test(fileName),
    )
  } catch {
    return []
  }
}

/** Delete all but the newest `keep` files matching `pattern` (names sort by date). */
function prune(pattern: RegExp, keep: number) {
  const filesToDelete = listFiles()
    .filter((fileName) => pattern.test(fileName))
    .toSorted()
    .slice(0, -keep)
  for (const fileName of filesToDelete) rmSync(join(backupFolder, fileName), { force: true })
}

async function snapshot(fileName: string) {
  mkdirSync(backupFolder, { recursive: true })
  const target = join(backupFolder, fileName).replaceAll("'", "''")
  await client.execute(`VACUUM INTO '${target}'`)
}

/** Today's daily backup, unless it already exists. */
export async function dailyBackup() {
  if (!dbFile) return // DATABASE_URL isn't a local file: nothing to copy
  const name = `backlog-${localToday()}.db`
  if (listFiles().includes(name)) return
  try {
    await snapshot(name)
    prune(DAILY, KEEP_DAILY)
    console.log(`Automatic backup saved: ${name}`)
  } catch (error) {
    console.error('Automatic backup failed:', error)
  }
}

/** A copy taken right before an import replaces everything. Throws if it fails. */
export async function backupBeforeRestore() {
  if (!dbFile) return
  const time = new Date().toTimeString().slice(0, 8).replaceAll(':', '')
  await snapshot(`backlog-${localToday()}-${time}-before-restore.db`)
  prune(BEFORE_RESTORE, KEEP_BEFORE_RESTORE)
}

/** Daily backup now, then re-check every few hours (for servers left running for days). */
export function startAutoBackups() {
  void dailyBackup()
  setInterval(() => void dailyBackup(), CHECK_INTERVAL_MILLISECONDS).unref()
}

export function listAutoBackups(): AutoBackupList {
  const backups: AutoBackup[] = listFiles()
    .map((name) => {
      const stat = statSync(join(backupFolder, name))
      return { name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() }
    })
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { folder: backupFolder, keepDaily: KEEP_DAILY, backups }
}
