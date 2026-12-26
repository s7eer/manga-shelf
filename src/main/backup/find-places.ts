/**
 * Finds the folders of a library on this PC. What is certain is found without a word: the same path, another drive
 * letter, the folder of the new Windows user, or a folder beside works that are here. For the rest somebody shows one
 * folder, and every work in it is found. A folder is known by its name and by the chapters in it, never by one of them.
 */
import { promises as fsp } from 'node:fs'
import { readChapterName } from '../../shared/chapter-name'
import { isEditionName } from '../../shared/editions'
import { SKIPPED_FOLDER } from '../chapter-folder'
import { drives } from '../drives'
import { alikeAtTheEnd, fromProfile, partsOf, pathOf, samePath, type Place } from './places'

export interface Disk {
  /** What lies in a folder; null when it is not there. */
  list(path: string): Promise<{ name: string; folder: boolean }[] | null>
  /** The drives with a letter that are there, as "D:\". */
  drives(): Promise<string[]>
}

export interface FindOptions {
  disk: Disk
  /** The folder of the Windows user. */
  home: string
  /** Folders of works that are in the library here. */
  near?: readonly string[]
  /** Places that are known already. */
  known?: ReadonlyMap<Place, string>
  /** A folder the person has shown. */
  search?: string
  /** Not longer than this (ms). What has not answered by then was not found. */
  patience?: number
}

const PATIENCE_MS = 15_000
const LETTERS_MS = 5000
/** The folders of so many works that are here are enough to go by. */
const MOST_HINTS = 40
/** How deep a shown folder is looked through, and how many folders at most: it can be a whole drive. */
const DEEPEST = 5
const MOST_FOLDERS = 6000
const AT_ONCE = 8
/** Nobody keeps manga in there, and there are a hundred thousand folders in it. */
const OF_WINDOWS = /^(?:windows|program files(?: \(x86\))?|programdata|appdata|node_modules|perflogs|recovery)$/i
/** "Volume 2", "Season 1", "001-050": says nothing without the folder around it. */
const ONLY_A_PART = /^(?:(?:vol(?:ume)?s?|season|part|chapters?|book|ch|v|s)[\s._-]*)?\d+(?:[\s._-]+\d+)?$/i

/** Everything about one look at the disk: no folder is read twice, and nothing waits longer than the patience. */
class Look {
  private readonly folders = new Map<string, Promise<Map<string, { name: string; folder: boolean }> | null>>()
  count = 0

  constructor(private readonly disk: Disk, readonly until: number) {}

  get isOver(): boolean {
    return Date.now() >= this.until
  }

  read(path: string): Promise<Map<string, { name: string; folder: boolean }> | null> {
    const key = path.toLowerCase()
    let answer = this.folders.get(key)
    if (!answer) {
      this.count++
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), Math.max(0, this.until - Date.now())) })
      answer = this.isOver ? Promise.resolve(null) : Promise.race([this.disk.list(path).catch(() => null), late])
        .then((list) => list && new Map(list.map((entry) => [entry.name.toLowerCase(), entry]))).finally(() => clearTimeout(timer))
      this.folders.set(key, answer)
    }
    return answer
  }

  /** Is this folder there? The one around it says so for all works in it. */
  async has(path: string): Promise<boolean> {
    const parts = partsOf(path)
    if (parts.length < 3) return await this.read(path) !== null
    const around = await this.read(pathOf(parts.slice(0, -1)))
    return around ? around.get(parts.at(-1)!.toLowerCase())?.folder === true : false
  }

  /** How many of the files of a place lie in this folder, 0 to 1; null when nobody knows what should. */
  async share({ files }: Place, folder: string): Promise<number | null> {
    if (!files.length) return null
    let there = 0
    for (const file of files) {
      const parts = partsOf(`${folder}\\${file}`)
      if ((await this.read(pathOf(parts.slice(0, -1))))?.has(parts.at(-1)!.toLowerCase())) there++
    }
    return there / files.length
  }
}

/** "One Punch Man 12.cbz", not "ch12.cbz". */
const saysItsWork = (file: string): boolean => !!readChapterName(file.slice(file.lastIndexOf('\\') + 1)).title

/** Does this folder hold what the place held? The better of two candidates has the higher number; 0 = it does not. */
async function fits(look: Look, place: Place, folder: string): Promise<number> {
  if (!await look.has(folder)) return 0
  const old = partsOf(place.path)
  const alike = alikeAtTheEnd(old, partsOf(folder))
  // Many a folder is called "Manga" or "Volume 2": there only the files can tell whose it is.
  const isVague = alike < 2 && (isEditionName(old.at(-1)!) || ONLY_A_PART.test(old.at(-1)!))
  const telling = isVague ? { ...place, files: place.files.filter(saysItsWork) } : place
  if (!alike || (isVague && !telling.files.length)) return 0
  const share = await look.share(telling, folder)
  const isIt = share === null ? alike > 1 : share >= 0.5 || (alike > 1 && share > 0)
  return isIt ? alike * 10 + (share ?? 0) : 0
}

