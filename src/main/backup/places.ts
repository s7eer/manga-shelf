/**
 * The folders a library speaks of, and the library as it is when they lie elsewhere: another drive letter, another
 * Windows user, another PC. Pure rules; find-places.ts looks on the disk.
 */
import { win32 } from 'node:path'
import type { BackupFolder } from '../../shared/backup'
import { isLoose } from '../../shared/loose-files'
import { splitNovelFile } from '../../shared/novel'
import type { Chapter, Library, Progress, Series, Variant } from '../../shared/types'
import type { Disk } from './find-places'

/** A folder with chapters, as it was called on the PC the library is from. */
export interface Place {
  path: string
  /** Works with chapters in it, by id. */
  works: string[]
  /** Some of what lies in it, seen from it: this tells it from another folder of its name. */
  files: string[]
  /** Only other editions of chapters lie there: good to have, and nobody is asked for it. */
  extra?: true
}

/** Where each place is on this PC. One that is not in it was not found. */
export type Found = ReadonlyMap<Place, string>

/** So many files say whose folder it is. */
const TELLING = 24

/** The parts of a path; the first is the drive or the share. */
export function partsOf(path: string): string[] {
  const plain = win32.normalize(path)
  const { root } = win32.parse(plain)
  return [root, ...plain.slice(root.length).split('\\').filter(Boolean)]
}
export const pathOf = ([root, ...names]: readonly string[]): string => `${root}${names.join('\\')}`
const same = (one: string, two: string): boolean => one.toLowerCase() === two.toLowerCase()
export const samePath = (one: string, two: string): boolean => same(pathOf(partsOf(one)), pathOf(partsOf(two)))
const keyOf = (path: string): string => pathOf(partsOf(path)).toLowerCase()
/** What lies in a folder, by the folder's path. A drive ends with its own "\\". */
const within = (folder: string, name: string): string => `${folder}${folder.endsWith('\\') ? '' : '\\'}${name}`
/** The folder a file lies in, and what it is called there. */
function cut(path: string): [folder: string, name: string] {
  const at = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return [path.slice(0, at + 1), path.slice(at + 1)]
}

/** How many folders at the end of two paths have the same name. The drives do not count. */
export function alikeAtTheEnd(one: readonly string[], two: readonly string[]): number {
  let count = 0
  while (count < one.length - 1 && count < two.length - 1 && same(one[one.length - 1 - count], two[two.length - 1 - count])) count++
  return count
}

/** What is behind `folder` in a path; null when the path does not lead into it. An empty list is the folder itself. */
export function inside(folder: readonly string[], path: readonly string[]): string[] | null {
  return folder.length <= path.length && folder.every((part, index) => same(part, path[index])) ? path.slice(folder.length) : null
}

const spread = (files: string[]): string[] => (files.length <= TELLING ? files : Array.from({ length: TELLING }, (_, index) => files[Math.floor((index * files.length) / TELLING)]))

export function placesIn(library: Pick<Library, 'series'>): Place[] {
  const places = new Map<string, { path: string; works: Set<string>; files: Map<string, Set<string>>; extra: boolean }>()
  const note = (work: string, path: string, file: string | null, extra: boolean): void => {
    const place = places.get(keyOf(path)) ?? { path: pathOf(partsOf(path)), works: new Set(), files: new Map(), extra: true }
    places.set(keyOf(path), place)
    place.works.add(work)
    place.extra &&= extra
    if (file) place.files.set(work, (place.files.get(work) ?? new Set()).add(file))
  }
  for (const series of library.series) {
    const root = series.web || isLoose(series) ? null : partsOf(series.rootPath)
    /** Its own folder, and the others that belong to it. */
    const homes = [...(root ? [series.rootPath] : []), ...(series.folders ?? [])]
    for (const home of homes) note(series.id, home, null, false)
    /** Files by the folder they lie in: a work has hundreds of chapters, and few folders. */
    const folders = new Map<string, { names: string[]; extra: boolean }>()
    const noteFile = (path: string, extra: boolean): void => {
      const [folder, name] = cut(path)
      const known = folders.get(folder) ?? { names: [], extra: true }
      folders.set(folder, known)
      known.names.push(name)
      known.extra &&= extra
    }
    const own: string[] = []
    const editions: string[] = []
    for (const chapter of series.chapters) {
      if (chapter.absolutePath) noteFile(chapter.absolutePath, false)
      else if (!series.web) own.push(chapter.kind === 'text' ? splitNovelFile(chapter.file)?.name ?? chapter.file : chapter.file)
      for (const { absolutePath } of chapter.variants) if (absolutePath) editions.push(absolutePath)
    }
    for (const name of spread([...new Set(own)])) note(series.id, series.rootPath, name, false)
    for (const path of editions) noteFile(path, true)
    for (const [folder, { names, extra }] of folders) {
      const home = homes.find((path) => inside(partsOf(path), partsOf(folder)))
      const rest = home && inside(partsOf(home), partsOf(folder))
      // The folder of a work that is a single chapter is that chapter itself.
      const isRoot = root && !rest && names.length === 1 && samePath(within(folder, names[0]), series.rootPath)
      if (isRoot) continue
      if (!rest) for (const name of spread(names)) note(series.id, folder, name, extra)
      else if (!extra) for (const name of spread(names)) note(series.id, home!, [...rest, name].join('\\'), false)
    }
    for (const { path } of series.editions ?? []) if (!(root && inside(root, partsOf(path)))) note(series.id, path, null, true)
  }
  return [...places.values()].map(({ path, works, files, extra }) => ({
    path, works: [...works], files: spread([...new Set([...files.values()].flatMap((names) => spread([...names])))]), ...(extra ? { extra: true as const } : {})
  }))
}

