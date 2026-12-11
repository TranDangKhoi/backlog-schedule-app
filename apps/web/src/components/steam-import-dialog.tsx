import type { SteamOwnedGame } from '@backlog/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLinkIcon, Loader2Icon, SearchIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { GameCover } from '@/components/game-badges'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api } from '@/lib/api'
import { formatDay, formatHours } from '@/lib/schedule'
import { useSettings } from '@/store/settings'

const libraryKey = ['steam', 'library'] as const

type Props = { open: boolean; onOpenChange: (open: boolean) => void }

/** Pick games from your Steam library and add them to the backlog. */
export function SteamImportDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {/* Mounted only while open, so the picks reset every time. */}
        <SteamImport onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function SteamImport({ onDone }: { onDone: () => void }) {
  const library = useQuery({
    queryKey: libraryKey,
    queryFn: api.steam.library,
    retry: false,
    staleTime: 5 * 60_000,
  })

  let body: React.ReactNode
  if (library.isPending)
    body = (
      <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" /> Loading your Steam library…
      </p>
    )
  else if (library.isError)
    body = (
      <div className="grid gap-3">
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          {library.error.message}
        </p>
        <ProfileForm />
      </div>
    )
  else if (library.data.status === 'not-configured') body = <SetupSteps />
  else if (library.data.status === 'no-profile') body = <ProfileForm />
  else return <GamePicker games={library.data.games} onDone={onDone} />

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import from Steam</DialogTitle>
        <DialogDescription>Add games you own on Steam to your backlog.</DialogDescription>
      </DialogHeader>
      {body}
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Close
        </Button>
      </DialogFooter>
    </>
  )
}

/** Shown until STEAM_API_KEY is set on the server. */
function SetupSteps() {
  return (
    <div className="grid gap-2 text-sm">
      <p>This needs a free Steam Web API key, kept on your computer only:</p>
      <ol className="grid list-decimal gap-1.5 pl-5 text-muted-foreground">
        <li>
          Open{' '}
          <a
            href="https://steamcommunity.com/dev/apikey"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-foreground underline underline-offset-2"
          >
            steamcommunity.com/dev/apikey <ExternalLinkIcon className="size-3" />
          </a>{' '}
          and log in. For "Domain name" type <code>localhost</code>, then Register.
        </li>
        <li>
          Copy the key into <code>apps/server/.env</code> as <code>STEAM_API_KEY=…</code> (see{' '}
          <code>.env.example</code>).
        </li>
        <li>Restart the app, then open this again.</li>
      </ol>
    </div>
  )
}

