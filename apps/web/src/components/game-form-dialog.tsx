import { blockNonNumericKeys, errorText, Field, numberOrNull } from '@/components/field'
import { GameCover } from '@/components/game-badges'
import { PriceTag } from '@/components/price-tag'
import { GameTitleInput } from '@/components/game-title-input'
import { GenreInput, PlatformInput } from '@/components/tag-input'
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
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { PRIORITY_META, STATUS_META } from '@/lib/game-meta'
import { gameQueries, useCreateGame, useUpdateGame } from '@/lib/queries'
import { cn } from '@/lib/utils'
import {
  GAME_STATUSES,
  duplicateMessage,
  findDuplicate,
  GameInput,
  IsoDate,
  joinTags,
  PRIORITIES,
  splitTags,
  DISPLAY_CURRENCY,
  STORE_CURRENCY,
  type SteamPrice,
  type Game,
  type GameStatus,
  type GameSuggestion,
  type Priority,
  titleKey,
  type TimeToBeatLookup,
} from '@backlog/shared'
import { useForm, useStore } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { ExternalLinkIcon, Loader2Icon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { toast } from 'sonner'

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
      <DialogContent className="sm:max-w-3xl">
        {/* Mounted only while open, so the form resets every time it opens. */}
        <GameForm {...rest} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

const shape = GameInput.shape

type TimeToBeatState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'done'; lookup: TimeToBeatLookup }

/** Offered in the price's currency picker: your Steam store's, the one you think in, and USD. */
const PRICE_CURRENCIES = [STORE_CURRENCY, DISPLAY_CURRENCY, 'USD']

const hltbUrl = (title: string) => `https://howlongtobeat.com/?q=${encodeURIComponent(title)}`

/** Lets a parent (the tabbed dialog) save this form without closing the dialog. */
export type GameFormController = { save: () => Promise<Game | null> }

