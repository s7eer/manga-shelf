import { useEffect, useState } from 'react'
import { endsLocked } from '../../../shared/chapter-order'
import type { Series } from '../../../shared/types'
import { hasBackend } from '../state/library'

/**
 * What stands under the last chapter there is. The library only holds chapters that can be read, so whether the site has
 * more of them and keeps them locked is asked there, once that last chapter is on the page. `last` is its address.
 */
export function useEnding({ web }: Pick<Series, 'web'>, last: string | null): string {
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    setLocked(false)
    if (!web || !last || !hasBackend()) return
    let gone = false
    window.mangaShelf.sourceManga(web.sourceId, web.url)
      .then((result) => { if (!gone && result.ok) setLocked(endsLocked(result.value.chapters, last)) })
      // Nobody answers: then it is the newest one as far as anybody knows.
      .catch(() => {})
    return () => { gone = true }
  }, [web?.sourceId, web?.url, last]) // eslint-disable-line react-hooks/exhaustive-deps
  return !web ? 'The end.' : locked ? 'The next chapter is locked on its site. It may open later.' : 'This is the newest chapter.'
}
