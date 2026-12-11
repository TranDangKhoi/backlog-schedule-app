import { GameStatus } from '@backlog/shared'
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { AppLayout, NotFound } from '@/components/app-layout'
import { gameQueries, scheduleQueries } from '@/lib/queries'
import { queryClient } from '@/lib/query-client'
import { calendarRange } from '@/lib/schedule'
import { CalendarPage } from '@/routes/calendar'
import { DashboardPage } from '@/routes/dashboard'
import { GameDetailPage } from '@/routes/game-detail'
import { GamesPage } from '@/routes/games'
import { SettingsPage } from '@/routes/settings'
import { useSettings } from '@/store/settings'

/**
 * All routes in one file (code-based routing) — easy to see the whole app at a glance.
 * Search params are validated with zod so filters live in the URL and survive reloads.
 */
const rootRoute = createRootRoute({ component: AppLayout, notFoundComponent: NotFound })

/**
 * Prefetching: each route's loader starts fetching the data its page needs. Links preload on
 * hover/focus (`defaultPreload: 'intent'`), so by the time you click, the data is usually in
 * the TanStack Query cache. Loaders don't await it (`void`): pages still render right away and
 * show their skeletons if the data isn't there yet. Cached data that's still fresh isn't refetched.
 */

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: () => {
    void queryClient.prefetchQuery(gameQueries.list())
    void queryClient.prefetchQuery(scheduleQueries.list())
  },
  component: DashboardPage,
})

const gamesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/games',
  validateSearch: z.object({
    q: z.string().optional().catch(undefined),
    status: GameStatus.optional().catch(undefined),
    /** Only games you haven't bought yet. */
    toBuy: z.boolean().optional().catch(undefined),
  }),
  loader: () => {
    void queryClient.prefetchQuery(gameQueries.list())
    void queryClient.prefetchQuery(scheduleQueries.gaps())
  },
  component: GamesPage,
})

const gameDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/games/$gameId',
  params: {
    parse: (params) => ({ gameId: z.coerce.number().int().positive().parse(params.gameId) }),
    stringify: (params) => ({ gameId: String(params.gameId) }),
  },
  loader: ({ params }) => {
    void queryClient.prefetchQuery(gameQueries.detail(params.gameId))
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
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: ({ deps }) => {
    const { from, to } = calendarRange(deps.month, useSettings.getState().weekStartsOn)
    void queryClient.prefetchQuery(scheduleQueries.list({ from, to }))
    void queryClient.prefetchQuery(scheduleQueries.list())
    void queryClient.prefetchQuery(scheduleQueries.gaps())
  },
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

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  // Always run loaders on preload; TanStack Query decides whether a refetch is needed.
  defaultPreloadStaleTime: 0,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
