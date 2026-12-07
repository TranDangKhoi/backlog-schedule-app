import { DEFAULT_SETTINGS, type Settings, type SettingsUpdate, type Theme } from '@backlog/shared'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { toast } from 'sonner'
import { api } from '@/lib/api'

export type { Theme }

type SettingsState = Settings & {
  setDailyBudget: (hours: number) => void
  setWeekStartsOn: (day: 0 | 1) => void
  setTheme: (theme: Theme) => void
  setLastScheduleStart: (date: string) => void
  setSteamId: (steamId: string) => void
}

/** Pick only the setting values out of the store (no setter functions). */
export const settingsValues = (s: SettingsState): Settings => ({
  dailyBudget: s.dailyBudget,
  weekStartsOn: s.weekStartsOn,
  theme: s.theme,
  lastScheduleStart: s.lastScheduleStart,
  steamId: s.steamId,
})

/** Saves to the server. The store is already updated, so the UI doesn't wait for this. */
function save(patch: SettingsUpdate) {
  api.settings.update(patch).catch((err: Error) => toast.error(`Setting not saved: ${err.message}`))
}

/**
 * App settings. The source of truth is the database (GET/PATCH /api/settings, loaded by
 * `useSettingsSync`). This store also keeps a copy in localStorage, only so the right theme
 * shows instantly on startup, before the server has answered.
 */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => {
      const update = (patch: SettingsUpdate) => {
        set(patch)
        save(patch)
      }
      return {
        ...DEFAULT_SETTINGS,
        setDailyBudget: (dailyBudget) => update({ dailyBudget }),
        setWeekStartsOn: (weekStartsOn) => update({ weekStartsOn }),
        setTheme: (theme) => update({ theme }),
        setLastScheduleStart: (lastScheduleStart) => update({ lastScheduleStart }),
        setSteamId: (steamId) => update({ steamId }),
      }
    },
    { name: 'backlog-settings' },
  ),
)
