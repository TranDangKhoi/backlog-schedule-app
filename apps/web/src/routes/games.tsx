import { PageHeader } from '@/components/app-layout'
import {
  GameCover,
  NotBoughtBadge,
  PriorityLabel,
  ReleaseBadge,
  StatusBadge,
} from '@/components/game-badges'
import { PriceTag } from '@/components/price-tag'
import { CloseGapsButton } from '@/components/close-gaps-button'
import { GameDialog } from '@/components/game-dialog'
import { TableRowsSkeleton } from '@/components/skeletons'
import { SteamImportDialog } from '@/components/steam-import-dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Toggle } from '@/components/ui/toggle'
import { useDialog } from '@/hooks/use-dialog'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { PRIORITY_META, STATUS_META } from '@/lib/game-meta'
import { api } from '@/lib/api'
import { formatConverted, isToBuy, payPrice, useDisplayConverter, usePriceTotal } from '@/lib/money'
import { gameQueries, useDeleteGame, useFinishGame, useSetOwned } from '@/lib/queries'
import { formatDay, formatHours, progressPercent, shiftIso, todayIso } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { DISPLAY_CURRENCY, GAME_STATUSES, type Game, type GameWithStats } from '@backlog/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table'
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  CalendarPlusIcon,
  DownloadIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  ShoppingCartIcon,
  Trash2Icon,
  TrophyIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

const route = getRouteApi('/games')

/** Which dialog is open, and for which game. One piece of state instead of five booleans. */
type Action = { kind: 'add' } | { kind: 'edit' | 'schedule' | 'delete'; game: GameWithStats }

const col = createColumnHelper<GameWithStats>()

// Must be a stable reference: a new `[]` every render makes TanStack Table re-render forever.
const NO_GAMES: GameWithStats[] = []

