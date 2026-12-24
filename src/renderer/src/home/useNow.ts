import { useEffect, useState } from 'react'

/** The time Home was drawn at. It moves on at midnight and when the window is looked at again, so that "yesterday" stays true. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') setNow(Date.now()) }
    const midnight = window.setTimeout(look, new Date(now).setHours(24, 0, 1, 0) - now)
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearTimeout(midnight)
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [now])
  return now
}