/** Is the folder of a work among those that were not found? One made of single files is lost when none of its folders is here. */
export function mainPlacesLost(library: Pick<Library, 'series'>, places: readonly Place[], found: Found): Set<string> {
  const here = (series: Series): boolean => places.some((place) => found.has(place) && !place.extra && place.works.includes(series.id) && (isLoose(series) || samePath(place.path, series.rootPath)))
  return new Set(library.series.filter((series) => !series.web && !here(series)).map(({ id }) => id))
}

/**
 * What a person is told of the folders: those that lie elsewhere now, and those that were not found. Works that lie side
 * by side are one line, under the folder around them.
 */
export function foldersToShow(library: Pick<Library, 'series'>, places: readonly Place[], found: Found): BackupFolder[] {
  const titles = new Map(library.series.map(({ id, title }) => [id, title]))
  const lines = new Map<string, { places: Place[]; here: string | null }>()
  for (const place of places) {
    const here = found.get(place) ?? null
    if (place.extra || (here && samePath(here, place.path))) continue
    const [old, now] = [partsOf(place.path), here ? partsOf(here) : null]
    const beside = old.length > 2 && (!now || same(old.at(-1)!, now.at(-1)!))
    const line = beside ? `${pathOf(old.slice(0, -1))}|${now && pathOf(now.slice(0, -1))}`.toLowerCase() : place.path
    lines.set(line, { places: [...(lines.get(line)?.places ?? []), place], here })
  }
  return [...lines.values()].map(({ places: together, here }) => {
    const above = (path: string): string => (together.length > 1 ? pathOf(partsOf(path).slice(0, -1)) : path)
    return { path: above(together[0].path), works: [...new Set(together.flatMap(({ works }) => works.map((id) => titles.get(id) ?? id)))], here: here && above(here) }
  })
}

/** Changes every path of a library into the one it has here. */
export class Settler {
  /** Places that were found, by their old path. */
  private readonly places = new Map<string, string>()
  /** Folders around them that lie elsewhere together with them. */
  private readonly around = new Map<string, string>()
  /** Old folder → new folder, for the few folders all files lie in. */
  private readonly folders = new Map<string, { key: string; here: string | null }>()
  /** Pieces of an old path and of a new one that differ, for folders beside those that were found. */
  private readonly bases: { from: string[]; to: string[] }[] = []

  constructor(places: readonly Place[], found: Found) {
    const votes = new Map<string, Map<string, number>>()
    for (const place of places) {
      const here = found.get(place)
      if (!here) continue
      const [from, to] = [partsOf(place.path), partsOf(here)]
      const alike = alikeAtTheEnd(from, to)
      this.places.set(keyOf(place.path), pathOf(to))
      this.bases.push({ from: from.slice(0, from.length - alike), to: to.slice(0, to.length - alike) })
      // Most of the works in a folder have to agree on where it is, and one that is where it was counts a little more.
      for (let depth = 1; depth <= alike; depth++) {
        const [old, now] = [pathOf(from.slice(0, from.length - depth)), pathOf(to.slice(0, to.length - depth))]
        const said = votes.get(old.toLowerCase()) ?? new Map<string, number>()
        votes.set(old.toLowerCase(), said)
        said.set(now, (said.get(now) ?? 0) + (same(old, now) ? 1.5 : 1))
      }
    }
    for (const [old, said] of votes) this.around.set(old, [...said].sort((a, b) => b[1] - a[1])[0][0])
  }

  /** The nearest place this folder lies in, or is. */
  private inside(folder: string): string | null {
    const parts = partsOf(folder)
    for (let depth = parts.length; depth > 0; depth--) {
      const here = this.places.get(pathOf(parts.slice(0, depth)).toLowerCase())
      if (here !== undefined) return pathOf([...partsOf(here), ...parts.slice(depth)])
    }
    return null
  }

  /** Where a file or folder is now; null when nothing that was found says so. */
  to(path: string): string | null {
    const [folder, name] = cut(path.replace(/[\\/]+$/, ''))
    if (!folder || !name) return this.inside(path) ?? this.around.get(keyOf(path)) ?? null
    let known = this.folders.get(folder)
    if (!known) this.folders.set(folder, known = { key: keyOf(folder), here: this.inside(folder) })
    const key = within(known.key, name.toLowerCase())
    return this.places.get(key) ?? (known.here === null ? this.around.get(key) ?? null : within(known.here, name))
  }

