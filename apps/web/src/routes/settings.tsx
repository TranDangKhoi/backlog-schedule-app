import { BackupFile } from '@backlog/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DownloadIcon, ShoppingCartIcon, UploadIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/app-layout'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { blockNonNumericKeys, Field } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api } from '@/lib/api'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { useSettings, type Theme } from '@/store/settings'

export function SettingsPage() {
  const settings = useSettings()
  useDocumentTitle('Settings')

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid max-w-2xl gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Planning</CardTitle>
            <CardDescription>
              Saved in the app's database, so every browser and the desktop app share them.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Daily gaming budget (hours)"
              htmlFor="budget"
              hint="Days planned above this are flagged on the calendar."
            >
              <Input
                id="budget"
                type="number"
                onKeyDown={blockNonNumericKeys}
                min={0.5}
                max={24}
                step={0.5}
                value={settings.dailyBudget}
                onChange={(event) => {
                  const enteredHours = event.target.valueAsNumber
                  if (enteredHours > 0 && enteredHours <= 24) settings.setDailyBudget(enteredHours)
                }}
              />
            </Field>
            <Field label="Week starts on">
              <Select
                value={String(settings.weekStartsOn)}
                onValueChange={(selectedWeekStart) =>
                  settings.setWeekStartsOn(Number(selectedWeekStart) as 0 | 1)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Monday</SelectItem>
                  <SelectItem value="0">Sunday</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Theme">
              <Select
                value={settings.theme}
                onValueChange={(selectedTheme) => settings.setTheme(selectedTheme as Theme)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">System</SelectItem>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </CardContent>
        </Card>

        <SteamCard />
        <BackupCard />
      </div>
    </>
  )
}

function SteamCard() {
  const steamId = useSettings((settings) => settings.steamId)
  const queryClient = useQueryClient()
  const syncOwned = useMutation({
    mutationFn: api.steam.syncOwned,
    onSuccess: (syncResult) => {
      if (syncResult.status === 'not-configured')
        toast.error('No Steam Web API key', {
          description: 'Add STEAM_API_KEY to apps/server/.env and restart the app.',
        })
      else if (syncResult.status === 'no-profile') toast.error('Enter your Steam profile first')
      else if (syncResult.marked)
        toast.success(
          `Marked ${syncResult.marked} game${syncResult.marked === 1 ? '' : 's'} as bought`,
        )
      else toast.info('Nothing new: every game from your Steam library is already marked as bought')
      return queryClient.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Steam</CardTitle>
        <CardDescription>
          Used by <span className="font-medium">Backlog → Import from Steam</span>. The import also
          needs a Steam Web API key in <code className="text-xs">apps/server/.env</code>.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Field
          label="Steam profile"
          htmlFor="steam-id"
          hint='Profile link, custom URL name or SteamID64. "Game details" must be Public in your Steam privacy settings.'
        >
          {/* Keyed by the saved value: restarts from it when it changes (e.g. after loading). */}
          <SteamIdInput key={steamId} saved={steamId} />
        </Field>
        <div className="mt-4 grid justify-items-start gap-1.5 border-t pt-4">
          <Button
            variant="outline"
            disabled={!steamId || syncOwned.isPending}
            onClick={() => syncOwned.mutate()}
          >
            <ShoppingCartIcon />
            {syncOwned.isPending ? 'Checking your library…' : 'Mark games I own on Steam as bought'}
          </Button>
          <p className="text-xs text-muted-foreground">
            Also happens by itself when the app starts and every 12 hours, so a game you buy on
            Steam leaves "Still to buy". It only ever marks games as bought, never the other way.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

/** Saved when you leave the field, not on every keystroke. */
function SteamIdInput({ saved }: { saved: string }) {
  const setSteamId = useSettings((settings) => settings.setSteamId)
  const [draft, setDraft] = useState(saved)
  return (
    <Input
      id="steam-id"
      value={draft}
      placeholder="https://steamcommunity.com/id/yourname"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft.trim() !== saved && setSteamId(draft.trim())}
    />
  )
}

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** The automatic copies the server keeps in apps/server/data/backups/. */
function AutoBackups() {
  const { data } = useQuery({ queryKey: ['backup', 'auto'], queryFn: api.backup.auto })
  if (!data) return null
  return (
    <div className="grid gap-2 border-t pt-4 text-sm">
      <p className="font-medium">Automatic backups</p>
      <p className="text-muted-foreground">
        A copy of the database is saved once a day when the app starts (the last {data.keepDaily}{' '}
        are kept), and right before an import replaces your data. Folder:{' '}
        <code className="text-xs break-all">{data.folder}</code>
      </p>
      {data.backups.length === 0 ? (
        <p className="text-muted-foreground">None yet.</p>
      ) : (
        <ul className="grid gap-1">
          {data.backups.slice(0, 5).map((backup) => (
            <li key={backup.name} className="flex justify-between gap-2 text-xs">
              <span className="truncate">
                {new Date(backup.createdAt).toLocaleString()}
                {backup.name.includes('before-restore') && (
                  <span className="text-muted-foreground"> · before an import</span>
                )}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatSize(backup.sizeBytes)}
              </span>
            </li>
          ))}
          {data.backups.length > 5 && (
            <li className="text-xs text-muted-foreground">…and {data.backups.length - 5} older</li>
          )}
        </ul>
      )}
    </div>
  )
}

function BackupCard() {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<BackupFile | null>(null)

  const restore = useMutation({
    mutationFn: api.backup.import,
    onSuccess: (restoreResult) => {
      toast.success(
        `Restored ${restoreResult.games} games and ${restoreResult.schedules} schedules`,
      )
      setPending(null)
      return queryClient.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
  })

  async function onFile(file: File) {
    try {
      const parsed = BackupFile.safeParse(JSON.parse(await file.text()))
      if (!parsed.success) throw new Error('This file is not a valid backup')
      setPending(parsed.data)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read the file')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup</CardTitle>
        <CardDescription>
          Your data lives in <code className="text-xs">apps/server/data/backlog.db</code>. You can
          also export it as JSON.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={api.backup.exportUrl} download>
              <DownloadIcon /> Export JSON
            </a>
          </Button>
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <UploadIcon /> Import JSON
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => event.target.files?.[0] && void onFile(event.target.files[0])}
          />
          {pending && (
            <ConfirmDialog
              title="Replace all data?"
              description={`This will replace everything with ${pending.games.length} games and ${pending.schedules.length} schedules from the backup (exported ${new Date(pending.exportedAt).toLocaleString()}). A copy of your current data is saved first, in the automatic backups folder.`}
              confirmLabel="Replace"
              onConfirm={() => restore.mutate(pending)}
            >
              <Button variant="destructive">Restore backup…</Button>
            </ConfirmDialog>
          )}
        </div>
        <AutoBackups />
      </CardContent>
    </Card>
  )
}
