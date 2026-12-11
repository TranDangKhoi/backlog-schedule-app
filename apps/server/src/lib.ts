import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import type { ValidationTargets } from 'hono'
import { z } from 'zod'

/** zValidator that returns a consistent `{ error, issues }` body on bad input. */
export const validate = <T extends z.ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) =>
  zValidator(target, schema, (result, context) => {
    if (!result.success) {
      return context.json(
        { error: 'Validation failed', issues: z.flattenError(result.error).fieldErrors },
        400,
      )
    }
  })

export const IdParam = z.object({ id: z.coerce.number().int().positive() })

export function notFound(what: string): never {
  throw new HTTPException(404, { message: `${what} not found` })
}

export const now = () => new Date().toISOString()