export function GameForm({
  game,
  onCreated,
  onDone,
  controllerRef,
  onTitleChange,
  footerEnd,
}: Omit<Props, 'open' | 'onOpenChange'> & {
  onDone: () => void
  controllerRef?: RefObject<GameFormController | null>
  onTitleChange?: (title: string) => void
  /** Extra button(s) at the end of the footer, e.g. "Next: Schedule". */
  footerEnd?: ReactNode
}) {
  const create = useCreateGame()
  const { data: allGames = [] } = useQuery(gameQueries.list())

  /**
   * Title rules plus "no duplicates" (same title or same Steam game as another game). When
   * editing, only what changed is checked, so a game that already had a twin before this rule
   * existed can still be saved.
   */
  function titleError(title: string, steamAppId: number | null) {
    const parsed = shape.title.safeParse(title)
    if (!parsed.success) return errorText(parsed.error.issues)
    const duplicate = findDuplicate(
      allGames,
      {
        title: !game || titleKey(title) !== titleKey(game.title) ? title : undefined,
        steamAppId: !game || steamAppId !== game.steamAppId ? steamAppId : undefined,
      },
      game?.id,
    )
    return duplicate ? duplicateMessage(duplicate) : undefined
  }
  const update = useUpdateGame()
  const keepOpen = useRef(false)
  const saved = useRef<Game | null>(null)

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
      releaseDate: game?.releaseDate ?? (null as string | null),
      price: game?.price ?? (null as number | null),
      priceCurrency: game?.priceCurrency ?? STORE_CURRENCY,
      salePercent: game?.salePercent ?? 0,
      owned: game?.owned ?? false,
      notes: game?.notes ?? '',
    },
    onSubmit: async ({ value }) => {
      if (game) {
        saved.current = await update.mutateAsync({ id: game.id, data: value })
      } else {
        saved.current = await create.mutateAsync(value)
        onCreated?.(saved.current)
      }
      if (!keepOpen.current) onDone()
    },
  })

  // Validate + save, but leave the dialog open. Resolves to null if a field is invalid.
  useEffect(() => {
    if (!controllerRef) return
    controllerRef.current = {
      save: async () => {
        keepOpen.current = true
        saved.current = null
        try {
          await form.handleSubmit()
        } catch {
          // the mutation already showed an error toast
        } finally {
          keepOpen.current = false
        }
        return saved.current
      },
    }
  }, [controllerRef, form])

  const liveTitle = useStore(form.store, (formState) => formState.values.title)
  useEffect(() => onTitleChange?.(liveTitle.trim()), [liveTitle, onTitleChange])

  const [timeToBeatState, setTimeToBeatState] = useState<TimeToBeatState>({ status: 'idle' })
  const [loadingRelease, setLoadingRelease] = useState(false)

  /** For games linked to Steam before release dates existed: fetch just the date. */
  async function fetchReleaseDate() {
    const appId = form.getFieldValue('steamAppId')
    if (!appId) return
    setLoadingRelease(true)
    try {
      const details = await api.lookup.steam(appId)
      if (details.releaseDateIso) form.setFieldValue('releaseDate', details.releaseDateIso)
      else
        toast.info(
          details.releaseDate
            ? `Steam says "${details.releaseDate}", which isn't an exact day. Enter one by hand if you know it.`
            : 'Steam has no release date for this game.',
        )
    } catch {
      toast.error("Couldn't reach Steam right now")
    } finally {
      setLoadingRelease(false)
    }
  }

  /** Use Steam's price as Steam sells it right now (replaces what's in the fields). */
  function applySteamPrice(price: SteamPrice) {
    form.setFieldValue('price', price.initial)
    form.setFieldValue('priceCurrency', price.currency)
    form.setFieldValue('salePercent', price.discountPercent)
  }

  const [loadingPrice, setLoadingPrice] = useState(false)
  async function fetchSteamPrice() {
    const appId = form.getFieldValue('steamAppId')
    if (!appId) return
    setLoadingPrice(true)
    try {
      const details = await api.lookup.steam(appId)
      if (details.price) applySteamPrice(details.price)
      else if (details.isFree) {
        form.setFieldValue('price', 0)
        form.setFieldValue('salePercent', 0)
      } else
        toast.info('Steam has no price for this game yet', {
          description: details.comingSoon
            ? "There's no pre-purchase yet. The app checks again every 12 hours and fills it in when Steam publishes one."
            : 'It may not be sold in your Steam store region.',
        })
    } catch {
      toast.error("Couldn't reach Steam right now")
    } finally {
      setLoadingPrice(false)
    }
  }

  /**
   * Hours to beat from IGDB. `auto` = triggered by picking a Steam game: fills the field
   * with the "normal" time if it's empty, and stays quiet if IGDB isn't set up.
   */
  async function fetchTimeToBeat(auto: boolean) {
    const steamAppId = form.getFieldValue('steamAppId') ?? undefined
    const title = form.getFieldValue('title').trim() || undefined
    if (!steamAppId && !title) return
    setTimeToBeatState({ status: 'loading' })
    try {
      const lookup = await api.lookup.timeToBeat({ steamAppId, title })
      if (auto && !lookup.configured) return setTimeToBeatState({ status: 'idle' })
      setTimeToBeatState({ status: 'done', lookup })
      const hours = lookup.result?.normal ?? lookup.result?.rushed
      if (auto && hours && form.getFieldValue('estimatedHours') == null)
        form.setFieldValue('estimatedHours', hours)
    } catch {
      setTimeToBeatState(auto ? { status: 'idle' } : { status: 'error' })
    }
  }

  /** A picked suggestion: Steam games (also IGDB ones IGDB links to Steam) or IGDB-only ones. */
  function applySuggestion(suggestion: GameSuggestion) {
    if (suggestion.steamAppId)
      void applySteamGame(suggestion.steamAppId, suggestion.name, suggestion.thumbnail)
    else if (suggestion.igdbId)
      void applyIgdbGame(suggestion.igdbId, suggestion.name, suggestion.thumbnail)
  }

  /** Fill in details from a game IGDB knows but Steam doesn't sell. Every field stays editable. */
  async function applyIgdbGame(igdbId: number, name: string, thumbnail: string) {
    form.setFieldValue('title', name)
    form.setFieldValue('steamAppId', null)
    form.setFieldValue('coverUrl', thumbnail) // small image right away, replaced below
    void fetchTimeToBeat(true)
    try {
      const details = await api.lookup.igdb(igdbId)
      if (form.getFieldValue('coverUrl') === thumbnail)
        form.setFieldValue('coverUrl', details.coverUrl)
      if (!form.getFieldValue('genre')) form.setFieldValue('genre', details.genre)
      if (details.releaseDateIso) form.setFieldValue('releaseDate', details.releaseDateIso)
      if (details.comingSoon)
        toast.info(`${details.name} isn't out yet`, {
          description: details.releaseDateIso
            ? "It can't be scheduled before its release date."
            : "IGDB gives no exact day, so set the release date by hand when it's announced.",
        })
    } catch {
      toast.error("Couldn't load full details from IGDB. You can fill them in by hand.")
    }
  }

  /** Fill in details from a picked Steam game. Every field stays editable afterwards. */
  async function applySteamGame(steamAppId: number, name: string, thumbnail: string) {
    form.setFieldValue('title', name)
    form.setFieldValue('steamAppId', steamAppId)
    form.setFieldValue('coverUrl', thumbnail) // small image right away, replaced below
    const platforms = splitTags(form.getFieldValue('platform'))
    if (!platforms.some((platform) => platform.toLowerCase() === 'steam'))
      form.setFieldValue('platform', joinTags([...platforms, 'Steam']))
    void fetchTimeToBeat(true) // in parallel with the Steam details below
    try {
      const details = await api.lookup.steam(steamAppId)
      // Don't clobber a cover URL the user already changed while we were fetching.
      if (form.getFieldValue('coverUrl') === thumbnail)
        form.setFieldValue('coverUrl', details.coverUrl)
      if (!form.getFieldValue('genre')) form.setFieldValue('genre', details.genre)
      if (details.releaseDateIso) form.setFieldValue('releaseDate', details.releaseDateIso)
      // In your Steam library = bought. (Never unticks: you may own it on another store.)
      if (details.owned) form.setFieldValue('owned', true)
      // Only into an empty price: a price you typed stays.
      if (form.getFieldValue('price') == null) {
        if (details.price) applySteamPrice(details.price)
        else if (details.isFree) form.setFieldValue('price', 0)
      }
      if (details.comingSoon)
        toast.info(
          `${details.name} isn't out yet${details.releaseDate ? ` (${details.releaseDate})` : ''}`,
          {
            description: details.releaseDateIso
              ? "It can't be scheduled before its release date."
              : "Steam gives no exact day, so set the release date by hand when it's announced.",
          },
        )
    } catch {
      toast.error("Couldn't load full details from Steam. You can fill them in by hand.")
    }
  }

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{game ? 'Edit game' : 'Add a game'}</DialogTitle>
        <DialogDescription>
          {game ? 'Update the details of this game.' : 'Put a new game on your backlog.'}
        </DialogDescription>
      </DialogHeader>

      <form.Field
        name="title"
        validators={{
          // Re-checked when a Steam game is picked or unlinked, not only when typing.
          onChangeListenTo: ['steamAppId'],
          onChange: ({ value, fieldApi }) =>
            titleError(value, fieldApi.form.getFieldValue('steamAppId')),
          onSubmit: ({ value, fieldApi }) =>
            titleError(value, fieldApi.form.getFieldValue('steamAppId')),
        }}
      >
        {(field) => (
          <Field label="Title" htmlFor={field.name} errors={field.state.meta.errors}>
            <GameTitleInput
              id={field.name}
              autoFocus
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={field.handleChange}
              onPick={applySuggestion}
              isInBacklog={(suggestion) =>
                !!findDuplicate(
                  allGames,
                  { steamAppId: suggestion.steamAppId, title: suggestion.name },
                  game?.id,
                )
              }
            />
          </Field>
        )}
      </form.Field>

      <form.Subscribe selector={(formState) => formState.values.steamAppId}>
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
                Store page <ExternalLinkIcon className="size-3" />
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

      {/* Two columns on wider screens: cover on the left, details on the right. */}
      <div className="grid gap-x-5 gap-y-2 md:grid-cols-[15rem_1fr]">
        <form.Field name="coverUrl" validators={{ onChange: shape.coverUrl.unwrap() }}>
          {(field) => (
            <div className="grid content-start gap-2">
              <GameCover
                url={field.state.value}
                title="Cover preview"
                className="aspect-460/215 h-auto w-full rounded-lg max-md:hidden"
              />
              <Field
                label="Cover image URL"
                htmlFor={field.name}
                errors={field.state.meta.errors}
                hint="Filled in from Steam. Paste any image URL to override."
              >
                <div className="flex items-center gap-2">
                  <GameCover
                    url={field.state.value}
                    title="Cover preview"
                    className="h-9 w-20 md:hidden"
                  />
                  <Input
                    id={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    placeholder="https://…"
                  />
                </div>
              </Field>
            </div>
          )}
        </form.Field>

        <div className="grid content-start gap-2">
          <div className="grid grid-cols-3 gap-x-3">
            <form.Field name="status">
              {(field) => (
                <Field label="Status">
                  <Select
                    value={field.state.value}
                    onValueChange={(selectedStatus) =>
                      field.handleChange(selectedStatus as GameStatus)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GAME_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {STATUS_META[status].label}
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
                    onValueChange={(selectedPriority) =>
                      field.handleChange(selectedPriority as Priority)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((priority) => (
                        <SelectItem key={priority} value={priority}>
                          {PRIORITY_META[priority].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </form.Field>
            <form.Field
              name="estimatedHours"
              validators={{ onChange: shape.estimatedHours.unwrap() }}
            >
              {(field) => (
                <Field
                  label="Hours to beat"
                  htmlFor={field.name}
                  errors={field.state.meta.errors}
                  hint={
                    timeToBeatState.status === 'loading' ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2Icon className="size-3 animate-spin" /> Checking IGDB…
                      </span>
                    ) : (
                      <form.Subscribe selector={(formState) => formState.values.title.trim()}>
                        {(title) =>
                          title ? (
                            <button
                              type="button"
                              className="underline-offset-2 hover:text-foreground hover:underline"
                              onClick={() => void fetchTimeToBeat(false)}
                            >
                              Get from IGDB
                            </button>
                          ) : (
                            'Type a title first'
                          )
                        }
                      </form.Subscribe>
                    )
                  }
                >
                  <Input
                    id={field.name}
                    type="number"
                    onKeyDown={blockNonNumericKeys}
                    min={0}
                    step={0.5}
                    value={field.state.value ?? ''}
                    onChange={(event) => field.handleChange(numberOrNull(event.target.value))}
                    placeholder="e.g. 60"
                  />
                </Field>
              )}
            </form.Field>
          </div>

          <form.Subscribe
            selector={(formState) =>
              [formState.values.title.trim(), formState.values.estimatedHours] as const
            }
          >
            {([title, current]) => (
              <TimeToBeatResult
                state={timeToBeatState}
                title={title}
                current={current}
                onPick={(hours) => form.setFieldValue('estimatedHours', hours)}
              />
            )}
          </form.Subscribe>

          <form.Field name="platform">
            {(field) => (
              <Field label="Platforms" htmlFor={field.name}>
                <PlatformInput
                  id={field.name}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              </Field>
            )}
          </form.Field>

          <form.Field name="genre">
            {(field) => (
              <Field
                label="Genres"
                htmlFor={field.name}
                hint="Type and press Enter to add your own."
              >
                <GenreInput
                  id={field.name}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              </Field>
            )}
          </form.Field>

          <form.Field
            name="releaseDate"
            validators={{
              onChange: ({ value }) =>
                value && !IsoDate.safeParse(value).success ? 'Use a full date' : undefined,
            }}
          >
            {(field) => (
              <Field
                label="Release date"
                htmlFor={field.name}
                errors={field.state.meta.errors}
                hint={
                  <form.Subscribe selector={(formState) => formState.values.steamAppId}>
                    {(appId) => (
                      <>
                        If it's in the future, the game can't be scheduled before then.
                        {appId && (
                          <>
                            {' '}
                            <button
                              type="button"
                              disabled={loadingRelease}
                              className="underline-offset-2 hover:text-foreground hover:underline"
                              onClick={() => void fetchReleaseDate()}
                            >
                              {loadingRelease ? 'Checking Steam…' : 'Get from Steam'}
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </form.Subscribe>
                }
              >
                <Input
                  id={field.name}
                  type="date"
                  className="w-48"
                  value={field.state.value ?? ''}
                  onChange={(event) => field.handleChange(event.target.value || null)}
                />
              </Field>
            )}
          </form.Field>

          {/* Price: what it costs (in your Steam store's currency), the sale, and what you pay. */}
          <div className="grid grid-cols-[1fr_6.5rem_6rem] gap-x-3">
            <form.Field name="price" validators={{ onChange: shape.price.unwrap() }}>
              {(field) => (
                <Field label="Price" htmlFor={field.name} errors={field.state.meta.errors}>
                  <Input
                    id={field.name}
                    type="number"
                    onKeyDown={blockNonNumericKeys}
                    min={0}
                    step="any"
                    value={field.state.value ?? ''}
                    onChange={(event) => field.handleChange(numberOrNull(event.target.value))}
                    placeholder="Full price, e.g. 1799"
                  />
                </Field>
              )}
            </form.Field>
            <form.Field name="priceCurrency">
              {(field) => (
                <Field label="Currency">
                  <Select value={field.state.value} onValueChange={field.handleChange}>
                    <SelectTrigger className="w-full" aria-label="Currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {/* The game's own currency stays listed even if it's not a usual one. */}
                      {[...new Set([...PRICE_CURRENCIES, field.state.value])].map((currency) => (
                        <SelectItem key={currency} value={currency}>
                          {currency}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </form.Field>
            <form.Field name="salePercent" validators={{ onChange: shape.salePercent.unwrap() }}>
              {(field) => (
                <Field label="Sale %" htmlFor={field.name} errors={field.state.meta.errors}>
                  <Input
                    id={field.name}
                    type="number"
                    onKeyDown={blockNonNumericKeys}
                    min={0}
                    max={100}
                    step={1}
                    value={field.state.value || ''}
                    onChange={(event) => field.handleChange(numberOrNull(event.target.value) ?? 0)}
                    placeholder="0"
                  />
                </Field>
              )}
            </form.Field>
          </div>
          <form.Subscribe
            selector={(formState) =>
              [
                formState.values.price,
                formState.values.priceCurrency,
                formState.values.salePercent,
                formState.values.steamAppId,
              ] as const
            }
          >
            {([price, priceCurrency, salePercent, appId]) => (
              <div className="-mt-1 mb-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                {price != null && salePercent >= 0 && salePercent <= 100 ? (
                  <span>
                    You pay{' '}
                    <PriceTag
                      game={{ price, priceCurrency, salePercent }}
                      className="text-sm text-foreground"
                    />
                  </span>
                ) : (
                  <span>No price yet. Type one, or leave it empty.</span>
                )}
                {appId && (
                  <button
                    type="button"
                    disabled={loadingPrice}
                    className="underline-offset-2 hover:text-foreground hover:underline"
                    onClick={() => void fetchSteamPrice()}
                  >
                    {loadingPrice ? 'Checking Steam…' : 'Get Steam price'}
                  </button>
                )}
              </div>
            )}
          </form.Subscribe>
          <form.Field name="owned">
            {(field) => (
              <label className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                <Checkbox
                  checked={field.state.value}
                  onCheckedChange={(isChecked) => field.handleChange(isChecked === true)}
                />
                I've bought this game
                <span className="text-xs text-muted-foreground">
                  Not bought = counted in "Still to buy". Games in your Steam library get ticked
                  automatically.
                </span>
              </label>
            )}
          </form.Field>
        </div>
      </div>

      <form.Field name="notes">
        {(field) => (
          <Field label="Notes" htmlFor={field.name}>
            <Textarea
              id={field.name}
              rows={2}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              placeholder="Why you want to play it, which DLC, who recommended it…"
            />
          </Field>
        )}
      </form.Field>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <form.Subscribe
          selector={(formState) => [formState.canSubmit, formState.isSubmitting] as const}
        >
          {([canSubmit, isSubmitting]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Saving…' : game ? 'Save changes' : 'Add game'}
            </Button>
          )}
        </form.Subscribe>
        {footerEnd}
      </DialogFooter>
    </form>
  )
}

/** IGDB's numbers under the hours field: click one to use it. Falls back to a HowLongToBeat link. */
function TimeToBeatResult({
  state,
  title,
  current,
  onPick,
}: {
  state: TimeToBeatState
  title: string
  current: number | null
  onPick: (hours: number) => void
}) {
  if (state.status === 'idle' || state.status === 'loading') return null

  const hltb = (
    <a
      href={hltbUrl(title)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-foreground"
    >
      look it up on HowLongToBeat <ExternalLinkIcon className="size-3" />
    </a>
  )
  const hintBoxClasses =
    'mb-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground'

  if (state.status === 'error')
    return <p className={hintBoxClasses}>Couldn't reach IGDB right now. Try again, or {hltb}.</p>
  if (!state.lookup.configured)
    return (
      <p className={hintBoxClasses}>
        IGDB isn't set up yet (see <code>apps/server/.env.example</code>). For now, {hltb}.
      </p>
    )
  const timeToBeatResult = state.lookup.result
  if (!timeToBeatResult)
    return <p className={hintBoxClasses}>No time-to-beat data on IGDB for this game. Try {hltb}.</p>

  const options = [
    ['Rushed', timeToBeatResult.rushed],
    ['Normal', timeToBeatResult.normal],
    ['100%', timeToBeatResult.completionist],
  ] as const
  return (
    <div className={cn(hintBoxClasses, 'flex flex-wrap items-center gap-x-2 gap-y-1')}>
      <span>
        <a
          href={timeToBeatResult.igdbUrl}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-foreground underline-offset-2 hover:underline"
        >
          {timeToBeatResult.igdbName}
        </a>{' '}
        on IGDB
        {timeToBeatResult.submissions
          ? ` (${timeToBeatResult.submissions} player${timeToBeatResult.submissions === 1 ? '' : 's'})`
          : ''}
      </span>
      <span className="ml-auto flex gap-1">
        {options.map(([label, hours]) =>
          hours ? (
            <button
              key={label}
              type="button"
              title="Use this"
              className={cn(
                'rounded border bg-background px-1.5 py-0.5 hover:border-primary hover:text-foreground',
                current === hours && 'border-primary text-foreground',
              )}
              onClick={() => onPick(hours)}
            >
              {label} <span className="font-medium tabular-nums">{hours}h</span>
            </button>
          ) : null,
        )}
      </span>
    </div>
  )
}
