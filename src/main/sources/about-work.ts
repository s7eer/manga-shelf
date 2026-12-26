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

const GENRE_LINK = /\/(?:[a-z]+-)?(?:genres?|tags?|categor(?:y|ies)|تصنيف[^/]*)\/|[?&](?:[a-z]+_)?(?:genres?|tags?|category)(?:\[\])?=/i
export const isGenre = (element: HtmlElement): boolean => element.tag === 'a' && GENRE_LINK.test(element.attrs.href ?? '')
/** Some sites have the state of a work among its genres. */
export const isState = (word: string): boolean => /^(?:completed?|on-?going|مكتمل[ةه]?|مستمر[ةه]?)$/i.test(word)
const bareLetters = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** What is a genre of these words. "100%" is none, nor is the name of the site, which some hang on every work. */
export function genresAmong(words: readonly string[], pageUrl: string, most: number): string[] {
  const site = bareLetters(new URL(pageUrl).hostname.replace(/^www\./, '').replace(/\.[^.]+$/, ''))
  return [...new Set(words.map((word) => word.replace(/^[#\s]+/, '').trim()))]
    .filter((word) => word.length > 1 && word.length < 30 && /\p{L}/u.test(word) && !isState(word) && bareLetters(word) !== site).slice(0, most)
}

/** "التصنيفات: دراما, نفسي": in a side column only a line that says so is about the work itself. */
const isLabelled = (link: HtmlElement): boolean => closest(link, (element) => /^(?:genres?|(?:ال)?تصنيف(?:ات)?)\s*[:：]/i.test(firstText(element, 40))) !== null

/** The work's own genres: the first small group of genre links after its name. Menus list every genre there is. */
export function ownGenres(root: HtmlElement, pageUrl: string): string[] {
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
  return genresAmong((own?.[1] ?? []).map((link) => firstText(link, ENOUGH)), pageUrl, 20)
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
/** "Your rating", or a word for a fact beside the fact itself. */
const isFact = ({ attrs }: HtmlElement): boolean => /(?:^|[\s_-])(?:votes?|rating|summary-heading)(?:$|[\s_-])/i.test(attrs.class ?? '')
/** A row of the table of facts, or all of it: no story, however long the names in it are. */
const isTable = (box: HtmlElement): boolean => isFact(box) || firstBelow(box, isFact) !== null || !!box.parent?.children.some((child) => typeof child !== 'string' && isFact(child))
/** What there is to press on is no story: "Subscribe", "Read later", "Follow". */
const isButton = ({ tag, attrs }: HtmlElement): boolean => tag === 'a' || tag === 'button' || attrs.role === 'button'

/** Some sites write their signs down twice: then "&#34;" is still to be read, and "<br/>" ends a line. "< Solo Leveling >" is no tag. */
const plain = (text: string): string => decodeHtmlEntities(text).replace(/<\/?(?:br|p|i|b|u|em|strong|span|div|a)(?:\s[^<>]*)?\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
  // The heading of the box, facts before it, the button that unfolds it, and lists that a site writes behind the story.
  .replace(/^(?:Authors?|Raws?|Translators?)\s*:.{0,1500}?\s(?:Descriptions?|Synopsis)\s*:?\s+/, '')
  .replace(/^(?:الملخص|نبذة عن (?:المانجا|المانهوا|العمل)|(?:Summary|Synopsis)(?=\s*:|\s+[A-Z"'“‘[(]))\s*:?\s+/, '').replace(/\s*(?:show more|read more|عرض المزيد|اقرأ المزيد|قراءة المزيد|(?:[◀◂▸▶›»]|(?<=[.!?؟…"”])\s)\s*المزيد)$/i, '')
  .replace(/\s+(?:Tags|Alternative Names?): [^.]{0,400}$/, '')
const isLong = (text: string): boolean => text.length > SHORTEST && text.length < LONGEST

/** Some sites begin every story with a line about themselves: "A brief description of the manga X:", "قراءة مانجا X مترجمة بجميع الفصول اون لاين على الشوك." */
function withoutLead(text: string, title: string): string {
  const at = title && /^(?:A brief description of|قراءة|اقرأ)\s/i.test(text) ? text.slice(0, 60 + title.length).indexOf(title) + title.length : 0
  const end = at > title.length ? text.slice(at).search(/[:.](?:\s|$)/) : -1
  return end < 0 || end > 100 ? text : text.slice(at + end + 1).trim()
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

const STORY_LABEL = /^(?:description|synopsis|summary|story|القصة|الملخص|الوصف|نبذة(?: عن (?:القصة|العمل|المانجا|المانهوا|الرواية))?)\s*[:：]?$/i
/** `<strong>Description</strong><p>…</p>`: the text that stands right behind a word that says so. */
function behindLabel(root: HtmlElement, isHead: (element: HtmlElement) => boolean): string | null {
  for (const label of findAll(root, (element) => /^(?:strong|b|h[2-6]|dt|span|div|p)$/.test(element.tag) && element.children.length > 0 && element.children.every((child) => typeof child === 'string') && STORY_LABEL.test(firstText(element, 60)))) {
    const beside = label.parent?.children ?? []
    const next = beside.slice(beside.indexOf(label) + 1).find((child) => typeof child !== 'string' || child.trim() !== '')
    if (!next || typeof next === 'string' || !/^(?:p|div|dd|section|article|blockquote)$/.test(next.tag) || firstBelow(next, isHead)) continue
    const text = plain(firstText(next, LONGEST))
    if (isLong(text) && plain(firstText(next, LONGEST, isButton)).length > SHORTEST / 2) return text
  }
  return null
}

export function storyOf(root: HtmlElement, title: string, pageUrl = ''): string | null {
  const isHead = isNoStory(/^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(pageUrl)?.[1].toLowerCase() ?? '')
  const boxes = findAll(root, (element) => BOXES.some((name) => name.test(calledSo(element))))
  for (const name of BOXES) for (const box of boxes) {
    if (!name.test(calledSo(box)) || /^h[1-6]$/.test(box.tag) || firstBelow(box, isHead) || (name === BOXES.at(-1) && isTable(box))) continue
    const text = withoutLead(plain(firstText(box, LONGEST)), title)
    if (isLong(text) && plain(firstText(box, LONGEST, isButton)).length > SHORTEST / 2) return text
  }
  const behind = behindLabel(root, isHead)
  if (behind) return withoutLead(behind, title)
  const told = workData(root).flatMap(({ description }) => (typeof description === 'string' ? [withoutLead(plain(description), title)] : [])).find((text) => text.length > SHORTEST)
  const text = told ?? withoutLead(plain(metaOf(root, 'og:description') ?? metaOf(root, 'description') ?? ''), title)
  return (BROKEN_OFF.test(text) ? wholeOf(root, text) : null) ?? (/\p{L}/u.test(text) ? text : null)
}
