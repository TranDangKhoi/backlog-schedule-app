import {
  ALL_WEEKDAYS,
  MAX_PLAN_DATE,
  MIN_PLAN_DATE,
  PlanDate,
  countPlayDays,
  findFreeSlot,
  overlapping,
  type Schedule,
} from '@backlog/shared'
import { useForm } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangleIcon,
  CalendarX2Icon,
  CheckIcon,
  SparklesIcon,
  WandSparklesIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { blockNonNumericKeys, Field, errorText, numberOrNull } from '@/components/field'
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { gameQueries, scheduleQueries, useSaveSchedule } from '@/lib/queries'
import {
  WEEKDAY_LABELS,
  findOverbookedDays,
  formatDay,
  formatHours,
  scheduleTotals,
  shiftIso,
  suggestEndDate,
  todayIso,
} from '@/lib/schedule'
import { useSettings } from '@/store/settings'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Pass a schedule to edit it; omit to create a new one. */
  schedule?: Schedule
  /** Lock the form to one game (e.g. when opened from a game's page). */
  gameId?: number
  /** Pre-fill the start date (e.g. when clicking a day in the calendar). */
  startDate?: string
}

type FormOnlyProps = {
  onDone: () => void
  /**
   * For a game that isn't saved yet (the "Add game" dialog): called on submit to create the
   * game first. Returns its id, or null if the game's details aren't valid yet.
   */
  createGame?: () => Promise<number | null>
  /** Title of the not-yet-saved game, for the description. */
  newGameTitle?: string
  /** Extra button(s) at the start of the footer, e.g. "Back". */
  footerStart?: ReactNode
}

export function ScheduleFormDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <ScheduleForm {...rest} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// Monday-first order reads more naturally in a toggle row.
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

