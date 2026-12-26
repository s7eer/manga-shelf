/**
 * Where the anime of a work stopped. What is known of it is kept (store.ts), and asked for when the page of the work or one of
 * its chapters is opened. Between a work and its entry at MangaUpdates stands AniList's number, and each step is only taken
 * when it is certain: the anime of another work would be worse than none. No Electron here.
 */
import { asksAniList, isRunning, readAnime, type Aired, type AnimeStop, type AnimeWork } from '../../shared/anime-stop'
import { KNOWN_WORKS } from '../../shared/calendar/known-works'
import { allNames, type CalendarWork } from '../../shared/calendar/work'
import { isWithin } from '../../shared/last-read'
import { nameKey } from '../../shared/title-key'
import type { AniList } from '../calendar/ask-anilist'
import { entryOf, findEntry } from '../calendar/ask-updates'
import type { PoliteAsker } from '../calendar/asker'
import type { CalendarStore } from '../calendar/store'
import type { KnownWorks } from '../feed/known-works'
import { isBeside } from '../feed/names'
import { LookupError } from '../lookup'
import { aboutWork, workNamed, workOf, type Lookup } from './ask-anilist'
import type { AnimeStore, StoredAnime } from './store'

const DAY = 86_400_000
/** What an entry says is good for so long; while its anime goes on, for a week; and that it says nothing, for two. */
const KEEPS = 30 * DAY, RUNNING_KEEPS = 7 * DAY, NONE_KEEPS = 14 * DAY
/** Which work a name means hardly ever changes. */
const NAME_KEEPS = 90 * DAY
/** After so many answers in a row that did not come nobody is asked for a while. */
const PATIENCE = 3, REST_MS = 10 * 60_000
/** Works that are asked about in one day. */
const MOST_A_DAY = 120
/** AniList takes one question every two seconds, and a page that was just opened takes its shape by what it answers: that question goes first. */
const LET_OTHERS_GO_MS = 500

/** Works whose chapters have other numbers on the web than in the volumes. Their entry speaks of the volumes, and a site can have either. */
const COUNTED_TWICE: ReadonlySet<number> = new Set([30535847369]) // One-Punch Man

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u, HAN = /\p{Script=Han}/u, HANGUL = /\p{Script=Hangul}/u

/** Does what the page says of the work contradict what was found under its name? Many works share one. */
export function isMeant({ title, names, kind, last }: AnimeWork, found: CalendarWork): boolean {
  const all = [title, ...names], has = (letters: RegExp): boolean => all.some((name) => letters.test(name)), { country, native, status, chapters } = found
  if ((kind === 'manhwa' || kind === 'manhua') && country === 'JP') return false
  if (status === 'FINISHED' && chapters !== null && last > chapters * 1.5 + 3) return false
  // Named in Korean and not in Japanese it comes from Korea. A page of a famous manga has both.
  if ((country === 'JP' && has(HANGUL) && !has(KANA) && !has(HAN)) || (country === 'KR' && has(KANA) && !has(HANGUL))) return false
  const letters = country === 'JP' ? KANA : country === 'KR' ? HANGUL : null
  if (!letters || !native || !letters.test(native) || !has(letters)) return true
  const known = allNames(found).map(nameKey).filter(Boolean)
  return all.filter((name) => letters.test(name)).map(nameKey).some((name) => known.some((one) => one.startsWith(name) || name.startsWith(one)))
}

/** A work that is linked to nothing goes by its name. What a site calls a manhwa is not the manga of that name. */
const keyOf = ({ title, kind }: AnimeWork): string => `${nameKey(title).slice(0, 200)}${kind === 'manhwa' || kind === 'manhua' ? ' strip' : ''}`

export interface AnimeStopsOptions {
  store: AnimeStore
  /** What the calendar has read of MangaUpdates. */
  calendar: Pick<CalendarStore, 'get'>
  asker: PoliteAsker
  aniList: AniList
  /** Looks for a name at AniList. */
  lookup: Lookup
  /** The table of known works that somebody has. Null = they have none, and AniList is asked by name. */
  table: () => Promise<Pick<KnownWorks, 'find'> | null>
  /** "Where the anime stopped" is on. */
  isOn: () => boolean
  /** "Look up new series online" is on. */
  allowed: () => boolean
  now?: () => number
  waitMs?: number
}

