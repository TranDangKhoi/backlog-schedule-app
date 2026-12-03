import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'system'

type SettingsState = {
  /** How many hours per day you're willing to game. Days planned above this get flagged. */
  dailyBudget: number
  /** 0 = Sunday, 1 = Monday — first column of the calendar. */
  weekStartsOn: 0 | 1
  theme: Theme
  /** The "From" date of the last schedule you saved; the default for the next one. */
  lastScheduleStart: string | null
  setDailyBudget: (hours: number) => void
  setWeekStartsOn: (day: 0 | 1) => void
  setTheme: (theme: Theme) => void
  setLastScheduleStart: (date: string) => void
}

/** UI preferences, saved in localStorage. (Your actual data lives in the SQLite database.) */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      dailyBudget: 3,
      weekStartsOn: 1,
      theme: 'system',
      lastScheduleStart: null,
      setDailyBudget: (dailyBudget) => set({ dailyBudget }),
      setWeekStartsOn: (weekStartsOn) => set({ weekStartsOn }),
      setTheme: (theme) => set({ theme }),
      setLastScheduleStart: (lastScheduleStart) => set({ lastScheduleStart }),
    }),
    { name: 'backlog-settings' },
  ),
)
