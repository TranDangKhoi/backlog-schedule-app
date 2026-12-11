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

const columnHelper = createColumnHelper<GameWithStats>()

// Must be a stable reference: a new `[]` every render makes TanStack Table re-render forever.
const NO_GAMES: GameWithStats[] = []

export function GamesPage() {
  useDocumentTitle('Backlog')
  const { q: searchText = '', status, toBuy } = route.useSearch()
  const navigate = useNavigate({ from: '/games' })
  const { data: allGames = NO_GAMES, isPending } = useQuery(gameQueries.list())
  // "Not bought" filter: applied before the table, so the tab counts follow it too.
  const games = useMemo(() => (toBuy ? allGames.filter(isToBuy) : allGames), [allGames, toBuy])
  const deleteGame = useDeleteGame()
  const setOwned = useSetOwned()
  // Prices sort by what you'd pay in VND, so different currencies compare fairly.
  const toDisplay = useDisplayConverter(allGames.map((game) => game.priceCurrency))
  const toBuyGames = allGames.filter(isToBuy)
  const toBuyTotal = usePriceTotal(toBuyGames)

  const queryClient = useQueryClient()
  const missingPrices = allGames.filter((game) => game.steamAppId && game.price == null).length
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
      return queryClient.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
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
      columnHelper.accessor('title', {
        header: 'Game',
        cell: ({ row: { original: game } }) => (
          <div className="flex items-center gap-3">
            <GameCover url={game.coverUrl} title={game.title} className="size-12.5" />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <Link
                  to="/games/$gameId"
                  params={{ gameId: game.id }}
                  className="truncate font-medium hover:underline"
                >
                  {game.title}
                </Link>
                <ReleaseBadge releaseDate={game.releaseDate} className="shrink-0" />
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {[game.platform, game.genre].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
          </div>
        ),
      }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (cellContext) => <StatusBadge status={cellContext.getValue()} />,
        filterFn: 'equals',
      }),
      columnHelper.accessor((game) => PRIORITY_META[game.priority].rank, {
        id: 'priority',
        header: 'Priority',
        cell: (cellContext) => <PriorityLabel priority={cellContext.row.original.priority} />,
      }),
      columnHelper.accessor((game) => progressPercent(game) ?? -1, {
        id: 'progress',
        header: 'Progress',
        cell: ({ row: { original: game } }) => {
          const percentComplete = progressPercent(game)
          return (
            <div className="grid w-32 gap-1">
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatHours(game.playedHours)}
                {game.estimatedHours != null ? ` / ${formatHours(game.estimatedHours)}` : ' played'}
              </span>
              {percentComplete != null && <Progress value={percentComplete} className="h-1.5" />}
            </div>
          )
        },
      }),
      // What you'd pay (after the sale), and whether you still have to buy it.
      columnHelper.accessor(
        (game) => {
          const amountToPay = payPrice(game)
          return amountToPay == null
            ? undefined
            : (toDisplay(amountToPay, game.priceCurrency) ?? amountToPay)
        },
        {
          id: 'price',
          header: 'Price',
          sortUndefined: 'last',
          cell: ({ row: { original: game } }) => (
            // w-max: the cell grows to fit the badge instead of spilling into the next column.
            <div className="grid w-max justify-items-start gap-1">
              {game.price != null && <PriceTag game={game} className="max-w-44 text-sm" />}
              {isToBuy(game) ? (
                <NotBoughtBadge />
              ) : (
                game.price == null && <span className="text-sm text-muted-foreground">—</span>
              )}
            </div>
          ),
        },
      ),
      // From/To span all of a game's schedules, so you can see when each plan ends
      // and pick the next start date. Unscheduled games sort last.
      columnHelper.accessor((game) => game.scheduledFrom ?? undefined, {
        id: 'from',
        header: 'From',
        sortUndefined: 'last',
        cell: ({ row: { original: game } }) =>
          game.scheduledFrom ? (
            <div className="text-sm whitespace-nowrap">
              {formatDay(game.scheduledFrom, 'MMM d, yyyy')}
              {game.scheduleCount > 1 && (
                <p className="text-xs text-muted-foreground">{game.scheduleCount} plans</p>
              )}
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">Not scheduled</span>
          ),
      }),
      columnHelper.accessor((game) => game.scheduledTo ?? undefined, {
        id: 'to',
        header: 'To',
        sortUndefined: 'last',
        cell: ({ row: { original: game } }) => {
          if (!game.scheduledTo) return <span className="text-sm text-muted-foreground">—</span>
          const ended = game.scheduledTo < todayIso()
          return (
            <div className={cn('text-sm whitespace-nowrap', ended && 'text-muted-foreground')}>
              {formatDay(game.scheduledTo, 'MMM d, yyyy')}
              {ended && <p className="text-xs">ended</p>}
            </div>
          )
        },
      }),
      columnHelper.accessor('updatedAt', {
        header: 'Updated',
        cell: (cellContext) => (
          <span className="text-sm text-muted-foreground">
            {new Date(cellContext.getValue()).toLocaleDateString()}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        cell: ({ row: { original: game } }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Actions">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setAction({ kind: 'schedule', game })}>
                <CalendarPlusIcon /> Schedule
              </DropdownMenuItem>
              {game.status !== 'completed' && (
                <DropdownMenuItem onSelect={() => finishGame(game.id)}>
                  <TrophyIcon /> Finished early
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setOwned(game, !game.owned)}>
                <ShoppingCartIcon /> {game.owned ? 'Mark as not bought' : 'Mark as bought'}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setAction({ kind: 'edit', game })}>
                <PencilIcon /> Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setAction({ kind: 'delete', game })}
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
      globalFilter: searchText,
      columnFilters,
    },
    onSortingChange: setSorting,
    autoResetPageIndex: false, // no pagination here
    // Search matches title, platform, genre or notes.
    globalFilterFn: (row, _columnId, filter: string) => {
      const game = row.original
      const haystack = `${game.title} ${game.platform} ${game.genre} ${game.notes}`.toLowerCase()
      return haystack.includes(filter.toLowerCase())
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const countByStatus = (statusToCount: Game['status']) =>
    games.filter((game) => game.status === statusToCount).length
  const rows = table.getRowModel().rows

  // The day after your last plan ends (or today if nothing is scheduled ahead):
  // a good "From" date for the next game you schedule.
  const lastPlannedDay = allGames.reduce<string | null>(
    (max, game) => (game.scheduledTo && (!max || game.scheduledTo > max) ? game.scheduledTo : max),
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
              onPressedChange={(isPressed) =>
                navigate({
                  search: (previousSearch) => ({
                    ...previousSearch,
                    toBuy: isPressed || undefined,
                  }),
                })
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
          onValueChange={(selectedStatus) =>
            navigate({
              search: (previousSearch) => ({
                ...previousSearch,
                status: selectedStatus === 'all' ? undefined : (selectedStatus as Game['status']),
              }),
            })
          }
        >
          <TabsList>
            <TabsTrigger value="all">All {!isPending && games.length}</TabsTrigger>
            {GAME_STATUSES.map((tabStatus) => (
              <TabsTrigger key={tabStatus} value={tabStatus}>
                {STATUS_META[tabStatus].label} {!isPending && countByStatus(tabStatus)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative ml-auto w-full sm:w-64">
          <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search games…"
            value={searchText}
            onChange={(event) =>
              navigate({
                search: (previousSearch) => ({
                  ...previousSearch,
                  q: event.target.value || undefined,
                }),
                replace: true,
              })
            }
          />
        </div>
      </div>

      <Card className="py-0">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted()
                  return (
                    <TableHead key={header.id}>
                      {header.column.getCanSort() && header.column.id !== 'actions' ? (
                        <button
                          type="button"
                          className="flex items-center gap-1 hover:text-foreground"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUpIcon className="size-3.5" />
                          ) : sorted === 'desc' ? (
                            <ArrowDownIcon className="size-3.5" />
                          ) : (
                            <ArrowUpDownIcon className="size-3.5 opacity-40" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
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
        onOpenChange={(isOpen) => !isOpen && close()}
      />
      {/* Edit and Schedule share one dialog: two tabs, opened on the one you picked. */}
      <GameDialog
        open={dialog.open && (action?.kind === 'edit' || action?.kind === 'schedule')}
        onOpenChange={(isOpen) => !isOpen && close()}
        game={action?.kind === 'edit' || action?.kind === 'schedule' ? action.game : undefined}
        tab={action?.kind === 'schedule' ? 'schedule' : 'details'}
      />
      <AlertDialog
        open={dialog.open && action?.kind === 'delete'}
        onOpenChange={(isOpen) => !isOpen && close()}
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
