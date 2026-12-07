import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { settingsValues, useSettings } from '@/store/settings'

export const settingsQueryKey = ['settings'] as const

/**
 * Loads the settings from the database into the store. Mounted once, in the app layout.
 *
 * - Loaded once per app start, not on every window focus, so it can't overwrite a change
 *   you just made with an older answer. A backup restore refreshes it (it refreshes everything).
 * - First run after settings moved into the database: the server has none yet, so the ones
 *   this browser had in localStorage are uploaded, and nothing you set up is lost.
 */
export function useSettingsSync() {
  const { data } = useQuery({
    queryKey: settingsQueryKey,
    queryFn: api.settings.get,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    if (!data) return
    if (data.settings) useSettings.setState(data.settings)
    else void api.settings.update(settingsValues(useSettings.getState())).catch(() => {})
  }, [data])
}
