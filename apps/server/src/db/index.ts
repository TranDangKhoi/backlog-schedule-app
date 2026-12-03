import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import * as schema from './schema'

const dataDir = fileURLToPath(new URL('../../data/', import.meta.url))
const migrationsDir = fileURLToPath(new URL('../../drizzle/', import.meta.url))

mkdirSync(dataDir, { recursive: true })

// The whole database is a single file: apps/server/data/backlog.db
const client = createClient({ url: process.env.DATABASE_URL ?? `file:${dataDir}backlog.db` })

export const db = drizzle(client, { schema })

/** Creates/updates tables. Runs on every start, so there's no manual setup step. */
export async function initDb() {
  await client.execute('PRAGMA foreign_keys = ON')
  await migrate(db, { migrationsFolder: migrationsDir })
}

export { schema }
