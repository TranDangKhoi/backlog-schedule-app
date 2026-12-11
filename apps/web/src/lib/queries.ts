import type { GameInput, GameUpdate, ScheduleInput, ScheduleUpdate } from '@backlog/shared'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { toast } from 'sonner'
import { api, type RangeParams } from './api'

/** Query keys + fetchers in one place. Use with `useQuery(gameQueries.list())`. */
export const gameQueries = {
  all: ['games'] as const,
  list: () => queryOptions({ queryKey: [...gameQueries.all, 'list'], queryFn: api.games.list }),
  detail: (id: number) =>
    queryOptions({
      queryKey: [...gameQueries.all, 'detail', id],
      queryFn: () => api.games.get(id),
    }),
}

export const scheduleQueries = {
  all: ['schedules'] as const,
  list: (params: RangeParams = {}) =>
    queryOptions({
      queryKey: [...scheduleQueries.all, params],
      queryFn: () => api.schedules.list(params),
    }),
  /** Which upcoming plans "Close gaps" would move. Refreshes with every other change. */
  gaps: () =>
    queryOptions({ queryKey: [...scheduleQueries.all, 'gaps'], queryFn: api.schedules.gaps }),
}

/** Live Steam search. Short staleTime so results stay fresh. */
export const lookupQueries = {
  search: (searchText: string) =>
    queryOptions({
      queryKey: ['lookup', 'search', searchText],
      queryFn: ({ signal }) => api.lookup.search(searchText, signal),
      enabled: searchText.trim().length >= 2,
      staleTime: 60_000,
      retry: false,
    }),
}

/**
 * Data is small and interconnected (a schedule changes a game's played hours, deleting a game
 * removes its schedules…), so every mutation simply refreshes everything. Simple and always correct.
 */
function useInvalidateAll() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries()
}

const onError = (error: Error) => toast.error(error.message)

export function useCreateGame() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (data: GameInput) => api.games.create(data),
    onSuccess: (game) => {
      toast.success(`Added "${game.title}"`)
      return invalidate()
    },
    onError,
  })
}

export function useUpdateGame() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: GameUpdate }) => api.games.update(id, data),
    onSuccess: () => invalidate(),
    onError,
  })
}

/** Quick "Mark as bought" / "Mark as not bought" (outside the edit form). */
export function useSetOwned() {
  const { mutate } = useUpdateGame()
  return useCallback(
    (game: { id: number; title: string }, owned: boolean) =>
      mutate(
        { id: game.id, data: { owned } },
        {
          onSuccess: () =>
            toast.success(`${game.title} marked as ${owned ? 'bought' : 'not bought'}`),
        },
      ),
    [mutate],
  )
}

/** "Finished early": completed now, plans end today, upcoming plans removed. */
export function useFinishGame() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (id: number) => api.games.finish(id),
    onSuccess: ({ game, endedPlans, removedPlans }) => {
      const parts = [
        endedPlans && 'schedule now ends today',
        removedPlans && `${removedPlans} upcoming plan${removedPlans === 1 ? '' : 's'} removed`,
      ].filter(Boolean)
      toast.success(`${game.title} marked as completed`, {
        description: parts.length ? parts.join(', ') : undefined,
      })
      return invalidate()
    },
    onError,
  })
}

export function useDeleteGame() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (id: number) => api.games.remove(id),
    onSuccess: () => {
      toast.success('Game deleted')
      return invalidate()
    },
    onError,
  })
}

export function useSaveSchedule() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: ({ id, data }: { id?: number; data: ScheduleInput }) =>
      id ? api.schedules.update(id, data satisfies ScheduleUpdate) : api.schedules.create(data),
    onSuccess: (_, { id }) => {
      toast.success(id ? 'Schedule updated' : 'Schedule added')
      return invalidate()
    },
    onError,
  })
}

export function useDeleteSchedule() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (id: number) => api.schedules.remove(id),
    onSuccess: () => {
      toast.success('Schedule removed')
      return invalidate()
    },
    onError,
  })
}

export function useCloseGaps() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: api.schedules.closeGaps,
    onSuccess: (moves) => {
      toast.success(`Moved ${moves.length} plan${moves.length === 1 ? '' : 's'} earlier`)
      return invalidate()
    },
    onError,
  })
}
