import { useEffect, useRef, useState } from 'react'
import { endsTooSoon, whenChanged } from '../pdf/pictures'

/** How a page is shown when the browser cannot show its file: on one canvas, or in pieces when only its end is missing. */
export type Drawn = 'sheet' | 'pieces'

export interface FilePicture {
  /** Another one when another file lies there. */
  address: string
  /** Null while the browser shows the file itself. */
  drawn: Drawn | null
  onLoad(): void
  onError(): void
  /** The canvas in its place found the file whole. */
  onMended(): void
}

/**
 * A picture that is shown straight from its file, in the strip. When that file ends too soon, the browser shows it as far
 * as it goes, or nothing at all when it is a WebP; when the file is another one later, it is shown anew.
 */
export function useFilePicture(url: string | undefined, retryToken: number): FilePicture {
  const [attempt, setAttempt] = useState(0)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  useEffect(() => setDrawn(null), [retryToken])
  const stop = useRef<(() => void) | null>(null)
  const over = useRef(false)
  useEffect(() => {
    over.current = false
    return () => { over.current = true; stop.current?.() }
  }, [url])
  // The browser keeps what an address gave: the part behind # makes it another one, and is not sent.
  const addressOf = (count: number): string => `${url}${count ? `#${count}` : ''}`
  /** Loaded before it takes the place of what is shown, so that nothing blinks. */
  const showAnew = () => {
    const image = new Image()
    image.onload = image.onerror = () => {
      if (over.current) return
      setAttempt(attempt + 1)
      setDrawn(null)
    }
    image.src = addressOf(attempt + 1)
  }
  return {
    address: addressOf(attempt),
    drawn,
    onLoad() {
      if (!url) return
      void endsTooSoon(url).then((file) => {
        if (!file || over.current) return
        if (file.kind === 'webp') setDrawn('pieces')
        else {
          stop.current?.()
          stop.current = whenChanged(file, showAnew)
        }
      })
    },
    onError: () => setDrawn('sheet'),
    onMended: showAnew
  }
}
