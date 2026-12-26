/** What the page asks MangaUpdates, for the few works nobody else knows: what kind of work goes by this name, and whether it is for adults. */
import type { WorkKind } from '../../shared/kinds'
import { nameKey } from '../../shared/title-key'
import { UPDATES_HOST } from '../calendar/ask-updates'
import type { PoliteAsker } from '../calendar/asker'
import { LookupError } from '../lookup'
import type { UpdatesFacts } from './arrange'
import { plainName } from './names'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const ADULT = /^(?:hentai|smut|adult)$/i

const kindOf = (type: string): WorkKind => (/manhwa/i.test(type) ? 'manhwa' : /manhua/i.test(type) ? 'manhua' : /^(?:manga|doujinshi)$/i.test(type) ? 'manga' : 'comic')

/** The answer read. It always finds something: only what bears the very name counts. Null = nothing does. */
export function readFound(body: unknown, title: string, kind: WorkKind | null): UpdatesFacts | null {
  const wanted = new Set([title, plainName(title)].map(nameKey).filter(Boolean))
  const found = (isObject(body) && Array.isArray(body.results) ? body.results : []).flatMap((one) => {
    const record = isObject(one) && isObject(one.record) ? one.record : null
    if (!record || /novel|artbook/i.test(text(record.type)) || ![text(one.hit_title), text(record.title)].some((name) => wanted.has(nameKey(name)))) return []
    const genres = (Array.isArray(record.genres) ? record.genres : []).map((genre) => (isObject(genre) ? text(genre.genre) : ''))
    return [{ kind: kindOf(text(record.type)), adult: genres.some((genre) => ADULT.test(genre)) }]
  })
  const same = kind ? found.filter((one) => one.kind === kind) : found
  if (!same.length) return null
  // A name alone never condemns a work: another one that bears it is harmless.
  return { kind: same[0].kind, adult: same.every((one) => one.adult) }
}

export async function askUpdates(asker: Pick<PoliteAsker, 'ask'>, title: string, kind: WorkKind | null): Promise<UpdatesFacts | null> {
  const { status, text: answer } = await asker.ask(`https://${UPDATES_HOST}/v1/series/search`, { search: plainName(title).slice(0, 150) || title.slice(0, 150), perpage: 6 })
  if (status !== 200) throw new LookupError('server')
  let body: unknown
  try { body = JSON.parse(answer) } catch { throw new LookupError('server') }
  if (!isObject(body) || !Array.isArray(body.results)) throw new LookupError('server')
  return readFound(body, title, kind)
}
