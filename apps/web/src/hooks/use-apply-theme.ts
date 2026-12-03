import { useEffect, useSyncExternalStore } from 'react'
import { useSettings } from '@/store/settings'

const media = window.matchMedia('(prefers-color-scheme: dark)')
const subscribe = (cb: () => void) => {
  media.addEventListener('change', cb)
  return () => media.removeEventListener('change', cb)
}

/** Adds/removes the `dark` class on <html>. "system" follows the OS setting. Returns whether dark is on. */
export function useApplyTheme() {
  const theme = useSettings((s) => s.theme)
  const systemDark = useSyncExternalStore(subscribe, () => media.matches)
  const isDark = theme === 'dark' || (theme === 'system' && systemDark)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
  }, [isDark])

  return isDark
}
