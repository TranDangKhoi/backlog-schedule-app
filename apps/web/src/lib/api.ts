import type {
  AutoBackupList,
  ExchangeRate,
  OwnedSyncResult,
  PriceCheckResult,
  PriceFillScope,
  Settings,
  SettingsResponse,
  SettingsUpdate,
  SteamImportInput,
  SteamImportResult,
  SteamLibrary,
  TimeToBeatLookup,
  FinishResult,
  BackupFile,
  Game,
  GameDetail,
  GapMoveWithGame,
  GameLookupDetails,
  GameSuggestion,
  IgdbGameDetails,
  GameInput,
  GameUpdate,
  GameWithStats,
  Schedule,
  ScheduleInput,
  ScheduleUpdate,
  ScheduleWithGame,
} from '@backlog/shared'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues?: Record<string, string[]>,
  ) {
    super(message)
  }
}

async function request<T>(
  path: string,
  requestOptions?: RequestInit & { json?: unknown },
): Promise<T> {
  const { json, ...rest } = requestOptions ?? {}
  const response = await fetch(`/api${path}`, {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string
      issues?: Record<string, string[]>
    }
    const firstIssue = body.issues && Object.values(body.issues).flat()[0]
    throw new ApiError(
      firstIssue ?? body.error ?? response.statusText,
      response.status,
      body.issues,
    )
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

const toQueryString = (params: Record<string, string | number | undefined>) => {
  const searchParams = new URLSearchParams()
  for (const [paramName, paramValue] of Object.entries(params))
    if (paramValue !== undefined) searchParams.set(paramName, String(paramValue))
  const queryString = searchParams.toString()
  return queryString ? `?${queryString}` : ''
}

export type RangeParams = { from?: string; to?: string; gameId?: number }

export const api = {
  games: {
    list: () => request<GameWithStats[]>('/games'),
    get: (id: number) => request<GameDetail>(`/games/${id}`),
    create: (data: GameInput) => request<Game>('/games', { method: 'POST', json: data }),
    update: (id: number, data: GameUpdate) =>
      request<Game>(`/games/${id}`, { method: 'PATCH', json: data }),
    remove: (id: number) => request<void>(`/games/${id}`, { method: 'DELETE' }),
    /** Mark completed and end its plans today. */
    finish: (id: number) => request<FinishResult>(`/games/${id}/finish`, { method: 'POST' }),
  },
  schedules: {
    list: (params: RangeParams = {}) =>
      request<ScheduleWithGame[]>(`/schedules${toQueryString(params)}`),
    create: (data: ScheduleInput) =>
      request<Schedule>('/schedules', { method: 'POST', json: data }),
    update: (id: number, data: ScheduleUpdate) =>
      request<Schedule>(`/schedules/${id}`, { method: 'PATCH', json: data }),
    remove: (id: number) => request<void>(`/schedules/${id}`, { method: 'DELETE' }),
    /** Preview of what "Close gaps" would move. */
    gaps: () => request<GapMoveWithGame[]>('/schedules/gaps'),
    closeGaps: () => request<GapMoveWithGame[]>('/schedules/close-gaps', { method: 'POST' }),
  },
  lookup: {
    search: (searchText: string, signal?: AbortSignal) =>
      request<GameSuggestion[]>(`/lookup/search${toQueryString({ q: searchText })}`, { signal }),
    steam: (appId: number) => request<GameLookupDetails>(`/lookup/steam/${appId}`),
    igdb: (id: number) => request<IgdbGameDetails>(`/lookup/igdb/${id}`),
    timeToBeat: (params: { steamAppId?: number; title?: string }) =>
      request<TimeToBeatLookup>(`/lookup/time-to-beat${toQueryString(params)}`),
  },
  prices: {
    rate: (from: string, to: string) =>
      request<ExchangeRate>(`/prices/rate${toQueryString({ from, to })}`),
    /** Fill in Steam prices for Steam games that have none yet: upcoming ones, or all. */
    check: (scope: PriceFillScope = 'upcoming') =>
      request<PriceCheckResult>(`/prices/check${toQueryString({ scope })}`, { method: 'POST' }),
  },
  settings: {
    get: () => request<SettingsResponse>('/settings'),
    update: (data: SettingsUpdate) =>
      request<Settings>('/settings', { method: 'PATCH', json: data }),
  },
  steam: {
    library: () => request<SteamLibrary>('/steam/library'),
    import: (data: SteamImportInput) =>
      request<SteamImportResult>('/steam/import', { method: 'POST', json: data }),
    /** Mark games that are in your Steam library as bought. */
    syncOwned: () => request<OwnedSyncResult>('/steam/sync-owned', { method: 'POST' }),
  },
  backup: {
    auto: () => request<AutoBackupList>('/backup/auto'),
    exportUrl: '/api/backup/export',
    import: (data: BackupFile) =>
      request<{ games: number; schedules: number }>('/backup/import', {
        method: 'POST',
        json: data,
      }),
  },
}
