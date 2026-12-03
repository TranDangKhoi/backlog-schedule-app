import type { Game } from '@backlog/shared'
import { CalendarPlusIcon, PencilIcon } from 'lucide-react'
import { useState } from 'react'
import { GameForm } from '@/components/game-form-dialog'
import { ScheduleForm } from '@/components/schedule-form-dialog'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export type GameDialogTab = 'details' | 'schedule'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  game?: Game
  /** Which tab to show when the dialog opens. */
  tab?: GameDialogTab
}

/** One dialog for an existing game: edit its details or schedule it, in two tabs. */
export function GameDialog({ open, onOpenChange, game, tab = 'details' }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        {game && <GameTabs game={game} initialTab={tab} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while the dialog is open, so it starts on the requested tab every time.
function GameTabs({
  game,
  initialTab,
  onDone,
}: {
  game: Game
  initialTab: GameDialogTab
  onDone: () => void
}) {
  const [tab, setTab] = useState(initialTab)
  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as GameDialogTab)} className="gap-4">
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
        <GameForm game={game} onDone={onDone} />
      </TabsContent>
      <TabsContent value="schedule" forceMount className="data-[state=inactive]:hidden">
        <ScheduleForm gameId={game.id} onDone={onDone} />
      </TabsContent>
    </Tabs>
  )
}
