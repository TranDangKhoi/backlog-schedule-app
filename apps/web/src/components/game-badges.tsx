import { Badge } from '@/components/ui/badge'
import { PRIORITY_META, STATUS_META } from '@/lib/game-meta'
import { formatDay, todayIso } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import type { GameStatus, Priority } from '@backlog/shared'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { CalendarClockIcon, Gamepad2Icon, ShoppingCartIcon } from 'lucide-react'
import { useState } from 'react'

export function StatusBadge({ status }: { status: GameStatus }) {
  const meta = STATUS_META[status]
  return (
    <Badge variant="secondary" className={cn('border-transparent', meta.className)}>
      {meta.label}
    </Badge>
  )
}

export function PriorityLabel({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority]
  return <span className={cn('text-sm font-medium', meta.className)}>{meta.label}</span>
}

export function GameCover({
  url,
  title,
  className,
}: {
  url: string
  title: string
  className?: string
}) {
  // Remember which URL failed, so a new URL gets a fresh try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  return (
    <div
      className={cn(
        'flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted',
        className,
      )}
    >
      {url && failedUrl !== url ? (
        <img
          src={url}
          alt={title}
          className="size-full object-cover"
          loading="lazy"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <Gamepad2Icon className="size-1/2 text-muted-foreground" />
      )}
    </div>
  )
}

/** True if the game has a release date that hasn't come yet. */
export const isUnreleased = (releaseDate: string | null, today = todayIso()) =>
  !!releaseDate && releaseDate > today

/** "Out in 12 days" style text for an upcoming release. */
export function releaseCountdown(releaseDate: string, today = todayIso()) {
  const days = differenceInCalendarDays(parseISO(releaseDate), parseISO(today))
  return days <= 0 ? 'Out now' : days === 1 ? 'Out tomorrow' : `Out in ${days} days`
}

/** Badge for games that aren't out yet. Renders nothing for released games. */
export function ReleaseBadge({
  releaseDate,
  className,
}: {
  releaseDate: string | null
  className?: string
}) {
  if (!releaseDate || !isUnreleased(releaseDate)) return null
  return (
    <Badge
      variant="outline"
      className={cn('gap-1 border-sky-500/40 text-sky-700 dark:text-sky-300', className)}
      title={`Releases ${formatDay(releaseDate, 'EEEE, MMMM d, yyyy')}`}
    >
      <CalendarClockIcon className="size-3" />
      {formatDay(releaseDate, 'MMM d, yyyy')}
    </Badge>
  )
}

/** On games you haven't bought yet (see isToBuy in lib/money.ts). */
export function NotBoughtBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn('gap-1 border-amber-500/50 text-amber-700 dark:text-amber-300', className)}
      title="You haven't bought this game yet"
    >
      <ShoppingCartIcon className="size-3" />
      Not bought
    </Badge>
  )
}
