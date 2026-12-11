import { COMMON_GENRES, COMMON_PLATFORMS, MAX_TAGS, joinTags, splitTags } from '@backlog/shared'
import { useQuery } from '@tanstack/react-query'
import { CheckIcon, PlusIcon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { gameQueries } from '@/lib/queries'
import { cn } from '@/lib/utils'

/** "Souls-like" / "soulslike" / "Souls like" all match each other. */
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

type Option = { label: string; custom?: boolean }

type InputProps = { id?: string; value: string; onChange: (value: string) => void }

export const GenreInput = (props: InputProps) => (
  <TagInput {...props} field="genre" suggestions={COMMON_GENRES} noun="genres" />
)

export const PlatformInput = (props: InputProps) => (
  <TagInput {...props} field="platform" suggestions={COMMON_PLATFORMS} noun="platforms" />
)

/**
 * Multi-select tag picker. Pick from values you've used on other games + a common list,
 * or type anything and press Enter to add it. The value is a comma-separated string.
 */
function TagInput({
  id,
  value,
  onChange,
  field,
  suggestions,
  noun,
}: InputProps & {
  /** Which game field to collect your previously used values from. */
  field: 'genre' | 'platform'
  suggestions: string[]
  /** Plural, for placeholders: "genres", "platforms". */
  noun: string
}) {
  const selected = splitTags(value)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const anchorRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Values you've already used come first, then the common list (no duplicates).
  const { data: games = [] } = useQuery(gameQueries.list())
  const known = new Map<string, string>()
  for (const tag of [...games.flatMap((game) => splitTags(game[field])), ...suggestions])
    if (!known.has(normalize(tag))) known.set(normalize(tag), tag)

  const searchTerm = normalize(query)
  const isSelected = (label: string) =>
    selected.some((selectedTag) => normalize(selectedTag) === normalize(label))
  const matches = [...known.values()].filter(
    (tag) => !searchTerm || normalize(tag).includes(searchTerm),
  )
  // Exact or starts-with matches float to the top while searching.
  if (searchTerm)
    matches.sort(
      (a, b) =>
        Number(normalize(b).startsWith(searchTerm)) - Number(normalize(a).startsWith(searchTerm)),
    )
  const options: Option[] = [
    ...(searchTerm && !known.has(searchTerm) && !isSelected(query)
      ? [{ label: query.trim(), custom: true }]
      : []),
    ...matches.map((label) => ({ label })),
  ]
  const full = selected.length >= MAX_TAGS

  const toggle = (label: string) => {
    const next = isSelected(label)
      ? selected.filter((selectedTag) => normalize(selectedTag) !== normalize(label))
      : full
        ? selected
        : [...selected, label]
    onChange(joinTags(next))
    setQuery('')
    setHighlightedIndex(0)
    inputRef.current?.focus()
  }
  const move = (delta: number) => {
    if (!options.length) return
    const next = (highlightedIndex + delta + options.length) % options.length
    setHighlightedIndex(next)
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={anchorRef}
          className="flex min-h-9 w-full cursor-text flex-wrap items-center gap-1 rounded-md border border-input bg-transparent px-1.5 py-1 text-sm shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30"
          onClick={() => inputRef.current?.focus()}
        >
          {selected.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-0.5 rounded bg-secondary py-0.5 pr-0.5 pl-1.5 text-xs font-medium text-secondary-foreground"
            >
              {tag}
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                onClick={(event) => {
                  event.stopPropagation()
                  toggle(tag)
                }}
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            autoComplete="off"
            value={query}
            placeholder={
              full ? `Up to ${MAX_TAGS} ${noun}` : selected.length ? 'Add more…' : `Search ${noun}…`
            }
            disabled={full && !query}
            className="h-7 min-w-24 flex-1 bg-transparent px-1 outline-none placeholder:text-muted-foreground disabled:cursor-default"
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value)
              setHighlightedIndex(0)
              setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                if (!open) setOpen(true)
                else move(1)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                move(-1)
              } else if (
                (event.key === 'Enter' || event.key === ',') &&
                open &&
                options[highlightedIndex]
              ) {
                event.preventDefault() // don't submit the form
                toggle(options[highlightedIndex].label)
              } else if (event.key === 'Backspace' && !query && selected.length) {
                onChange(joinTags(selected.slice(0, -1)))
              }
            }}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-64 gap-0 p-1"
        // Keep typing in the input; don't move focus into the list.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (anchorRef.current?.contains(event.target as Node)) event.preventDefault()
        }}
      >
        <div ref={listRef} role="listbox" aria-multiselectable className="max-h-64 overflow-y-auto">
          {options.length === 0 && (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">No {noun} found.</p>
          )}
          {options.map((option, optionIndex) => {
            const isAlreadySelected = !option.custom && isSelected(option.label)
            return (
              <button
                key={option.custom ? `custom:${option.label}` : option.label}
                type="button"
                role="option"
                aria-selected={isAlreadySelected}
                disabled={full && !isAlreadySelected}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm disabled:opacity-50',
                  optionIndex === highlightedIndex && 'bg-muted',
                )}
                onMouseMove={() => setHighlightedIndex(optionIndex)}
                // Keep focus in the input so you can keep typing after picking.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggle(option.label)}
              >
                {option.custom ? (
                  <PlusIcon className="size-4 text-muted-foreground" />
                ) : (
                  <CheckIcon
                    className={cn('size-4', isAlreadySelected ? 'opacity-100' : 'opacity-0')}
                  />
                )}
                {option.custom ? (
                  <span>
                    Add “<span className="font-medium">{option.label}</span>”
                  </span>
                ) : (
                  option.label
                )}
              </button>
            )
          })}
        </div>
        {full && (
          <p className="border-t px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
            That's the max of {MAX_TAGS}. Remove one to add another.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
