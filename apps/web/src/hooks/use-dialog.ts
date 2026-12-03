import { useCallback, useState } from 'react'

/**
 * Open/close state for a dialog that needs some data (e.g. which game to edit).
 * The data is kept while the dialog animates closed, so its content doesn't flicker.
 */
export function useDialog<T = true>() {
  const [data, setData] = useState<T | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const show = useCallback((value: T) => {
    setData(value)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  return {
    data,
    open,
    show,
    close,
    /** Spread onto <XxxDialog {...dialog.props} />. */
    props: { open, onOpenChange: setOpen },
  }
}
