/**
 * Keeps pornography out, and only that. The line is a work's purpose, not its
 * age mark: violent, dark or mature works (Berserk, Monster, Gantz) stay, so
 * "18+", "Adult", "Mature", "Ecchi" or "Seinen" never count here.
 *
 *  - data/porn-titles.json holds hashed names of works MangaDex rates
 *    "pornographic" (scripts/build-porn-list.mjs), so whole listings are
 *    cleaned without asking anyone.
 *  - A work's own genres catch what the list does not know.
 */
import { createHash } from 'node:crypto'
import pornTitles from './data/porn-titles.json'

const HASH_LENGTH = 12
const hashes = new Set<string>()
for (let at = 0; at < pornTitles.hashes.length; at += HASH_LENGTH) hashes.add(pornTitles.hashes.slice(at, at + HASH_LENGTH))

/** Must match nameKey() in scripts/build-porn-list.mjs. */
export const nameKey = (name: string): string => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const PORN_GENRE = /^(?:hentai|smut|porn(?:hwa|ographic|ography)?|erotica|adult webtoons?|uncensored|هنتاي|هينتاي|سمت|إباحي[ةه]?|اباحي[ةه]?|إباحية|جنسي[ةه]?)$/i
const PORN_NAME = /\b(?:hentai|pornhwa|porn|xxx|milf|futanari|uncensored)\b|هنتاي|إباحي|اباحي/i

export const isPornGenre = (genre: string): boolean => PORN_GENRE.test(genre.trim())

/** Names of editions share the work's name: "Title (Uncensored)", "Title [18+]", "Title Raw". */
const plainName = (title: string): string => title.replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\b(?:raw|manhwa|manga|manhua|season \d+|s\d)\b/gi, ' ')

export function isPornTitle(title: string): boolean {
  if (PORN_NAME.test(title)) return true
  return [title, plainName(title)].some((name) => {
    const key = nameKey(name)
    return key.length >= 5 && hashes.has(createHash('sha256').update(key).digest('hex').slice(0, HASH_LENGTH))
  })
}

export const isPornWork = (work: { title: string; genres?: string[] }): boolean =>
  isPornTitle(work.title) || (work.genres ?? []).some(isPornGenre)

/** What a site says about itself. */
export const isPornSite = (html: string): boolean => {
  const head = html.slice(0, 60_000)
  const about = [/<title[^>]*>([^<]*)/i.exec(head)?.[1], /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i.exec(head)?.[1]].join(' ')
  return /RTA-5042-1996-1400-1577-RTA|<meta[^>]+name=["']rating["'][^>]+content=["'](?:adult|mature)/i.test(head) || /\b(?:hentai|pornhwa|porn|18\+ (?:manga|manhwa|webtoon)s?|adult (?:manga|manhwa|webtoon|comic)s?)\b|هنتاي|إباحي/i.test(about)
}
