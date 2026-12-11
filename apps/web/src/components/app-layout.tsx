import { Link, Outlet } from '@tanstack/react-router'
import {
  CalendarDaysIcon,
  Gamepad2Icon,
  LayoutDashboardIcon,
  LibraryIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useApplyTheme } from '@/hooks/use-apply-theme'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { useSettingsSync } from '@/hooks/use-settings-sync'
import { useSettings } from '@/store/settings'

const Devtools = import.meta.env.DEV
  ? lazy(() =>
      import('@/components/devtools').then((devtoolsModule) => ({
        default: devtoolsModule.Devtools,
      })),
    )
  : () => null

const NAV_LINKS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboardIcon },
  { to: '/games', label: 'Backlog', icon: LibraryIcon },
  { to: '/calendar', label: 'Calendar', icon: CalendarDaysIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
] as const

export function AppLayout() {
  useSettingsSync()
  const isDark = useApplyTheme()
  const theme = useSettings((settings) => settings.theme)
  const setTheme = useSettings((settings) => settings.setTheme)

  return (
    <TooltipProvider>
      <div className="min-h-svh bg-background">
        <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
            <Link to="/" className="mr-4 flex items-center gap-2 font-semibold">
              <Gamepad2Icon className="size-5 text-primary drop-shadow-[0_0_6px_var(--color-primary)]" />
              <span className="hidden font-heading font-bold tracking-wide uppercase sm:inline">
                Backlog <span className="text-primary">Scheduler</span>
              </span>
            </Link>
            <nav className="flex items-center gap-1">
              {NAV_LINKS.map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to}
                  activeOptions={{ exact: to === '/' }}
                  className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[status=active]:bg-primary/12 data-[status=active]:text-foreground data-[status=active]:[&_svg]:text-primary"
                >
                  <Icon className="size-4" />
                  <span className="hidden md:inline">{label}</span>
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Toggle theme"
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                title={`Theme: ${theme}`}
              >
                {isDark ? <SunIcon /> : <MoonIcon />}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6">
          <Outlet />
        </main>
      </div>

      <Toaster richColors position="bottom-right" />
      <Suspense>
        <Devtools />
      </Suspense>
    </TooltipProvider>
  )
}

export function NotFound() {
  useDocumentTitle('Page not found')
  return (
    <div className="grid place-items-center gap-3 py-24 text-center">
      <p className="font-heading text-5xl font-bold text-primary">404</p>
      <p className="text-muted-foreground">This page doesn't exist.</p>
      <Button asChild variant="outline">
        <Link to="/">Back to dashboard</Link>
      </Button>
    </div>
  )
}

/** Simple page title row used by every page. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-heading text-2xl font-bold tracking-wide">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
