import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import * as schema from './schema'

export const dataDir = fileURLToPath(new URL('../../data/', import.meta.url))
const migrationsDir = fileURLToPath(new URL('../../drizzle/', import.meta.url))

mkdirSync(dataDir, { recursive: true })

// The whole database is a single file: apps/server/data/backlog.db
const url = process.env.DATABASE_URL ?? `file:${dataDir}backlog.db`
export const client = createClient({ url })

/** Path of the database file, or null if DATABASE_URL isn't a local file (no auto backups then). */
export const dbFile = url.startsWith('file:') ? url.slice('file:'.length) : null

export const db = drizzle(client, { schema })

/** Creates/updates tables. Runs on every start, so there's no manual setup step. */
export async function initDb() {
  await client.execute('PRAGMA foreign_keys = ON')
  await migrate(db, { migrationsFolder: migrationsDir })
}

export { schema }
