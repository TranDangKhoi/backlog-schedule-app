import { useEffect } from 'react'

const APP_NAME = 'Backlog Scheduler'

/** Sets the browser tab title to "<title> · Backlog Scheduler" while the page is shown. */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME
  }, [title])
}