/** AniList's number and facts of a work that was found, and its anime where that was in the same answer. */
interface Found { work: CalendarWork; aired?: Aired }
interface Look {
  /** Absent = the work has to be found first. */
  number?: number
  known: StoredAnime | null
  /** What has to be asked for: all of it, or only what AniList has. */
  due: 'all' | 'aired' | null
}

export class AnimeStops {
  private readonly now: () => number
  private readonly asking = new Map<string, Promise<StoredAnime | null>>()
  private failed = 0
  private restsSince = 0
  private asked = { day: '', works: 0 }

  constructor(private readonly options: AnimeStopsOptions) {
    this.now = options.now ?? Date.now
  }

  private today(): string { return new Date(this.now()).toISOString().slice(0, 10) }

  /** Answers with what is kept at once, also when that is old: the new answer is there at the next visit, and nothing moves under somebody's eyes. */
  async of(work: AnimeWork): Promise<AnimeStop | null> {
    if (!this.options.isOn() || (!work.entry && !nameKey(work.title))) return null
    const look = this.look(work), { known } = look, stop = known && this.read(known)
    const asked = look.due && this.mayAsk() ? this.ask(work, look) : null
    // Without the word of AniList it may be wrong that an anime stops: that is worth the wait.
    if (!asked || (stop && !this.isHalf(known!))) return stop
    const fresh = await asked
    // Two pages can share a question without both meaning the work it found.
    if (fresh && !work.entry && !this.numberOf(work)) return null
    return fresh ? this.read(fresh) : stop
  }

  private read({ text, aired }: StoredAnime): AnimeStop | null {
    return text && readAnime(text, aired?.missing ? undefined : aired, this.today())
  }

  /* ---------- what is known ---------- */

  /** By AniList's number. The calendar reads the same entries for its own reasons: the newer one counts. */
  private known(number: number): StoredAnime | null {
    const own = this.options.store.get().works[number] ?? null, said = this.options.calendar.get().updates[number]
    if (!said?.entryAt || said.entryAt <= (own?.at ?? 0)) return own
    if (said.id === null) return { entry: null, text: null, at: said.entryAt }
    return said.anime === undefined ? own : { entry: said.id, text: COUNTED_TWICE.has(said.id) ? null : said.anime, at: said.entryAt, ...(own?.aired ? { aired: own.aired } : {}) }
  }

  /** AniList was not asked yet, and could say more than the text. */
  private isHalf({ text, aired }: StoredAnime): boolean {
    return !!text && !aired && asksAniList(text)
  }

  /** Undefined when a name needs looking up, null when it gives no match for this page. */
  private numberOf(work: AnimeWork): number | null | undefined {
    if (work.entry) return work.entry.id
    const name = this.options.store.get().names[keyOf(work)]
    if (!name || !isWithin(name.at, name.work ? NAME_KEEPS : NONE_KEEPS, this.now())) return undefined
    return name.work && isMeant(work, name.work) ? name.work.id : null
  }

  private look(work: AnimeWork): Look {
    const now = this.now(), number = this.numberOf(work)
    if (number === null) return { known: null, due: null }
    const known = number === undefined ? null : this.known(number)
    if (!known) return { number, known, due: 'all' }
    const { text, at, aired } = known, stop = this.read(known), keeps = !text || !stop ? NONE_KEEPS : isRunning(text, stop) ? RUNNING_KEEPS : KEEPS
    const askAgain = aired && !isWithin(aired.at, aired.missing ? NONE_KEEPS : keeps, now)
    return { number, known, due: !isWithin(at, keeps, now) ? 'all' : this.isHalf(known) || askAgain ? 'aired' : null }
  }

  /* ---------- asking ---------- */

