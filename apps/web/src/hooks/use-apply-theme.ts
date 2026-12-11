import { useEffect, useSyncExternalStore } from 'react'
import { useSettings } from '@/store/settings'

const media = window.matchMedia('(prefers-color-scheme: dark)')
const subscribe = (notifyThemeChange: () => void) => {
  media.addEventListener('change', notifyThemeChange)
  return () => media.removeEventListener('change', notifyThemeChange)
}

/** Adds/removes the `dark` class on <html>. "system" follows the OS setting. Returns whether dark is on. */
export function useApplyTheme() {
  const theme = useSettings((settings) => settings.theme)
  const systemDark = useSyncExternalStore(subscribe, () => media.matches)
  const isDark = theme === 'dark' || (theme === 'system' && systemDark)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
  }, [isDark])

  return isDark
}
