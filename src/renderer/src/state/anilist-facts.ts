/**
 * What AniList knows of a work that is on no shelf yet: its wide picture, its story, by whom and since when it is. It is asked by
 * name, once for each work, and not at all when "Look up new series online" is off. The main process keeps its answers for a week.
 */
import { useEffect, useRef, useState } from 'react'
import type { AniListMetadata } from '../../../shared/anilist'
import { sameWork } from '../home/key-art'
import { factsOf, searchable, type WorkFacts } from '../sites/work-about'

/** null = AniList does not know it. */
const known = new Map<string, WorkFacts | null>()
const asking = new Map<string, Promise<void>>()
const MOST = 200

async function ask(key: string, title: string, names: readonly string[]): Promise<void> {
  if ((await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline === false) return
  const found = await window.mangaShelf.lookupAniList({ title }).catch(() => null)
  // No answer is no answer: it is asked again the next time.
  if (!found?.ok) return
  const media = found.value.match ?? sameWork(names, found.value.candidates)
  const more = media ? media.more ?? await window.mangaShelf.getAniListMore([media.id]).then((answer) => (answer.ok ? answer.value[String(media.id)] : undefined), () => undefined) : undefined
  known.set(key, media ? factsOf({ ...media, more }) : null)
  if (known.size > MOST) known.delete(known.keys().next().value!)
}

/**
 * Undefined while something may still come, null where there is nothing. `names`: a site that answers later can bring the first one
 * AniList understands. `own`: what the library has of it already. `settled`: no more names will come.
 */
export function useAniListFacts(key: string, names: readonly string[], own: AniListMetadata | null | undefined, settled: boolean): WorkFacts | null | undefined {
  /** Whose answer has come. A new one every time, so that the page is drawn with it. */
  const [answer, setAnswer] = useState<{ key: string } | null>(null)
  const title = searchable(names), latest = useRef(names)
  latest.current = names
  useEffect(() => {
    if (!title || known.has(key) || own?.more) return
    let gone = false
    const job = asking.get(key) ?? ask(key, title, latest.current).finally(() => asking.delete(key))
    asking.set(key, job)
    void job.then(() => { if (!gone) setAnswer({ key }) })
    return () => { gone = true }
  }, [key, title, own])
  // What stands in for them is not taken away again while somebody is asked after all.
  const given = useRef(false)
  if (own?.more) return factsOf(own)
  const facts = known.get(key) ?? (answer?.key === key || known.has(key) || (!title && settled) || given.current ? null : undefined)
  given.current ||= facts === null
  return facts
}
