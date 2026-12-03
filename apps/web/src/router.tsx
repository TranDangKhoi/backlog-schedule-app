import { GameStatus } from '@backlog/shared'
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { AppLayout, NotFound } from '@/components/app-layout'
import { CalendarPage } from '@/routes/calendar'
import { DashboardPage } from '@/routes/dashboard'
import { GameDetailPage } from '@/routes/game-detail'
import { GamesPage } from '@/routes/games'
import { SettingsPage } from '@/routes/settings'

/**
 * All routes in one file (code-based routing) — easy to see the whole app at a glance.
 * Search params are validated with zod so filters live in the URL and survive reloads.
 */
const rootRoute = createRootRoute({ component: AppLayout, notFoundComponent: NotFound })

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
})

const gamesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/games',
  validateSearch: z.object({
    q: z.string().optional().catch(undefined),
    status: GameStatus.optional().catch(undefined),
  }),
  component: GamesPage,
})

const gameDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/games/$gameId',
  params: {
    parse: (p) => ({ gameId: z.coerce.number().int().positive().parse(p.gameId) }),
    stringify: (p) => ({ gameId: String(p.gameId) }),
  },
  component: GameDetailPage,
})

const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/calendar',
  validateSearch: z.object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
      .catch(undefined),
    /** Highlight one game's plans across the calendar. */
    game: z.coerce.number().int().positive().optional().catch(undefined),
  }),
  component: CalendarPage,
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
})

const routeTree = rootRoute.addChildren([
  dashboardRoute,
  gamesRoute,
  gameDetailRoute,
  calendarRoute,
  settingsRoute,
])

export const router = createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