export function ScheduleForm({
  schedule,
  gameId,
  startDate,
  onDone,
  createGame,
  newGameTitle,
  footerStart,
}: Omit<Props, 'open' | 'onOpenChange'> & FormOnlyProps) {
  const save = useSaveSchedule()
  const budget = useSettings((settings) => settings.dailyBudget)
  const { data: games = [] } = useQuery(gameQueries.list())
  const { data: allSchedules = [] } = useQuery(scheduleQueries.list())
  const lockedGameId = schedule?.gameId ?? gameId

  const lastScheduleStart = useSettings((settings) => settings.lastScheduleStart)
  const setLastScheduleStart = useSettings((settings) => settings.setLastScheduleStart)

  // Default "From": the schedule being edited > the day clicked in the calendar
  // > the From date you used last time > today. Never before the game comes out.
  const releaseDate = games.find((game) => game.id === lockedGameId)?.releaseDate
  const preferred = schedule?.startDate ?? startDate ?? lastScheduleStart ?? todayIso()
  const start = !schedule && releaseDate && preferred < releaseDate ? releaseDate : preferred
  const form = useForm({
    defaultValues: {
      gameId: lockedGameId ?? 0,
      startDate: start,
      endDate: schedule?.endDate ?? shiftIso(start, 13),
      hoursPerDay: schedule?.hoursPerDay ?? (2 as number | null),
      weekdays: schedule?.weekdays ?? ALL_WEEKDAYS,
      note: schedule?.note ?? '',
    },
    onSubmit: async ({ value }) => {
      const targetGameId = createGame ? await createGame() : value.gameId
      if (!targetGameId) return // the new game's details need fixing first
      await save.mutateAsync({
        id: schedule?.id,
        data: { ...value, gameId: targetGameId, hoursPerDay: value.hoursPerDay ?? 0 },
      })
      setLastScheduleStart(value.startDate) // remembered only once the save succeeded
      onDone()
    },
  })

  const lockedGame = games.find((game) => game.id === lockedGameId)

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{schedule ? 'Edit schedule' : 'Schedule a game'}</DialogTitle>
        <DialogDescription>
          {lockedGame || newGameTitle
            ? `Plan when you'll play ${lockedGame?.title ?? newGameTitle}.`
            : 'Plan when and how much to play.'}
        </DialogDescription>
      </DialogHeader>

      {!lockedGameId && !createGame && (
        <form.Field
          name="gameId"
          validators={{ onSubmit: ({ value }) => (value ? undefined : 'Pick a game') }}
        >
          {(field) => (
            <Field label="Game" errors={field.state.meta.errors}>
              <Select
                value={field.state.value ? String(field.state.value) : ''}
                onValueChange={(selectedGameId) => field.handleChange(Number(selectedGameId))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Choose a game…" />
                </SelectTrigger>
                <SelectContent>
                  {games
                    .filter((game) => game.status !== 'completed' && game.status !== 'dropped')
                    .map((game) => (
                      <SelectItem key={game.id} value={String(game.id)}>
                        {game.title}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </form.Field>
      )}

      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        <form.Field
          name="startDate"
          validators={{
            onChangeListenTo: ['gameId'],
            onChange: ({ value, fieldApi }) => {
              const valid = PlanDate.safeParse(value)
              if (!valid.success) return errorText(valid.error.issues)
              const game = games.find(
                (candidateGame) => candidateGame.id === fieldApi.form.getFieldValue('gameId'),
              )
              if (game?.releaseDate && value < game.releaseDate)
                return `Comes out ${formatDay(game.releaseDate, 'MMM d, yyyy')}. Start on or after that.`
              return undefined
            },
          }}
        >
          {(field) => (
            <Field label="From" htmlFor={field.name} errors={field.state.meta.errors}>
              <Input
                id={field.name}
                type="date"
                min={MIN_PLAN_DATE}
                max={MAX_PLAN_DATE}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
              />
            </Field>
          )}
        </form.Field>
        <form.Field
          name="endDate"
          validators={{
            onChangeListenTo: ['startDate'],
            onChange: ({ value, fieldApi }) => {
              const valid = PlanDate.safeParse(value)
              if (!valid.success) return errorText(valid.error.issues)
              if (value < fieldApi.form.getFieldValue('startDate'))
                return 'Must be on or after the start date'
              return undefined
            },
          }}
        >
          {(field) => (
            <Field label="To" htmlFor={field.name} errors={field.state.meta.errors}>
              <Input
                id={field.name}
                type="date"
                min={MIN_PLAN_DATE}
                max={MAX_PLAN_DATE}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
              />
            </Field>
          )}
        </form.Field>
      </div>

      <form.Field
        name="hoursPerDay"
        validators={{
          onChange: ({ value }) =>
            value == null || value <= 0
              ? 'Must be more than 0'
              : value > 24
                ? 'A day only has 24 hours'
                : undefined,
        }}
      >
        {(field) => (
          <Field label="Hours per day" htmlFor={field.name} errors={field.state.meta.errors}>
            <Input
              id={field.name}
              type="number"
              onKeyDown={blockNonNumericKeys}
              min={0.25}
              max={24}
              step={0.25}
              value={field.state.value ?? ''}
              onChange={(event) => field.handleChange(numberOrNull(event.target.value))}
            />
          </Field>
        )}
      </form.Field>

      <form.Field
        name="weekdays"
        validators={{
          onChange: ({ value }) => (value.length ? undefined : 'Pick at least one day'),
        }}
      >
        {(field) => (
          <Field label="Play on" errors={field.state.meta.errors}>
            <ToggleGroup
              type="multiple"
              variant="outline"
              className="w-full"
              value={field.state.value.map(String)}
              onValueChange={(selectedWeekdays) =>
                field.handleChange(selectedWeekdays.map(Number).toSorted((a, b) => a - b))
              }
            >
              {WEEKDAY_ORDER.map((weekday) => (
                <ToggleGroupItem key={weekday} value={String(weekday)} className="flex-1">
                  {WEEKDAY_LABELS[weekday]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                className="text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => field.handleChange(ALL_WEEKDAYS)}
              >
                Every day
              </button>
              <button
                type="button"
                className="text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => field.handleChange([1, 2, 3, 4, 5])}
              >
                Weekdays
              </button>
              <button
                type="button"
                className="text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => field.handleChange([0, 6])}
              >
                Weekends
              </button>
            </div>
          </Field>
        )}
      </form.Field>

      <form.Field name="note">
        {(field) => (
          <Field label="Note" htmlFor={field.name}>
            <Textarea
              id={field.name}
              rows={2}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              placeholder="e.g. Finish the main story before the DLC drops"
            />
          </Field>
        )}
      </form.Field>

      {/* Live summary: total hours, fit-to-estimate helper and overbooking warning. */}
      <form.Subscribe selector={(formState) => formState.values}>
        {(values) => {
          const plan = { ...values, hoursPerDay: values.hoursPerDay ?? 0 }
          // Skip the summary while a date is empty or half-typed (e.g. you just typed "0"):
          // date math on those would throw "Invalid time value".
          const datesValid =
            PlanDate.safeParse(plan.startDate).success && PlanDate.safeParse(plan.endDate).success
          if (
            !datesValid ||
            !plan.hoursPerDay ||
            !plan.weekdays.length ||
            plan.endDate < plan.startDate
          )
            return null

          const totals = scheduleTotals(plan)
          const game = games.find((candidateGame) => candidateGame.id === values.gameId)
          // Hours this plan should cover: the estimate minus everything the game's *other* plans
          // add up to (played and still planned). Counted from this plan's own start, so it works
          // for a new plan and for editing one that's already running.
          const otherPlansHours = allSchedules
            .filter(
              (otherSchedule) =>
                otherSchedule.gameId === values.gameId && otherSchedule.id !== schedule?.id,
            )
            .reduce((sum, otherSchedule) => sum + scheduleTotals(otherSchedule).hours, 0)
          const needed =
            game?.estimatedHours != null ? Math.max(0, game.estimatedHours - otherPlansHours) : null
          const fitEnd = needed
            ? suggestEndDate(plan.startDate, plan.hoursPerDay, plan.weekdays, needed)
            : null
          const others = allSchedules.filter((otherSchedule) => otherSchedule.id !== schedule?.id)
          const overbooked = findOverbookedDays(plan, others, budget)
          // Other plans on the same dates (finished/dropped games don't count).
          const active = others.filter(
            (otherSchedule) =>
              otherSchedule.gameStatus !== 'completed' && otherSchedule.gameStatus !== 'dropped',
          )
          const clashes = overlapping(active, plan).toSorted((a, b) =>
            a.startDate.localeCompare(b.startDate),
          )
          const freeSlot = clashes.length
            ? findFreeSlot(
                active,
                plan.startDate,
                plan.weekdays,
                countPlayDays(plan.startDate, plan.endDate, plan.weekdays),
              )
            : null

          return (
            <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
              <p>
                <span className="font-medium">{totals.days} play days</span> ·{' '}
                <span className="font-medium">{formatHours(totals.hours)}</span> total
                {needed != null && needed > 0 && (
                  <span className="text-muted-foreground">
                    {' '}
                    (≈{formatHours(needed)} needed to beat {game?.title})
                  </span>
                )}
              </p>
              {/* Fit to estimate, or why it isn't offered (instead of silently hiding it). */}
              {game &&
                (game.estimatedHours == null ? (
                  <p className="text-xs text-muted-foreground">
                    Set "Hours to beat" on {game.title} to get a "Fit to estimate" end date.
                  </p>
                ) : needed === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {game.title}'s other plans already cover its ≈{formatHours(game.estimatedHours)}{' '}
                    estimate.
                  </p>
                ) : fitEnd === plan.endDate ? (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckIcon className="size-3.5" /> Ends right when you'd beat {game.title}.
                  </p>
                ) : fitEnd ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="justify-self-start"
                    onClick={() => form.setFieldValue('endDate', fitEnd)}
                  >
                    <SparklesIcon /> Fit to estimate: end on {formatDay(fitEnd)}
                  </Button>
                ) : null)}
              {clashes.length > 0 && (
                <div className="grid gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5">
                  <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                    <CalendarX2Icon className="mt-0.5 size-4 shrink-0" />
                    <span>
                      Overlaps with{' '}
                      {clashes.slice(0, 2).map((clashingPlan, index) => (
                        <span key={clashingPlan.id}>
                          {index > 0 && ' and '}
                          <span className="font-medium">{clashingPlan.gameTitle}</span> (
                          {formatDay(clashingPlan.startDate, 'MMM d')} –{' '}
                          {formatDay(clashingPlan.endDate, 'MMM d')})
                        </span>
                      ))}
                      {clashes.length > 2 && ` and ${clashes.length - 2} more`}. Fine if you're
                      playing them side by side.
                    </span>
                  </p>
                  {freeSlot && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="justify-self-start"
                      onClick={() => {
                        form.setFieldValue('startDate', freeSlot.startDate)
                        form.setFieldValue('endDate', freeSlot.endDate)
                      }}
                    >
                      <WandSparklesIcon /> Move to next free slot:{' '}
                      {formatDay(freeSlot.startDate, 'MMM d')} –{' '}
                      {formatDay(freeSlot.endDate, 'MMM d')}
                    </Button>
                  )}
                </div>
              )}
              {overbooked.length > 0 && (
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {overbooked.length} day{overbooked.length > 1 ? 's go' : ' goes'} over your{' '}
                    {formatHours(budget)}/day budget (first: {formatDay(overbooked[0]!.date)},{' '}
                    {formatHours(overbooked[0]!.total)} planned).
                  </span>
                </p>
              )}
            </div>
          )
        }}
      </form.Subscribe>

      <DialogFooter>
        {footerStart}
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <form.Subscribe
          selector={(formState) => [formState.canSubmit, formState.isSubmitting] as const}
        >
          {([canSubmit, isSubmitting]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting
                ? 'Saving…'
                : schedule
                  ? 'Save changes'
                  : createGame
                    ? 'Add game & schedule'
                    : 'Add to schedule'}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}