/** Ask for the Steam profile, save it to settings, then load the library. */
function ProfileForm() {
  const queryClient = useQueryClient()
  const saved = useSettings((settings) => settings.steamId)
  const [value, setValue] = useState(saved)
  const save = useMutation({
    mutationFn: (steamId: string) => api.settings.update({ steamId }),
    onSuccess: (settings) => {
      useSettings.setState({ steamId: settings.steamId })
      return queryClient.resetQueries({ queryKey: libraryKey })
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <form
      className="grid gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) save.mutate(value.trim())
      }}
    >
      <label htmlFor="steam-profile" className="font-medium">
        Your Steam profile
      </label>
      <div className="flex gap-2">
        <Input
          id="steam-profile"
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="https://steamcommunity.com/id/yourname"
        />
        <Button type="submit" disabled={!value.trim() || save.isPending}>
          {save.isPending ? 'Loading…' : 'Load library'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Your profile link, custom URL name or 17-digit SteamID. In Steam → Edit Profile → Privacy
        Settings, "Game details" must be Public.
      </p>
    </form>
  )
}

type Sort = 'name' | 'playtime' | 'recent'

function GamePicker({ games, onDone }: { games: SteamOwnedGame[]; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const [unplayedOnly, setUnplayedOnly] = useState(false)
  const [picked, setPicked] = useState<Set<number>>(() => new Set())

  const available = useMemo(() => games.filter((game) => !game.inBacklog), [games])
  const shown = useMemo(() => {
    const searchTerm = query.trim().toLowerCase()
    const list = available.filter(
      (game) =>
        (!searchTerm || game.name.toLowerCase().includes(searchTerm)) &&
        (!unplayedOnly || game.playtimeHours === 0),
    )
    if (sort === 'playtime') return list.toSorted((a, b) => b.playtimeHours - a.playtimeHours)
    if (sort === 'recent')
      return list.toSorted((a, b) => (b.lastPlayed ?? '').localeCompare(a.lastPlayed ?? ''))
    return list
  }, [available, query, sort, unplayedOnly])

  const toggle = (id: number, isPicked: boolean) =>
    setPicked((previouslyPicked) => {
      const next = new Set(previouslyPicked)
      if (isPicked) next.add(id)
      else next.delete(id)
      return next
    })
  const allShownPicked = shown.length > 0 && shown.every((game) => picked.has(game.steamAppId))

  const importGames = useMutation({
    mutationFn: () =>
      api.steam.import({
        games: available
          .filter((game) => picked.has(game.steamAppId))
          .map((game) => ({ steamAppId: game.steamAppId, name: game.name })),
      }),
    onSuccess: ({ added, skipped }) => {
      toast.success(`Added ${added} game${added === 1 ? '' : 's'} to your backlog`, {
        description: skipped ? `${skipped} were already there` : undefined,
      })
      onDone()
      return queryClient.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import from Steam</DialogTitle>
        <DialogDescription>
          {games.length} games on your account
          {games.length !== available.length &&
            `, ${games.length - available.length} already in your backlog (hidden)`}
          . Pick the ones you still want to play.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <Select value={sort} onValueChange={(selectedSort) => setSort(selectedSort as Sort)}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="playtime">Most played</SelectItem>
            <SelectItem value="recent">Recently played</SelectItem>
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={unplayedOnly}
            onCheckedChange={(isChecked) => setUnplayedOnly(isChecked === true)}
          />
          Never played
        </label>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <label className="flex items-center gap-2">
          <Checkbox
            checked={allShownPicked}
            disabled={shown.length === 0}
            onCheckedChange={(isChecked) =>
              setPicked((previouslyPicked) => {
                const next = new Set(previouslyPicked)
                for (const game of shown) {
                  if (isChecked === true) next.add(game.steamAppId)
                  else next.delete(game.steamAppId)
                }
                return next
              })
            }
          />
          Select all {shown.length} shown
        </label>
        {picked.size > 0 && (
          <button
            type="button"
            className="underline-offset-2 hover:underline"
            onClick={() => setPicked(new Set())}
          >
            Clear ({picked.size})
          </button>
        )}
      </div>

      <ul className="-mx-1 grid max-h-[50vh] content-start gap-0.5 overflow-y-auto px-1">
        {shown.length === 0 && (
          <li className="py-8 text-center text-sm text-muted-foreground">
            {available.length
              ? 'No games match.'
              : 'Every game you own is already in your backlog.'}
          </li>
        )}
        {shown.map((game) => (
          <li key={game.steamAppId}>
            <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/60">
              <Checkbox
                checked={picked.has(game.steamAppId)}
                onCheckedChange={(isChecked) => toggle(game.steamAppId, isChecked === true)}
              />
              <GameCover url={game.coverUrl} title={game.name} className="h-8 w-17" />
              <span className="min-w-0 flex-1 truncate text-sm">{game.name}</span>
              <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {game.playtimeHours > 0
                  ? `${formatHours(game.playtimeHours)} played`
                  : 'never played'}
                {game.lastPlayed && (
                  <span className="block">last {formatDay(game.lastPlayed, 'MMM d, yyyy')}</span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>

      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          disabled={picked.size === 0 || importGames.isPending}
          onClick={() => importGames.mutate()}
        >
          {importGames.isPending
            ? 'Importing…'
            : picked.size
              ? `Add ${picked.size} game${picked.size === 1 ? '' : 's'}`
              : 'Add games'}
        </Button>
      </DialogFooter>
    </>
  )
}