export function GamesPage() {
  useDocumentTitle('Backlog')
  const { q = '', status, toBuy } = route.useSearch()
  const navigate = useNavigate({ from: '/games' })
  const { data: allGames = NO_GAMES, isPending } = useQuery(gameQueries.list())
  // "Not bought" filter: applied before the table, so the tab counts follow it too.
  const games = useMemo(() => (toBuy ? allGames.filter(isToBuy) : allGames), [allGames, toBuy])
  const deleteGame = useDeleteGame()
  const setOwned = useSetOwned()
  // Prices sort by what you'd pay in VND, so different currencies compare fairly.
  const toDisplay = useDisplayConverter(allGames.map((g) => g.priceCurrency))
  const toBuyGames = allGames.filter(isToBuy)
  const toBuyTotal = usePriceTotal(toBuyGames)

  const qc = useQueryClient()
  const missingPrices = allGames.filter((g) => g.steamAppId && g.price == null).length
  const fillPrices = useMutation({
    mutationFn: () => api.prices.check('all'),
    onSuccess: ({ filled, noPrice }) => {
      const description = noPrice
        ? `${noPrice} game${noPrice === 1 ? ' has' : 's have'} no price on Steam (free, not out yet, or not sold in your region). Type those in yourself if you like.`
        : undefined
      if (filled)
        toast.success(`Filled in ${filled} price${filled === 1 ? '' : 's'} from Steam`, {
          description,
        })
      else toast.info('No new prices on Steam', { description })
      return qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
  })

  const dialog = useDialog<Action>()
  const setAction = dialog.show
  const finishGame = useFinishGame().mutate
  const action = dialog.data
  const [sorting, setSorting] = useState<SortingState>([{ id: 'from', desc: false }]) // soonest first; unscheduled last
  const close = dialog.close
  const [steamImportOpen, setSteamImportOpen] = useState(false)

  const columns = useMemo(
    () => [
      col.accessor('title', {
        header: 'Game',
        cell: ({ row: { original: g } }) => (
          <div className="flex items-center gap-3">
            <GameCover url={g.coverUrl} title={g.title} className="size-12.5" />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <Link
                  to="/games/$gameId"
                  params={{ gameId: g.id }}
                  className="truncate font-medium hover:underline"
                >
                  {g.title}
                </Link>
                <ReleaseBadge releaseDate={g.releaseDate} className="shrink-0" />
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {[g.platform, g.genre].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
          </div>
        ),
      }),
      col.accessor('status', {
        header: 'Status',
        cell: (c) => <StatusBadge status={c.getValue()} />,
        filterFn: 'equals',
      }),
      col.accessor((g) => PRIORITY_META[g.priority].rank, {
        id: 'priority',
        header: 'Priority',
        cell: (c) => <PriorityLabel priority={c.row.original.priority} />,
      }),
      col.accessor((g) => progressPercent(g) ?? -1, {
        id: 'progress',
        header: 'Progress',
        cell: ({ row: { original: g } }) => {
          const pct = progressPercent(g)
          return (
            <div className="grid w-32 gap-1">
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatHours(g.playedHours)}
                {g.estimatedHours != null ? ` / ${formatHours(g.estimatedHours)}` : ' played'}
              </span>
              {pct != null && <Progress value={pct} className="h-1.5" />}
            </div>
          )
        },
      }),
      // What you'd pay (after the sale), and whether you still have to buy it.
      col.accessor(
        (g) => {
          const pay = payPrice(g)
          return pay == null ? undefined : (toDisplay(pay, g.priceCurrency) ?? pay)
        },
        {
          id: 'price',
          header: 'Price',
          sortUndefined: 'last',
          cell: ({ row: { original: g } }) => (
            // w-max: the cell grows to fit the badge instead of spilling into the next column.
            <div className="grid w-max justify-items-start gap-1">
              {g.price != null && <PriceTag game={g} className="max-w-44 text-sm" />}
              {isToBuy(g) ? (
                <NotBoughtBadge />
              ) : (
                g.price == null && <span className="text-sm text-muted-foreground">—</span>
              )}
            </div>
          ),
        },
      ),
      // From/To span all of a game's schedules, so you can see when each plan ends
      // and pick the next start date. Unscheduled games sort last.
      col.accessor((g) => g.scheduledFrom ?? undefined, {
        id: 'from',
        header: 'From',
        sortUndefined: 'last',
        cell: ({ row: { original: g } }) =>
          g.scheduledFrom ? (
            <div className="text-sm whitespace-nowrap">
              {formatDay(g.scheduledFrom, 'MMM d, yyyy')}
              {g.scheduleCount > 1 && (
                <p className="text-xs text-muted-foreground">{g.scheduleCount} plans</p>
              )}
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">Not scheduled</span>
          ),
      }),
      col.accessor((g) => g.scheduledTo ?? undefined, {
        id: 'to',
        header: 'To',
        sortUndefined: 'last',
        cell: ({ row: { original: g } }) => {
          if (!g.scheduledTo) return <span className="text-sm text-muted-foreground">—</span>
          const ended = g.scheduledTo < todayIso()
          return (
            <div className={cn('text-sm whitespace-nowrap', ended && 'text-muted-foreground')}>
              {formatDay(g.scheduledTo, 'MMM d, yyyy')}
              {ended && <p className="text-xs">ended</p>}
            </div>
          )
        },
      }),
      col.accessor('updatedAt', {
        header: 'Updated',
        cell: (c) => (
          <span className="text-sm text-muted-foreground">
            {new Date(c.getValue()).toLocaleDateString()}
          </span>
        ),
      }),
      col.display({
        id: 'actions',
        cell: ({ row: { original: g } }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Actions">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setAction({ kind: 'schedule', game: g })}>
                <CalendarPlusIcon /> Schedule
              </DropdownMenuItem>
              {g.status !== 'completed' && (
                <DropdownMenuItem onSelect={() => finishGame(g.id)}>
                  <TrophyIcon /> Finished early
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setOwned(g, !g.owned)}>
                <ShoppingCartIcon /> {g.owned ? 'Mark as not bought' : 'Mark as bought'}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setAction({ kind: 'edit', game: g })}>
                <PencilIcon /> Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setAction({ kind: 'delete', game: g })}
              >
                <Trash2Icon /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      }),
    ],
    [setAction, finishGame, setOwned, toDisplay],
  )

  // Memoized for the same reason as NO_GAMES: a fresh array each render re-triggers filtering.
  const columnFilters = useMemo(() => (status ? [{ id: 'status', value: status }] : []), [status])

  const table = useReactTable({
    data: games,
    columns,
    state: {
      sorting,
      globalFilter: q,
      columnFilters,
    },
    onSortingChange: setSorting,
    autoResetPageIndex: false, // no pagination here
    // Search matches title, platform, genre or notes.
    globalFilterFn: (row, _col, filter: string) => {
      const g = row.original
      const haystack = `${g.title} ${g.platform} ${g.genre} ${g.notes}`.toLowerCase()
      return haystack.includes(filter.toLowerCase())
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const countByStatus = (s: Game['status']) => games.filter((g) => g.status === s).length
  const rows = table.getRowModel().rows

  // The day after your last plan ends (or today if nothing is scheduled ahead):
  // a good "From" date for the next game you schedule.
  const lastPlannedDay = allGames.reduce<string | null>(
    (max, g) => (g.scheduledTo && (!max || g.scheduledTo > max) ? g.scheduledTo : max),
    null,
  )
  const today = todayIso()
  const nextFreeDay =
    lastPlannedDay && lastPlannedDay >= today ? shiftIso(lastPlannedDay, 1) : today

  return (
    <>
      <PageHeader title="Backlog" description={isPending ? 'Loading…' : `${allGames.length} games`}>
        {missingPrices > 0 && (
          <Button
            variant="outline"
            disabled={fillPrices.isPending}
            onClick={() => fillPrices.mutate()}
            title={`${missingPrices} Steam game${missingPrices === 1 ? ' has' : 's have'} no price yet. Prices you typed are never changed.`}
          >
            <RefreshCwIcon className={fillPrices.isPending ? 'animate-spin' : undefined} />
            {fillPrices.isPending ? 'Filling prices…' : 'Fill prices from Steam'}
          </Button>
        )}
        <Button variant="outline" onClick={() => setSteamImportOpen(true)}>
          <DownloadIcon /> Import from Steam
        </Button>
        <Button onClick={() => setAction({ kind: 'add' })}>
          <PlusIcon /> Add game
        </Button>
      </PageHeader>

      {!isPending && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <CalendarPlusIcon className="size-4" />
          {lastPlannedDay && lastPlannedDay >= today ? (
            <span>
              Your plans run until{' '}
              <span className="font-medium text-foreground">
                {formatDay(lastPlannedDay, 'MMM d, yyyy')}
              </span>
              . Next free day:{' '}
              <span className="font-medium text-foreground">
                {formatDay(nextFreeDay, 'EEE, MMM d, yyyy')}
              </span>
            </span>
          ) : (
            <span>Nothing scheduled ahead. You can start a new game today.</span>
          )}
          <CloseGapsButton />
        </div>
      )}

      {!isPending && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <ShoppingCartIcon className="size-4" />
          {toBuyGames.length ? (
            <span>
              Still to buy:{' '}
              <span className="font-medium text-foreground">
                {toBuyGames.length} game{toBuyGames.length === 1 ? '' : 's'}
              </span>
              {toBuyTotal.priced > 0 && (
                <>
                  {' · '}
                  <span className="font-medium text-foreground tabular-nums">
                    {toBuyTotal.text}
                  </span>
                  {toBuyTotal.foreign && toBuyTotal.converted != null && (
                    <span className="tabular-nums">
                      {' '}
                      ≈ {formatConverted(toBuyTotal.converted, DISPLAY_CURRENCY)}
                    </span>
                  )}
                </>
              )}
              {toBuyTotal.unpriced > 0 && ` (${toBuyTotal.unpriced} without a price)`}
            </span>
          ) : (
            <span>You've bought every game on your list.</span>
          )}
          {(toBuyGames.length > 0 || toBuy) && (
            <Toggle
              size="sm"
              variant="outline"
              pressed={!!toBuy}
              onPressedChange={(on) =>
                navigate({ search: (s) => ({ ...s, toBuy: on || undefined }) })
              }
            >
              {toBuy ? 'Showing only these' : 'Show only these'}
            </Toggle>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={status ?? 'all'}
          onValueChange={(v) =>
            navigate({
              search: (s) => ({ ...s, status: v === 'all' ? undefined : (v as Game['status']) }),
            })
          }
        >
          <TabsList>
            <TabsTrigger value="all">All {!isPending && games.length}</TabsTrigger>
            {GAME_STATUSES.map((s) => (
              <TabsTrigger key={s} value={s}>
                {STATUS_META[s].label} {!isPending && countByStatus(s)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative ml-auto w-full sm:w-64">
          <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search games…"
            value={q}
            onChange={(e) =>
              navigate({ search: (s) => ({ ...s, q: e.target.value || undefined }), replace: true })
            }
          />
        </div>
      </div>

      <Card className="py-0">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted()
                  return (
                    <TableHead key={h.id}>
                      {h.column.getCanSort() && h.column.id !== 'actions' ? (
                        <button
                          type="button"
                          className="flex items-center gap-1 hover:text-foreground"
                          onClick={h.column.getToggleSortingHandler()}
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUpIcon className="size-3.5" />
                          ) : sorted === 'desc' ? (
                            <ArrowDownIcon className="size-3.5" />
                          ) : (
                            <ArrowUpDownIcon className="size-3.5 opacity-40" />
                          )}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {isPending && <TableRowsSkeleton cols={columns.length} />}
            {!isPending && rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-32 text-center text-muted-foreground"
                >
                  {allGames.length ? 'No games match your filters.' : 'No games yet. Add one!'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <SteamImportDialog open={steamImportOpen} onOpenChange={setSteamImportOpen} />
      {/* Adding a game: same tabs, so you can schedule it before saving. */}
      <GameDialog
        open={dialog.open && action?.kind === 'add'}
        onOpenChange={(o) => !o && close()}
      />
      {/* Edit and Schedule share one dialog: two tabs, opened on the one you picked. */}
      <GameDialog
        open={dialog.open && (action?.kind === 'edit' || action?.kind === 'schedule')}
        onOpenChange={(o) => !o && close()}
        game={action?.kind === 'edit' || action?.kind === 'schedule' ? action.game : undefined}
        tab={action?.kind === 'schedule' ? 'schedule' : 'details'}
      />
      <AlertDialog
        open={dialog.open && action?.kind === 'delete'}
        onOpenChange={(o) => !o && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {action?.kind === 'delete' && action.game.title}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This also deletes its schedules. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => action?.kind === 'delete' && deleteGame.mutate(action.game.id)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
