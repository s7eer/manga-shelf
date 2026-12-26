/** Is there a connection, and what can be read without one? */
import { useEffect, useState } from 'react'

/** What Windows says. A network that leads nowhere counts as a connection: then the sites tell. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const look = () => setOnline(navigator.onLine)
    window.addEventListener('online', look)
    window.addEventListener('offline', look)
    return () => { window.removeEventListener('online', look); window.removeEventListener('offline', look) }
  }, [])
  return online
}

const NONE: ReadonlySet<string> = new Set()
/** Addresses of the chapters on this computer. Asked for when the connection is gone. */
export function useSavedChapters(offline: boolean): ReadonlySet<string> {
  const [saved, setSaved] = useState(NONE)
  useEffect(() => {
    if (offline) void window.mangaShelf.savedChapters().then((all) => setSaved(new Set(all.map(({ chapterUrl }) => chapterUrl)))).catch(() => { /* Then none is known. */ })
  }, [offline])
  return saved
}
