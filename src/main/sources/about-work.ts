/**
 * What the page of a work says about it: its story and its genres.
 *
 * Most sites write the story in a box whose name says so. Others only have it in the
 * data for search engines, or they break it off there ("... and nobody knows who...")
 * and have the whole of it in a box that is called something else.
 */
import { decodeHtmlEntities } from './base'
import { byTag, closest, countBelow, findAll, firstBelow, firstText, walk, type HtmlElement } from './html-tree'
import { workData } from './work-data'

/** So many letters of a link say what it is. */
const ENOUGH = 300

export const metaOf = (root: HtmlElement, name: string): string | null => {
  const meta = findAll(root, (element) => element.tag === 'meta' && (element.attrs.property === name || element.attrs.name === name))[0]
  return meta?.attrs.content?.trim() || null
}

/* ---------- genres ---------- */

const GENRE_LINK = /\/(?:[a-z]+-)?(?:genres?|tags?|categor(?:y|ies)|تصنيف[^/]*)\/|[?&](?:genres?|tags?|category)(?:\[\])?=/i
export const isGenre = (element: HtmlElement): boolean => element.tag === 'a' && GENRE_LINK.test(element.attrs.href ?? '')
export const isState = (word: string): boolean => /^(?:completed?|on-?going|مكتمل[ةه]?|مستمر[ةه]?)$/i.test(word)

/** "التصنيفات: دراما, نفسي": in a side column only a line that says so is about the work itself. */
const isLabelled = (link: HtmlElement): boolean => closest(link, (element) => /^(?:genres?|(?:ال)?تصنيف(?:ات)?)\s*[:：]/i.test(firstText(element, 40))) !== null

