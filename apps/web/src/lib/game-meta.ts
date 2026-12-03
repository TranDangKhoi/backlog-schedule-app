import type { GameStatus, Priority } from '@backlog/shared'

export const STATUS_META: Record<GameStatus, { label: string; className: string }> = {
  backlog: { label: 'Backlog', className: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
  playing: { label: 'Playing', className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  paused: { label: 'Paused', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  completed: {
    label: 'Completed',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  dropped: { label: 'Dropped', className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
}

export const PRIORITY_META: Record<Priority, { label: string; rank: number; className: string }> = {
  high: { label: 'High', rank: 3, className: 'text-rose-600 dark:text-rose-400' },
  medium: { label: 'Medium', rank: 2, className: 'text-amber-600 dark:text-amber-400' },
  low: { label: 'Low', rank: 1, className: 'text-muted-foreground' },
}

/** Deterministic color per game so it looks the same everywhere in the calendar. */
const PALETTE = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-cyan-500',
  'bg-fuchsia-500',
  'bg-lime-600',
]
export const gameColor = (gameId: number) => PALETTE[gameId % PALETTE.length]!
