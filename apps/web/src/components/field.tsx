import type { KeyboardEvent, ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** TanStack Form errors can be strings or Standard Schema issues ({ message }). */
export function errorText(errors: unknown[]) {
  const first = errors.find(Boolean)
  if (!first) return undefined
  return typeof first === 'string' ? first : (first as { message?: string }).message
}

/**
 * Label + control + error/hint, the standard layout for every form field.
 * The message line is always rendered (empty when there's nothing to say), so an error
 * appearing never pushes the layout around or misaligns fields sitting side by side.
 */
export function Field({
  label,
  htmlFor,
  errors = [],
  hint,
  className,
  children,
}: {
  label: string
  htmlFor?: string
  errors?: unknown[]
  hint?: ReactNode
  className?: string
  children: ReactNode
}) {
  const error = errorText(errors)
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      <p
        aria-live="polite"
        className={cn(
          'min-h-4 text-xs leading-4',
          error ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {error ?? hint}
      </p>
    </div>
  )
}

/**
 * For `<input type="number">`: browsers still let you type `e`, `+` and `-` (scientific
 * notation / sign). None make sense for hours, so block them as you type.
 */
export function blockNonNumericKeys(event: KeyboardEvent<HTMLInputElement>) {
  if (['e', 'E', '+', '-'].includes(event.key)) event.preventDefault()
}

/** For `<input type="number">` bound to `number | null`. */
export const numberOrNull = (value: string) => (value === '' ? null : Number(value))
