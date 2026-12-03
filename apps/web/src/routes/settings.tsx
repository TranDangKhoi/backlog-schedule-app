import { BackupFile } from '@backlog/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DownloadIcon, UploadIcon } from 'lucide-react'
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
            <CardDescription>Saved in this browser.</CardDescription>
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
                onChange={(e) => {
                  const n = e.target.valueAsNumber
                  if (n > 0 && n <= 24) settings.setDailyBudget(n)
                }}
              />
            </Field>
            <Field label="Week starts on">
              <Select
                value={String(settings.weekStartsOn)}
                onValueChange={(v) => settings.setWeekStartsOn(Number(v) as 0 | 1)}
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
              <Select value={settings.theme} onValueChange={(v) => settings.setTheme(v as Theme)}>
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

        <BackupCard />
      </div>
    </>
  )
}

function BackupCard() {
  const qc = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<BackupFile | null>(null)

  const restore = useMutation({
    mutationFn: api.backup.import,
    onSuccess: (r) => {
      toast.success(`Restored ${r.games} games and ${r.schedules} schedules`)
      setPending(null)
      return qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
  })

  async function onFile(file: File) {
    try {
      const parsed = BackupFile.safeParse(JSON.parse(await file.text()))
      if (!parsed.success) throw new Error('This file is not a valid backup')
      setPending(parsed.data)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the file')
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
      <CardContent className="flex flex-wrap gap-2">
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
          onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
        />
        {pending && (
          <ConfirmDialog
            title="Replace all data?"
            description={`This will replace everything with ${pending.games.length} games and ${pending.schedules.length} schedules from the backup (exported ${new Date(pending.exportedAt).toLocaleString()}).`}
            confirmLabel="Replace"
            onConfirm={() => restore.mutate(pending)}
          >
            <Button variant="destructive">Restore backup…</Button>
          </ConfirmDialog>
        )}
      </CardContent>
    </Card>
  )
}
