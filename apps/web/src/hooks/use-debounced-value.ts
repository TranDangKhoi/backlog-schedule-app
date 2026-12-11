import { useEffect, useState } from 'react'

/** Returns `value` once it has stopped changing for `delay` ms (e.g. to avoid a request per keystroke). */
export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timeoutId = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timeoutId)
  }, [value, delay])
  return debounced
}
