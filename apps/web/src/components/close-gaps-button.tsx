import { useQuery } from '@tanstack/react-query'
import { ArrowRightIcon, BetweenHorizontalStartIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { scheduleQueries, useCloseGaps } from '@/lib/queries'
import { formatDay } from '@/lib/schedule'

const formatFullDate = (iso: string) => formatDay(iso, 'MMM d, yyyy')

/**
 * "Close gaps": pulls upcoming plans earlier so each starts the day after the previous one ends.
 * Only shows up when there's actually a gap. Opens a preview first; nothing moves until you confirm.
 */
export function CloseGapsButton() {
  const [open, setOpen] = useState(false)
  const { data: moves = [] } = useQuery(scheduleQueries.gaps())
  const closeGaps = useCloseGaps()

  if (moves.length === 0 && !open) return null

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <BetweenHorizontalStartIcon />
        Close gaps
        <span className="text-muted-foreground">
          ({moves.length} plan{moves.length === 1 ? '' : 's'})
        </span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Close gaps in your schedule</DialogTitle>
            <DialogDescription>
              These plans will start the day after the previous plan ends. Each keeps its hours/day,
              play days and total playtime, so it just finishes earlier. Plans that have already
              started aren't moved.
            </DialogDescription>
          </DialogHeader>

          {moves.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No gaps left. Your plans run back to back.
            </p>
          ) : (
            <ul className="grid max-h-80 gap-2 overflow-y-auto">
              {moves.map((move) => (
                <li key={move.id} className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">{move.gameTitle}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-muted-foreground">
                    <span className="line-through">
                      {formatFullDate(move.oldStart)} – {formatFullDate(move.oldEnd)}
                    </span>
                    <ArrowRightIcon className="size-3.5" />
                    <span className="font-medium text-foreground">
                      {formatFullDate(move.newStart)} – {formatFullDate(move.newEnd)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={moves.length === 0 || closeGaps.isPending}
              onClick={() => closeGaps.mutate(undefined, { onSuccess: () => setOpen(false) })}
            >
              {closeGaps.isPending
                ? 'Moving…'
                : `Move ${moves.length} plan${moves.length === 1 ? '' : 's'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
