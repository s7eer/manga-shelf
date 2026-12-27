/** Which chapters have a translation: for the marks in the lists of chapters, and for what their menus offer. */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { LanguageId } from '../../../shared/languages/index'
import type { KeptKey, KeptTranslation } from '../../../shared/translation-file'
import type { Chapter } from '../../../shared/types'
import { novelTranslations } from '../novel/translated'
import { hasBackend } from '../state/library'
import { translationStore } from '../translate/store'
import { keyOf, type Work } from './compare'

export interface Marked extends KeptTranslation {
  key: KeptKey
  variant: string | null
}

/** A chapter in every list it stands in: on a site by its address, in the library by its work. */
export const markId = (work: Pick<Work, 'id' | 'web'>, chapter: Pick<Chapter, 'key' | 'file'>): string => (work.web ? chapter.file : `${work.id}|${chapter.key}`)

/** Everything under which this chapter can have a translation: each edition whose pages were counted, the one read last first. */
export function keysOf(work: Work, chapter: Chapter, language: LanguageId = translationStore.language()): { key: KeptKey; variant: string | null }[] {
  if (chapter.kind === 'text' || work.web) return [{ key: keyOf(work, chapter, null, chapter.pageCount, language), variant: null }]
  const last = work.preferredVariants?.[chapter.key]
  const editions = [{ name: null, pageCount: chapter.pageCount }, ...chapter.variants].sort((one, two) => Number(two.name === last) - Number(one.name === last))
  return editions.flatMap(({ name, pageCount }) => (pageCount ? [{ key: keyOf(work, chapter, name, pageCount, language), variant: name }] : []))
}

class TranslatedMarks {
  private known = new Map<string, Marked>()
  private listeners = new Set<() => void>()
  private changes = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  of = (id: string): Marked | undefined => this.known.get(id)
  /** Goes up when translations came or went: whoever shows a work looks again. */
  version = (): number => this.changes

  /** Looks which of these chapters have a translation; of several editions the one with the most of it. */
  async look(work: Work, chapters: readonly Chapter[] = work.chapters): Promise<Map<string, Marked>> {
    const language = translationStore.language()
    const asked = chapters.flatMap((chapter) => keysOf(work, chapter, language).map((entry) => ({ ...entry, id: markId(work, chapter) })))
    const kept = asked.length ? await window.mangaShelf.keptTranslations(asked.map(({ key }) => key)).catch(() => []) : []
    // Another language was chosen while the answer was on its way: these marks are of the language that was asked.
    if (translationStore.language() !== language) return new Map()
    const found = new Map<string, Marked>()
    kept.forEach((one, at) => {
      const { id, key, variant } = asked[at]
      const best = found.get(id)
      if (one && (!best || one.done / one.pages > best.done / best.pages)) found.set(id, { ...one, variant, key: key.kind === 'pages' ? { ...key, pageCount: one.pages } : key })
    })
    for (const { id } of asked) {
      const now = found.get(id)
      if (now) this.known.set(id, now)
      else this.known.delete(id)
    }
    this.tell()
    return found
  }

  /** Translations came or went. */
  changed(): void {
    this.changes++
    this.tell()
  }

  private tell(): void {
    for (const listener of this.listeners) listener()
  }
}

export const translatedMarks = new TranslatedMarks()

/** Page counts come in one after the other when a work is opened: they are waited for. */
const REST_MS = 250
const isTranslating = (): boolean => translationStore.busyElsewhere(undefined) || novelTranslations.busy()
const subscribeToBoth = (listener: () => void): (() => void) => {
  const [one, two] = [translationStore.subscribe(listener), novelTranslations.subscribe(listener)]
  return () => { one(); two() }
}

/** Keeps the marks of a work that is on the screen up to date, and draws again what shows them. */
export function useTranslatedMarks(work: Work | null): void {
  // A chapter goes on being translated after its reader was closed.
  const translating = useSyncExternalStore(subscribeToBoth, isTranslating)
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  const version = `${useSyncExternalStore(translatedMarks.subscribe, translatedMarks.version)} ${translating} ${language}`
  useSyncExternalStore(translatedMarks.subscribe, () => (work ? work.chapters.reduce((count, chapter) => count + (translatedMarks.of(markId(work, chapter)) ? 1 : 0), 0) : 0))
  /** Under what each chapter was looked for. A long work is counted for minutes, and only what is new is looked for. */
  const asked = useRef({ of: '', keys: new Map<string, string>() })
  useEffect(() => {
    if (!work || !hasBackend()) return
    const timer = window.setTimeout(() => {
      const of = `${work.rootPath} ${version}`
      if (asked.current.of !== of) asked.current = { of, keys: new Map() }
      const { keys } = asked.current
      const fresh = work.chapters.filter((chapter) => {
        const now = JSON.stringify(keysOf(work, chapter, language))
        return now !== '[]' && keys.get(chapter.key) !== now && !!keys.set(chapter.key, now)
      })
      if (fresh.length) void translatedMarks.look(work, fresh)
    }, REST_MS)
    return () => window.clearTimeout(timer)
  }, [work?.rootPath, work?.chapters, version]) // eslint-disable-line react-hooks/exhaustive-deps
}
