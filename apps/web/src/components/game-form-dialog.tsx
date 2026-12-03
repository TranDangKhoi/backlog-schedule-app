import {
  GAME_STATUSES,
  GameInput,
  PRIORITIES,
  type Game,
  type GameStatus,
  type GameSuggestion,
  type Priority,
} from '@backlog/shared'
import { useForm } from '@tanstack/react-form'
import { ExternalLinkIcon } from 'lucide-react'
import { toast } from 'sonner'
import { blockNonNumericKeys, Field, numberOrNull } from '@/components/field'
import { GameCover } from '@/components/game-badges'
import { GameTitleInput } from '@/components/game-title-input'
import { GenreInput } from '@/components/genre-input'
import { Button } from '@/components/ui/button'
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
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { PRIORITY_META, STATUS_META } from '@/lib/game-meta'
import { useCreateGame, useUpdateGame } from '@/lib/queries'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Pass a game to edit it; omit to create a new one. */
  game?: Game
  onCreated?: (game: Game) => void
}

export function GameFormDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted only while open, so the form resets every time it opens. */}
        <GameForm {...rest} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

const shape = GameInput.shape

function GameForm({
  game,
  onCreated,
  onDone,
}: Omit<Props, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const create = useCreateGame()
  const update = useUpdateGame()

  const form = useForm({
    defaultValues: {
      title: game?.title ?? '',
      platform: game?.platform ?? '',
      genre: game?.genre ?? '',
      status: game?.status ?? ('backlog' as GameStatus),
      priority: game?.priority ?? ('medium' as Priority),
      estimatedHours: game?.estimatedHours ?? (null as number | null),
      coverUrl: game?.coverUrl ?? '',
      steamAppId: game?.steamAppId ?? (null as number | null),
      notes: game?.notes ?? '',
    },
    onSubmit: async ({ value }) => {
      if (game) {
        await update.mutateAsync({ id: game.id, data: value })
      } else {
        const created = await create.mutateAsync(value)
        onCreated?.(created)
      }
      onDone()
    },
  })

  /** Fill in details from a picked Steam game. Every field stays editable afterwards. */
  async function applySteamGame(s: GameSuggestion) {
    form.setFieldValue('title', s.name)
    form.setFieldValue('steamAppId', s.steamAppId)
    form.setFieldValue('coverUrl', s.thumbnail) // small image right away, replaced below
    if (!form.getFieldValue('platform')) form.setFieldValue('platform', 'PC')
    try {
      const details = await api.lookup.steam(s.steamAppId)
      // Don't clobber a cover URL the user already changed while we were fetching.
      if (form.getFieldValue('coverUrl') === s.thumbnail)
        form.setFieldValue('coverUrl', details.coverUrl)
      if (!form.getFieldValue('genre')) form.setFieldValue('genre', details.genre)
      if (details.comingSoon)
        toast.info(
          `${details.name} isn't out yet${details.releaseDate ? ` (${details.releaseDate})` : ''}`,
        )
    } catch {
      toast.error("Couldn't load full details from Steam. You can fill them in by hand.")
    }
  }

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{game ? 'Edit game' : 'Add a game'}</DialogTitle>
        <DialogDescription>
          {game ? 'Update the details of this game.' : 'Put a new game on your backlog.'}
        </DialogDescription>
      </DialogHeader>

      <form.Field name="title" validators={{ onChange: shape.title, onSubmit: shape.title }}>
        {(field) => (
          <Field label="Title" htmlFor={field.name} errors={field.state.meta.errors}>
            <GameTitleInput
              id={field.name}
              autoFocus
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={field.handleChange}
              onPick={(s) => void applySteamGame(s)}
            />
          </Field>
        )}
      </form.Field>

      <form.Subscribe selector={(s) => s.values.steamAppId}>
        {(appId) =>
          appId ? (
            <p className="-mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              Linked to Steam
              <a
                href={`https://store.steampowered.com/app/${appId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
              >
                store page <ExternalLinkIcon className="size-3" />
              </a>
              <button
                type="button"
                className="underline-offset-2 hover:underline"
                onClick={() => form.setFieldValue('steamAppId', null)}
              >
                Unlink
              </button>
            </p>
          ) : null
        }
      </form.Subscribe>

      {/* Platform | Status | Priority on one row. */}
      <div className="grid grid-cols-3 gap-x-3 gap-y-2">
        <form.Field name="platform">
          {(field) => (
            <Field label="Platform" htmlFor={field.name}>
              <Input
                id={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="PC, PS5, Switch…"
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="status">
          {(field) => (
            <Field label="Status">
              <Select
                value={field.state.value}
                onValueChange={(v) => field.handleChange(v as GameStatus)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GAME_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {STATUS_META[s].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </form.Field>
        <form.Field name="priority">
          {(field) => (
            <Field label="Priority">
              <Select
                value={field.state.value}
                onValueChange={(v) => field.handleChange(v as Priority)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </form.Field>
      </div>

      <form.Field name="genre">
        {(field) => (
          <Field
            label="Genres"
            htmlFor={field.name}
            hint="Pick as many as fit. Type and press Enter to add your own."
          >
            <GenreInput id={field.name} value={field.state.value} onChange={field.handleChange} />
          </Field>
        )}
      </form.Field>

      <form.Field name="estimatedHours" validators={{ onChange: shape.estimatedHours.unwrap() }}>
        {(field) => (
          <Field
            label="Estimated hours to beat"
            htmlFor={field.name}
            errors={field.state.meta.errors}
            hint="Check HowLongToBeat. Used to track progress and predict when you'll finish."
          >
            <Input
              id={field.name}
              type="number"
              onKeyDown={blockNonNumericKeys}
              min={0}
              step={0.5}
              value={field.state.value ?? ''}
              onChange={(e) => field.handleChange(numberOrNull(e.target.value))}
              placeholder="e.g. 60"
            />
          </Field>
        )}
      </form.Field>

      <form.Field name="coverUrl" validators={{ onChange: shape.coverUrl.unwrap() }}>
        {(field) => (
          <Field
            label="Cover image URL"
            htmlFor={field.name}
            errors={field.state.meta.errors}
            hint="Filled in from Steam when you pick a suggestion. Paste any image URL to override."
          >
            <div className="flex items-center gap-2">
              <GameCover url={field.state.value} title="Cover preview" className="h-9 w-20" />
              <Input
                id={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="https://…"
              />
            </div>
          </Field>
        )}
      </form.Field>

      <form.Field name="notes">
        {(field) => (
          <Field label="Notes" htmlFor={field.name}>
            <Textarea
              id={field.name}
              rows={3}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              placeholder="Why you want to play it, which DLC, who recommended it…"
            />
          </Field>
        )}
      </form.Field>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting] as const}>
          {([canSubmit, isSubmitting]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Saving…' : game ? 'Save changes' : 'Add game'}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}