export async function findPlaces(places: readonly Place[], { disk, home, near = [], known, search, patience = PATIENCE_MS }: FindOptions): Promise<Map<Place, string>> {
  const look = new Look(disk, Date.now() + patience)
  const found = new Map<Place, string>()
  /** Folders that belong to a place already: no two of them share one. */
  const taken = new Set<string>()
  const take = (place: Place, folder: string): void => { found.set(place, folder); taken.add(folder.toLowerCase()) }
  const missing = (): Place[] => places.filter((place) => !found.has(place))

  for (const [place, folder] of known ?? []) take(place, folder)
  for (const place of missing()) if (await look.has(place.path)) take(place, place.path)
  if (!missing().length) return found

  const letters = await disk.drives().catch(() => [])
  /** Folders that may hold works, or folders of works; those that were found add their own. */
  const hints: string[] = search ? [search] : []
  const addHint = (folder: string): void => { if (hints.length < MOST_HINTS && !hints.some((known) => samePath(known, folder))) hints.push(folder) }
  for (const folder of near) addHint(pathOf(partsOf(folder).slice(0, -1)))
  const hintFrom = (place: Place, folder: string): void => {
    const now = partsOf(folder)
    for (let depth = alikeAtTheEnd(partsOf(place.path), now); depth > 0; depth--) addHint(pathOf(now.slice(0, now.length - depth)))
  }

  for (const [place, folder] of found) if (!samePath(place.path, folder)) hintFrom(place, folder)

  const tryAll = async (): Promise<boolean> => {
    let any = false
    for (const place of missing()) {
      const parts = partsOf(place.path)
      const candidates = [
        ...hints.flatMap((hint) => [...Array.from({ length: parts.length - 1 }, (_, index) => pathOf([...partsOf(hint), ...parts.slice(index + 1)])), hint]),
        ...letters.map((letter) => pathOf([letter, ...parts.slice(1)])),
        ...(fromProfile(parts, home) ? [fromProfile(parts, home)!] : [])
      ]
      let best = { folder: '', worth: 0 }
      for (const folder of new Set(candidates)) {
        if (look.isOver) break
        if (taken.has(folder.toLowerCase())) continue
        const worth = await fits(look, place, folder)
        if (worth > best.worth) best = { folder, worth }
      }
      if (!best.worth) continue
      take(place, best.folder)
      hintFrom(place, best.folder)
      any = true
    }
    return any
  }
  while (missing().length && !look.isOver && await tryAll()) { /* What was found may lead to more. */ }

  if (search) {
    await walk(look, search, () => missing(), taken, (place, folder) => { take(place, folder); hintFrom(place, folder) })
    while (missing().length && !look.isOver && await tryAll()) { /* the same */ }
    // The person has shown exactly this folder, and nothing else is missing that it could be: then its name does not matter.
    if (!taken.has(search.toLowerCase())) {
      const alike: Place[] = []
      for (const place of missing()) if (!place.extra && place.files.length > 1 && (await look.share(place, search) ?? 0) >= 0.9) alike.push(place)
      if (alike.length === 1) take(alike[0], search)
    }
  }
  return found
}

/** Looks through a folder, the upper levels first, for folders with the names of places. */
async function walk(look: Look, from: string, missing: () => Place[], taken: ReadonlySet<string>, take: (place: Place, folder: string) => void): Promise<void> {
  let level = [from]
  const limit = look.count + MOST_FOLDERS
  for (let depth = 0; depth < DEEPEST && level.length; depth++) {
    const wanted = new Map<string, Place[]>()
    for (const place of missing()) { const name = partsOf(place.path).at(-1)!.toLowerCase(); wanted.set(name, [...(wanted.get(name) ?? []), place]) }
    if (![...wanted.values()].flat().some((place) => !place.extra)) return
    const best = new Map<Place, { folder: string; worth: number }>()
    const next: string[] = []
    for (let at = 0; at < level.length; at += AT_ONCE) {
      if (look.isOver || look.count > limit) break
      await Promise.all(level.slice(at, at + AT_ONCE).map(async (folder) => {
        for (const { name, folder: isFolder } of (await look.read(folder))?.values() ?? []) {
          if (!isFolder || SKIPPED_FOLDER.test(name) || OF_WINDOWS.test(name)) continue
          const path = pathOf([...partsOf(folder), name])
          next.push(path)
          for (const place of wanted.get(name.toLowerCase()) ?? []) {
            const worth = taken.has(path.toLowerCase()) ? 0 : await fits(look, place, path)
            if (worth > (best.get(place)?.worth ?? 0)) best.set(place, { folder: path, worth })
          }
        }
      }))
    }
    for (const [place, { folder }] of [...best].sort((a, b) => b[1].worth - a[1].worth)) if (!taken.has(folder.toLowerCase())) take(place, folder)
    level = next.filter((folder) => !taken.has(folder.toLowerCase()))
  }
}

/** The disk of this PC. A drive that does not answer is asked once for everybody (drives.ts). */
export const realDisk: Disk = {
  async list(path) {
    if (!await drives.isThere(path)) return null
    const entries = await fsp.readdir(path, { withFileTypes: true }).catch(() => null)
    return entries && Promise.all(entries.map(async (entry) => ({
      name: entry.name,
      // A link to a folder is one too: libraries are moved like that.
      folder: entry.isDirectory() || (entry.isSymbolicLink() && await fsp.stat(`${path}\\${entry.name}`).then((stat) => stat.isDirectory(), () => false))
    })))
  },
  async drives() {
    const letters = Array.from({ length: 24 }, (_, index) => `${String.fromCharCode(67 + index)}:\\`)
    const there: string[] = []
    // A letter that belongs to a computer which is switched off takes twenty seconds to say so.
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      Promise.all(letters.map(async (letter) => { if (await drives.isThere(letter)) there.push(letter) })),
      new Promise<void>((done) => { timer = setTimeout(done, LETTERS_MS) })
    ])
    clearTimeout(timer)
    return there.sort()
  }
}
