import { Badge } from '@/components/ui/badge'
import { PRIORITY_META, STATUS_META } from '@/lib/game-meta'
import { cn } from '@/lib/utils'
import type { GameStatus, Priority } from '@backlog/shared'
import { Gamepad2Icon } from 'lucide-react'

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
  return (
    <div
      className={cn(
        'flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted',
        className,
      )}
    >
      {url ? (
        <img src={url} alt={title} className="size-full object-cover" loading="lazy" />
      ) : (
        <Gamepad2Icon className="size-1/2 text-muted-foreground" />
      )}
    </div>
  )
}