  private file<T extends Pick<Variant, 'absolutePath'>>(item: T): T {
    const path = item.absolutePath && this.to(item.absolutePath)
    return path && path !== item.absolutePath ? { ...item, absolutePath: path } : item
  }

  private chapters(chapters: Chapter[]): Chapter[] {
    let changed = false
    const next = chapters.map((chapter) => {
      const own = this.file(chapter)
      const variants = own.variants.map((variant) => this.file(variant))
      const settled = variants.some((variant, index) => variant !== own.variants[index]) ? { ...own, variants } : own
      changed ||= settled !== chapter
      return settled
    })
    return changed ? next : chapters
  }

  /** Files of this edition are not here, although the work is: then its own pages are opened, and not a message. (The chapter as the backup has it.) */
  private isAway({ variants }: Chapter, name: string): boolean {
    const path = variants.find((variant) => variant.name === name)?.absolutePath
    return !!path && this.to(path) === null
  }

  /** The work with the paths it has here, and nothing else of it changed. */
  moved(series: Series): Series {
    const root = series.web ? series.rootPath : this.to(series.rootPath)
    const chapters = this.chapters(series.chapters)
    const away = series.away && this.chapters(series.away)
    const folder = series.downloadSource && this.to(series.downloadSource.folder)
    const editions = series.editions?.map((edition) => { const path = this.to(edition.path); return path && path !== edition.path ? { ...edition, path } : edition })
    const folders = series.folders?.map((path) => this.to(path) ?? path)
    const change: Partial<Series> = {
      ...(root !== null && root !== series.rootPath ? { rootPath: root } : {}),
      ...(chapters !== series.chapters ? { chapters } : {}),
      ...(away !== series.away ? { away } : {}),
      ...(folder && folder !== series.downloadSource!.folder ? { downloadSource: { ...series.downloadSource!, folder } } : {}),
      ...(editions?.some((edition, index) => edition !== series.editions![index]) ? { editions } : {}),
      ...(folders?.some((path, index) => path !== series.folders![index]) ? { folders } : {})
    }
    return Object.keys(change).length ? { ...series, ...change } : series
  }

  private series(series: Series): Series {
    const moved = this.moved(series)
    if (!series.preferredVariants || (!series.web && this.to(series.rootPath) === null)) return moved
    const byKey = new Map(series.chapters.map((chapter) => [chapter.key, chapter]))
    const preferred = Object.entries(series.preferredVariants)
    const kept = preferred.filter(([key, name]) => { const chapter = byKey.get(key); return !chapter || !this.isAway(chapter, name) })
    return kept.length < preferred.length ? { ...moved, preferredVariants: Object.fromEntries(kept) } : moved
  }

  library(library: Library): Library {
    const works = new Map(library.series.map((series) => [series.id, series]))
    const settled = <Spot extends Pick<Progress, 'chapterKey' | 'variant'>>(id: string, spot: Spot): Spot => {
      const work = spot.variant === null ? undefined : works.get(id)
      const chapter = work && (work.web || this.to(work.rootPath) !== null) ? work.chapters.find(({ key }) => key === spot.chapterKey) : undefined
      return chapter && this.isAway(chapter, spot.variant!) ? { ...spot, variant: null } : spot
    }
    const progress = Object.fromEntries(Object.entries<Progress & { other?: Omit<Progress, 'updatedAt'> }>(library.progress)
      .map(([id, place]) => [id, place.other ? { ...settled(id, place), other: settled(id, place.other) } : settled(id, place)]))
    return { ...library, series: library.series.map((series) => this.series(series)), progress }
  }

  /** Files of the library (as the backup has it) that lie in no folder of this PC. */
  gone(library: Pick<Library, 'series'>): Set<string> {
    const paths = library.series.flatMap(({ chapters, away = [] }) => [...chapters, ...away].flatMap((chapter) => [chapter, ...chapter.variants].flatMap(({ absolutePath }) => absolutePath ?? [])))
    return new Set(paths.filter((path) => this.to(path) === null))
  }

  /** A folder of the settings, where it is on this PC. Null when it is not there: only what is certain is taken over. */
  async folder(path: string, disk: Pick<Disk, 'list'>, home?: string): Promise<string | null> {
    const parts = partsOf(path)
    const old = pathOf(parts)
    const known = this.to(path)
    if (known && !same(known, old)) return known
    const candidates = [old]
    for (const { from, to } of this.bases) {
      const rest = inside(from, parts)
      if (rest) candidates.push(pathOf([...to, ...rest]))
    }
    const own = home ? fromProfile(parts, home) : null
    if (own) candidates.push(own)
    for (const candidate of new Set(candidates)) if (await disk.list(candidate) !== null) return candidate
    return null
  }
}

/** "C:\Users\name\Downloads" is the Downloads of whoever sits here now. */
export function fromProfile(parts: readonly string[], home: string): string | null {
  return parts.length > 3 && /^[a-z]:\\$/i.test(parts[0]) && same(parts[1], 'Users') ? pathOf([...partsOf(home), ...parts.slice(3)]) : null
}
