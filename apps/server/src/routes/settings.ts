import {
  DEFAULT_SETTINGS,
  SettingsUpdate,
  type Settings,
  type SettingsResponse,
} from '@backlog/shared'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { db, schema } from '../db'
import { now, validate } from '../lib'

const { settings } = schema
const ROW_ID = 1

/** The saved settings, or null if they were never saved. */
export async function readSettings(): Promise<Settings | null> {
  const [row] = await db.select().from(settings).where(eq(settings.id, ROW_ID))
  if (!row) return null
  const { id: _id, updatedAt: _updatedAt, ...values } = row
  return values
}

/** Saved settings, falling back to the defaults. */
export const currentSettings = async (): Promise<Settings> => ({
  ...DEFAULT_SETTINGS,
  ...(await readSettings()),
})

/** Insert or replace the settings row. Pass a transaction to write inside it. */
export async function writeSettings(values: Settings, transaction: Pick<typeof db, 'insert'> = db) {
  const row = { ...values, updatedAt: now() }
  await transaction
    .insert(settings)
    .values({ id: ROW_ID, ...row })
    .onConflictDoUpdate({ target: settings.id, set: row })
}

export const settingsRoutes = new Hono()
  .get('/', async (context) => context.json<SettingsResponse>({ settings: await readSettings() }))
  /** Change some settings; the others keep their saved (or default) values. */
  .patch('/', validate('json', SettingsUpdate), async (context) => {
    const next = { ...(await currentSettings()), ...context.req.valid('json') }
    await writeSettings(next)
    return context.json<Settings>(next)
  })
