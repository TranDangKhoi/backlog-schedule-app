import type { GameSuggestion } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { Loader2Icon } from 'lucide-react'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { lookupQueries } from '@/lib/queries'
import { cn } from '@/lib/utils'

type Props = {
  id?: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  /** Called when a suggestion is picked. Typing freely never requires picking one. */
  onPick: (suggestion: GameSuggestion) => void
  /** Marks suggestions you already have (picking one then shows the duplicate error). */
  isInBacklog?: (suggestion: GameSuggestion) => boolean
  autoFocus?: boolean
}

/**
 * Text input with live suggestions from Steam, plus IGDB (when set up) for games Steam doesn't
 * sell. It's still a plain text field: any title is accepted,
 * so unreleased or non-Steam games can be typed in as-is.
 */
export function GameTitleInput({
  id,
  value,
  onChange,
  onBlur,
  onPick,
  isInBacklog,
  autoFocus,
}: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const term = useDebouncedValue(value.trim(), 300)
  const {
    data: suggestions = [],
    isFetching,
    isError,
  } = useQuery({
    ...lookupQueries.search(term),
    enabled: open && term.length >= 2,
  })

  const visible = open && term.length >= 2 && (suggestions.length > 0 || isError)
  const pick = (s: GameSuggestion) => {
    onPick(s)
    setOpen(false)
    setActive(-1)
  }

  return (
    <Popover open={visible} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative">
          <Input
            id={id}
            autoFocus={autoFocus}
            autoComplete="off"
            role="combobox"
            aria-expanded={visible}
            aria-autocomplete="list"
            value={value}
            placeholder="Start typing to search for a game, or enter any name"
            onChange={(e) => {
              onChange(e.target.value)
              setOpen(true)
              setActive(-1)
            }}
            onBlur={onBlur}
            onKeyDown={(e) => {
              if (!visible) return
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((i) => Math.min(i + 1, suggestions.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((i) => Math.max(i - 1, -1))
              } else if (e.key === 'Enter' && active >= 0 && suggestions[active]) {
                e.preventDefault()
                pick(suggestions[active])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation() // close the list, not the whole dialog
                setOpen(false)
              }
            }}
          />
          {isFetching && (
            <Loader2Icon className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) p-1"
        onOpenAutoFocus={(e) => e.preventDefault()} // keep typing in the input
        onInteractOutside={(e) => {
          if (e.target instanceof Node && document.getElementById(id ?? '')?.contains(e.target))
            e.preventDefault()
        }}
      >
        {isError ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            Game search is unavailable. You can still type the name.
          </p>
        ) : (
          <ul role="listbox" className="max-h-72 overflow-y-auto">
            {suggestions.map((s, i) => {
              const owned = isInBacklog?.(s) ?? false
              return (
                <li
                  key={`${s.source}-${s.steamAppId ?? s.igdbId}`}
                  role="option"
                  aria-selected={i === active}
                >
                  <button
                    type="button"
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                      i === active && 'bg-muted',
                      owned && 'opacity-60',
                    )}
                    onMouseDown={(e) => e.preventDefault()} // don't blur the input
                    onClick={() => pick(s)}
                  >
                    {s.thumbnail ? (
                      <img
                        src={s.thumbnail}
                        alt=""
                        className="h-6 w-16 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <span className="h-6 w-16 shrink-0 rounded bg-muted" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {s.year && (
                      <span className="shrink-0 text-xs text-muted-foreground">{s.year}</span>
                    )}
                    {s.source === 'igdb' && !s.steamAppId && (
                      <span
                        title="Not sold on Steam. Details come from IGDB."
                        className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground"
                      >
                        Not on Steam
                      </span>
                    )}
                    {owned && (
                      <span className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        In backlog
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
