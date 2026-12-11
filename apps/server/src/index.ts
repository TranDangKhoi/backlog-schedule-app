import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { startAutoBackups } from './auto-backup'
import { startPriceWatch } from './prices'
import { initDb } from './db'
import { backupRoutes } from './routes/backup'
import { gamesRoutes } from './routes/games'
import { lookupRoutes } from './routes/lookup'
import { pricesRoutes } from './routes/prices'
import { schedulesRoutes } from './routes/schedules'
import { settingsRoutes } from './routes/settings'
import { startOwnedWatch, steamRoutes } from './routes/steam'

await initDb()
startAutoBackups()
startPriceWatch()
startOwnedWatch()

const app = new Hono()

app.use(logger())

/**
 * This is a single-user app on your own machine, so only requests from this computer are allowed.
 * The listener below is bound to 127.0.0.1 (other computers can't connect at all); on top of that:
 * - Host check: blocks DNS rebinding, where a website you visit points its own domain at 127.0.0.1
 *   to read or change your data through your browser.
 * - Origin check: blocks other websites from sending write requests (POST/PATCH/DELETE) here.
 */
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const isLocal = (hostOrUrl: string | undefined) => {
  if (!hostOrUrl) return false
  try {
    const url = new URL(hostOrUrl.includes('://') ? hostOrUrl : `http://${hostOrUrl}`)
    return LOCAL_HOSTNAMES.has(url.hostname)
  } catch {
    return false
  }
}
app.use(async (c, next) => {
  if (!isLocal(c.req.header('host'))) return c.json({ error: 'Forbidden' }, 403)
  const origin = c.req.header('origin')
  if (origin && !isLocal(origin)) return c.json({ error: 'Forbidden' }, 403)
  await next()
})

app
  .basePath('/api')
  .get('/health', (c) => c.json({ ok: true }))
  .route('/games', gamesRoutes)
  .route('/schedules', schedulesRoutes)
  .route('/backup', backupRoutes)
  .route('/lookup', lookupRoutes)
  .route('/prices', pricesRoutes)
  .route('/settings', settingsRoutes)
  .route('/steam', steamRoutes)

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  console.error(err)
  return c.json({ error: 'Internal server error' }, 500)
})

// Unknown API paths get a JSON 404 (not the web app's index.html below).
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

// In production (`pnpm build && pnpm start`) the API also serves the built web app.
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url))
if (existsSync(webDist)) {
  app.use('/*', serveStatic({ root: webDist }))
  app.get('*', serveStatic({ path: `${webDist}index.html` }))
}

const port = Number(process.env.PORT ?? 3001)
// Loopback only: other devices on your network can't connect. Don't change this to 0.0.0.0.
const hostname = '127.0.0.1'
const server = serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`API ready on http://${hostname}:${port}`)
})

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `\nPort ${port} is already in use. Another API server is probably still running.\n` +
        `Stop it, or start this one with a different PORT (and update the proxy in apps/web/vite.config.ts).\n`,
    )
    process.exit(1)
  }
  throw err
})
