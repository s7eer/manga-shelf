/**
 * Keeps sexually explicit works out, and only those. The line is a work's purpose, not its
 * age mark: violent, dark or mature works (Berserk, Monster, Gantz) stay, so
 * "18+", "Adult", "Mature", "Ecchi" or "Seinen" never count here.
 *
 *  - data/blocked-titles.json holds short hashes of the names of works that are
 *    rated as pornography (THIRD_PARTY_NOTICES.txt says by whom), so whole
 *    listings are cleaned without asking anyone.
 *  - A work's own genres catch what the list does not know.
 */
import { createHash } from 'node:crypto'
import { nameKey } from '../shared/title-key'
import blockedTitles from './data/blocked-titles.json'

const HASH_LENGTH = 12
const hashes = new Set<string>()
for (let at = 0; at < blockedTitles.hashes.length; at += HASH_LENGTH) hashes.add(blockedTitles.hashes.slice(at, at + HASH_LENGTH))

const EXPLICIT_GENRE = /^(?:hentai|smut|porn(?:hwa|ographic|ography)?|erotica|adult webtoons?|uncensored|هنتاي|هينتاي|سمت|إباحي[ةه]?|اباحي[ةه]?|إباحية|جنسي[ةه]?)$/i
const EXPLICIT_NAME = /\b(?:hentai|pornhwa|porn|xxx|milf|futanari|uncensored)\b|هنتاي|إباحي|اباحي/i

export const isExplicitGenre = (genre: string): boolean => EXPLICIT_GENRE.test(genre.trim())

const placeOf = (sign: RegExp, text: string, from: number): number => { sign.lastIndex = from; return sign.exec(text)?.index ?? -1 }
/** Without what stands in brackets. One that is never closed belongs to the name, and so do all behind it. */
function outsideBrackets(title: string): string {
  let said = '', at = 0
  for (;;) {
    const open = placeOf(/[([{]/g, title, at), end = open < 0 ? -1 : placeOf(/[)\]}]/g, title, open + 1)
    if (end < 0) return said + title.slice(at)
    said += `${title.slice(at, open)} `
    at = end + 1
  }
}

/** Names of editions share the work's name: "Title (Uncensored)", "Title [18+]", "Title Raw". */
const plainName = (title: string): string => outsideBrackets(title).replace(/\b(?:raw|manhwa|manga|manhua|season \d+|s\d)\b/gi, ' ')

export function isExplicitTitle(title: string): boolean {
  if (EXPLICIT_NAME.test(title)) return true
  return [title, plainName(title)].some((name) => {
    const key = nameKey(name)
    return key.length >= 5 && hashes.has(createHash('sha256').update(key).digest('hex').slice(0, HASH_LENGTH))
  })
}

/** Fan-made erotica, on a site that rates its works. A published one with the same rating stays. */
const isEroticFanWork = ({ rating, genres = [] }: { rating?: string; genres?: string[] }): boolean => rating === 'erotica' && genres.some((genre) => /^d[oō]u?jinshi$/i.test(genre.trim()))

export const isExplicitWork = (work: { title: string; genres?: string[]; rating?: string }): boolean =>
  isExplicitTitle(work.title) || (work.genres ?? []).some(isExplicitGenre) || isEroticFanWork(work)

/** What a site says about itself. */
export const isExplicitSite = (html: string): boolean => {
  const head = html.slice(0, 60_000)
  const about = [/<title[^>]*>([^<]*)/i.exec(head)?.[1], /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i.exec(head)?.[1]].join(' ')
  return /RTA-5042-1996-1400-1577-RTA|<meta[^>]+name=["']rating["'][^>]+content=["'](?:adult|mature)/i.test(head) || /\b(?:hentai|pornhwa|porn|18\+ (?:manga|manhwa|webtoon)s?|adult (?:manga|manhwa|webtoon|comic)s?)\b|هنتاي|إباحي/i.test(about)
}