  private mayAsk(): boolean {
    if (!this.options.allowed() || (this.restsSince && isWithin(this.restsSince, REST_MS, this.now()))) return false
    const day = this.today()
    if (this.asked.day !== day) this.asked = { day, works: 0 }
    return this.asked.works < MOST_A_DAY
  }

  /** The page of a work and its reader may both want to know: it is asked once. */
  private ask(work: AnimeWork, look: Look): Promise<StoredAnime | null> {
    const key = work.entry ? `id:${work.entry.id}` : keyOf(work)
    let job = this.asking.get(key)
    if (!job) this.asking.set(key, (job = this.askNow(work, look).finally(() => this.asking.delete(key))))
    return job
  }

  private async askNow(work: AnimeWork, { number, known, due }: Look): Promise<StoredAnime | null> {
    const { store, waitMs = LET_OTHERS_GO_MS } = this.options
    this.asked.works++
    if (waitMs) await new Promise((done) => { setTimeout(done, waitMs) })
    try {
      let id = number, said = known, aired: Aired | undefined
      if (due === 'all') {
        const found: Found | null = work.entry ? { work: workOf(work.entry) } : await this.find(work)
        if (!work.entry) store.get().names[keyOf(work)] = { work: found?.work ?? null, at: this.now() }
        id = found?.work.id
        aired = found?.aired
        said = found && (work.entry || isMeant(work, found.work)) ? await this.readText(found.work) : null
      }
      const whole = id && said ? await this.withAired(id, said, aired) : null
      if (id && whole) store.get().works[id] = whole
      store.save()
      return whole
    } catch (error) {
      this.noteFailure(error)
      return null
    }
  }

  private noteFailure(error: unknown): void {
    const code = error instanceof LookupError ? error.code : null
    if (!code) console.error('It could not be found out where an anime stopped', error)
    // Without a connection the next question costs nothing, and may be the first one that is answered again.
    if (code === 'cancelled' || code === 'offline' || ++this.failed < PATIENCE) return
    this.failed = 0
    this.restsSince = this.now()
  }

  /** Which work this is, for one that is linked to nothing: without asking where only one of the well known ones is called so. */
  private async find(work: AnimeWork): Promise<Found | null> {
    const { table, aniList, lookup } = this.options
    const names = isBeside(work.title) ? [] : work.names
    // Many sites call everything a manga: that does not tell two works of one name apart.
    const named = (await table())?.find(work.title, names, work.kind === 'manga' ? undefined : work.kind ?? undefined)
    const number = named?.all.length === 1 ? named.work.aniList : null
    const one = number ? await aboutWork(aniList, number, this.today()) : null
    if (one) return one
    const other = await workNamed(lookup, { ...work, names })
    return other ? { work: other } : null
  }

  /** What its entry at MangaUpdates says. */
  private async readText(work: CalendarWork): Promise<StoredAnime> {
    const { asker, calendar, store } = this.options
    const before = this.known(work.id), number = before?.entry ?? calendar.get().updates[work.id]?.id ?? KNOWN_WORKS[work.id]?.[0]
    const entry = number ? await entryOf(asker, number) : await findEntry(asker, work), aired = store.get().works[work.id]?.aired
    this.failed = 0
    return { entry: entry?.id ?? null, text: entry && !COUNTED_TWICE.has(entry.id) ? entry.anime : null, at: this.now(), ...(aired ? { aired } : {}) }
  }

  /** The same with what AniList has, where that can say more. It can be silent: then the text counts as it stands, and it is asked again at the next visit. */
  private async withAired(number: number, said: StoredAnime, aired?: Aired): Promise<StoredAnime> {
    if (!said.text || !asksAniList(said.text)) return said
    if (!aired && said.aired?.missing && isWithin(said.aired.at, NONE_KEEPS, this.now())) return said
    try {
      const shown = aired ?? (await aboutWork(this.options.aniList, number, this.today()))?.aired
      this.failed = 0
      return { ...said, aired: { ...(shown ?? { series: [], films: [], missing: true as const }), at: this.now() } }
    } catch (error) {
      this.noteFailure(error)
      return said
    }
  }
}
