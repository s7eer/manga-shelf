/**
 * What the page of a work tells search engines about it (schema.org): its name, its
 * other names, its story. The same data has the site itself and its menus, which are
 * left out: "Paper Moon Manga" is the other name of a site and not of its works.
 */
import { byTag, type HtmlElement } from './html-tree'

const IS_WORK = /series|book|comic|manga|novel|creativework/i
const IS_PART = /episode|chapter|issue/i

export function workData(root: HtmlElement): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = []
  const look = (value: unknown, depth: number): void => {
    if (depth > 4 || typeof value !== 'object' || value === null) return
    if (Array.isArray(value)) return value.slice(0, 50).forEach((entry) => look(entry, depth + 1))
    const entry = value as Record<string, unknown>
    const type = [entry['@type']].flat().join(' ')
    if (IS_WORK.test(type) && !IS_PART.test(type)) found.push(entry)
    look(entry['@graph'], depth + 1)
    look(entry.mainEntity, depth + 1)
  }
  for (const script of byTag(root, 'script')) {
    if (!/ld\+json/i.test(script.attrs.type ?? '')) continue
    try { look(JSON.parse(String(script.children[0] ?? '')), 0) } catch { /* not what it says it is */ }
  }
  return found
}
