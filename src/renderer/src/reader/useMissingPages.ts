import { useEffect, useState } from 'react'
import { hasBackend } from '../state/library'

/**
 * Did a page not come because its site does not have it any more? The window only sees that a picture failed, so the
 * site is asked for that one once more, and says so. Older works can lose all their pictures while their chapters stay
 * in the lists of the site: trying again never helps there.
 */
export function useMissingPages(chapterUrl: string, failed: string | undefined, attempt: number): boolean {
  const [missing, setMissing] = useState<string | null>(null)
  useEffect(() => {
    if (!failed || !hasBackend()) return
    let gone = false
    void window.mangaShelf.sourceImage(failed).then((reply) => {
      if (!gone) setMissing(!reply.ok && reply.error === 'not-found' ? chapterUrl : null)
    }).catch(() => {})
    return () => { gone = true }
  }, [chapterUrl, failed, attempt])
  return !!failed && missing === chapterUrl
}

/** "Page 3 did not load.", "10 pages are missing on the site." */
export function failedWords(pages: readonly number[], missing: boolean): string {
  const [one, many] = [pages.length === 1, `${pages.length} pages`]
  return `${one ? `Page ${pages[0]}` : many} ${missing ? `${one ? 'is' : 'are'} missing from the site` : 'did not load'}.`
}