/** The work's own genres: the first small group of genre links after its name. Menus list every genre there is. */
export function ownGenres(root: HtmlElement): string[] {
  const heading = byTag(root, 'h1')[0]?.index ?? 0
  const linksBelow = countBelow(root, 'a')
  const groups = new Map<HtmlElement, HtmlElement[]>()
  for (const link of byTag(root, 'a')) {
    if (!isGenre(link)) continue
    if (closest(link, (element) => /^(?:nav|footer)$/.test(element.tag) || (/^(?:ul|ol|li)$/.test(element.tag) && /menu|nav/i.test(element.attrs.class ?? '')))) continue
    if (closest(link, (element) => element.tag === 'aside') && !isLabelled(link)) continue
    let holder = link.parent
    for (let depth = 0; holder?.parent && depth < 3 && linksBelow.get(holder) === 1; depth++) holder = holder.parent
    if (holder) groups.set(holder, [...(groups.get(holder) ?? []), link])
  }
  const small = [...groups].filter(([, links]) => links.length <= 20)
  // Tags say everything about a work ("Weak To Strong"): genres right beside its name go before them.
  const areGenres = ([, links]: [HtmlElement, HtmlElement[]]): boolean => links.every((link) => /\/genres?\//i.test(link.attrs.href ?? '')) && Math.abs(links[0].index - heading) < 60
  const own = small.find(([holder]) => /genres?-content/.test(holder.attrs.class ?? '')) ?? small.find(areGenres) ?? small.find(([, links]) => links[0].index > heading) ?? small[0]
  const words = (own?.[1] ?? []).map((link) => firstText(link, ENOUGH).replace(/^[#\s]+/, '').trim())
  return [...new Set(words)].filter((text) => text.length > 1 && text.length < 30 && !isState(text)).slice(0, 20)
}

/* ---------- the story ---------- */

const SHORTEST = 40
const LONGEST = 4000
/** The surest name first: "summary" alone is the whole head of the page in a very common theme (Madara). */
const BOXES = ['summary__content|manga-excerpt', 'synopsis|description|entry-content|story', 'summary'].map((words) => new RegExp(`(?:^|[\\s_-])(?:${words})(?:$|[\\s_-])`, 'i'))
const calledSo = (element: HtmlElement): string => `${element.attrs.class ?? ''} ${element.attrs.itemprop ?? ''} ${element.attrs.id ?? ''}`
/** With the heading, a form or the genres in it, a box is the head of the page. A link to another site is no genre: "elsewhere.com/category/the-work". */
const isNoStory = (home: string) => (element: HtmlElement): boolean => /^(?:h1|form|select)$/.test(element.tag) || (isGenre(element) && !leadsAway(element.attrs.href, home))
const leadsAway = (href: string | undefined, home: string): boolean => { const host = /^(?:https?:)?\/\/(?:www\.)?([^/?#]+)/i.exec(href ?? '')?.[1]; return !!host && !!home && host.toLowerCase() !== home }
/** What there is to press on is no story: "Subscribe", "Read later", "Follow". */
const isButton = ({ tag, attrs }: HtmlElement): boolean => tag === 'a' || tag === 'button' || attrs.role === 'button'

/** Some sites write their signs down twice: then "&#34;" is still to be read, and "<br/>" ends a line. "< Solo Leveling >" is no tag. */
const plain = (text: string): string => decodeHtmlEntities(text).replace(/<\/?(?:br|p|i|b|u|em|strong|span|div|a)(?:\s[^<>]*)?\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
  // The heading of the box, facts before it, the button that unfolds it, and lists that a site writes behind the story.
  .replace(/^(?:Authors?|Raws?|Translators?)\s*:.{0,1500}?\s(?:Descriptions?|Synopsis)\s*:?\s+/, '')
  .replace(/^(?:الملخص|نبذة عن (?:المانجا|المانهوا|العمل)|(?:Summary|Synopsis)(?=\s*:|\s+[A-Z"'“‘[(]))\s*:?\s+/, '').replace(/\s*(?:show more|read more|عرض المزيد|اقرأ المزيد|قراءة المزيد)$/i, '')
  .replace(/\s+(?:Tags|Alternative Names?): [^.]{0,400}$/, '')
const isLong = (text: string): boolean => text.length > SHORTEST && text.length < LONGEST

function withoutLead(text: string, title: string): string {
  const at = title && /^(?:A brief description of|قراءة|اقرأ)\s/i.test(text) ? text.slice(0, 60 + title.length).indexOf(title) + title.length : 0
  const end = at > title.length ? text.slice(at, at + 100).search(/[:.]\s/) : -1
  return end < 0 ? text : text.slice(at + end + 1).trim()
}

const BROKEN_OFF = /\s*(?:\.\.\.|…)$/
const INLINE = /^(?:span|b|i|u|em|strong|a|font)$/
const PARAGRAPHS = /^(?:p|br|span|b|i|u|em|strong|font)$/

/** The whole of a text that breaks off: the box on the page with its last words in it. */
function wholeOf(root: HtmlElement, short: string): string | null {
  const last = short.replace(BROKEN_OFF, '').slice(-60).replace(/^\S*\s/, '')
  if (last.length < 20) return null
  let holder: HtmlElement | null = null
  walk(root, (element) => {
    if (holder || /^(?:script|style|title|textarea)$/.test(element.tag)) return false
    if (element.children.some((child) => typeof child === 'string' && child.length >= last.length && plain(child).includes(last))) holder = element
  })
  // Its other paragraphs stand beside this one.
  let box = holder as HtmlElement | null
  while (box?.parent && (INLINE.test(box.tag) || box.parent.children.every((child) => typeof child === 'string' || PARAGRAPHS.test(child.tag)))) box = box.parent
  const text = box ? plain(firstText(box, LONGEST)) : ''
  return isLong(text) && text.length > last.length ? text : null
}

export function storyOf(root: HtmlElement, title: string, pageUrl = ''): string | null {
  const isHead = isNoStory(/^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(pageUrl)?.[1].toLowerCase() ?? '')
  const boxes = findAll(root, (element) => BOXES.some((name) => name.test(calledSo(element))))
  for (const name of BOXES) for (const box of boxes) {
    if (!name.test(calledSo(box)) || /^h[1-6]$/.test(box.tag) || firstBelow(box, isHead)) continue
    const text = withoutLead(plain(firstText(box, LONGEST)), title)
    if (isLong(text) && plain(firstText(box, LONGEST, isButton)).length > SHORTEST / 2) return text
  }
  const told = workData(root).flatMap(({ description }) => (typeof description === 'string' ? [withoutLead(plain(description), title)] : [])).find((text) => text.length > SHORTEST)
  const text = told ?? plain(metaOf(root, 'og:description') ?? metaOf(root, 'description') ?? '')
  return (BROKEN_OFF.test(text) ? wholeOf(root, text) : null) ?? (/\p{L}/u.test(text) ? text : null)
}
