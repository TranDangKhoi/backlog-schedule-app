import type { Game } from '@backlog/shared'
import { ArrowLeftIcon, ArrowRightIcon, CalendarPlusIcon, PencilIcon } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { GameForm, type GameFormController } from '@/components/game-form-dialog'
import { ScheduleForm } from '@/components/schedule-form-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export type GameDialogTab = 'details' | 'schedule'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The game to edit/schedule. Omit to add a new game (and optionally schedule it right away). */
  game?: Game
  /** Which tab to show when the dialog opens. */
  tab?: GameDialogTab
}

/** One dialog per game, two tabs: its details and its schedule. */
export function GameDialog({ open, onOpenChange, game, tab = 'details' }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <GameTabs game={game} initialTab={tab} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while the dialog is open, so it starts fresh on the requested tab every time.
function GameTabs({
  game,
  initialTab,
  onDone,
}: {
  game?: Game
  initialTab: GameDialogTab
  onDone: () => void
}) {
  const [tab, setTab] = useState(initialTab)
  const [title, setTitle] = useState(game?.title ?? '')
  const details = useRef<GameFormController>(null)
  // Remembered so a retry (e.g. the schedule failed to save) doesn't add the game twice.
  const createdId = useRef<number | null>(null)
  const adding = !game

  /** "Add game & schedule": save the details tab first, then the schedule uses the new id. */
  const createGame = useCallback(async () => {
    if (createdId.current) return createdId.current
    const created = await details.current?.save()
    if (!created) {
      setTab('details') // show what needs fixing
      return null
    }
    createdId.current = created.id
    return created.id
  }, [])

  return (
    <Tabs
      value={tab}
      onValueChange={(selectedTab) => setTab(selectedTab as GameDialogTab)}
      className="gap-4"
    >
      <TabsList className="mr-8">
        <TabsTrigger value="details">
          <PencilIcon /> Details
        </TabsTrigger>
        <TabsTrigger value="schedule">
          <CalendarPlusIcon /> Schedule
        </TabsTrigger>
      </TabsList>
      {/* Both stay mounted (just hidden), so switching tabs never loses what you typed. */}
      <TabsContent value="details" forceMount className="data-[state=inactive]:hidden">
        <GameForm
          game={game}
          onDone={onDone}
          controllerRef={details}
          onTitleChange={setTitle}
          footerEnd={
            adding && (
              <Button type="button" variant="secondary" onClick={() => setTab('schedule')}>
                Next: schedule <ArrowRightIcon />
              </Button>
            )
          }
        />
      </TabsContent>
      <TabsContent value="schedule" forceMount className="data-[state=inactive]:hidden">
        <ScheduleForm
          gameId={game?.id}
          onDone={onDone}
          createGame={adding ? createGame : undefined}
          newGameTitle={title || 'this game'}
          footerStart={
            adding && (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                onClick={() => setTab('details')}
              >
                <ArrowLeftIcon /> Back
              </Button>
            )
          }
        />
      </TabsContent>
    </Tabs>
  )
}
