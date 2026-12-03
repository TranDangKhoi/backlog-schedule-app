import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { initDb } from './db'
import { backupRoutes } from './routes/backup'
import { gamesRoutes } from './routes/games'
import { lookupRoutes } from './routes/lookup'
import { schedulesRoutes } from './routes/schedules'

await initDb()

const app = new Hono()

app.use(logger())

app
  .basePath('/api')
  .get('/health', (c) => c.json({ ok: true }))
  .route('/games', gamesRoutes)
  .route('/schedules', schedulesRoutes)
  .route('/backup', backupRoutes)
  .route('/lookup', lookupRoutes)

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
const server = serve({ fetch: app.fetch, port }, () => {
  console.log(`API ready on http://localhost:${port}`)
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
