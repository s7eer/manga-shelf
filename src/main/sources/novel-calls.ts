/**
 * What stands in the text of a novel and is no part of it: where the translators can be found, requests for comments, the name of
 * the site, and who may not copy it. Who translated it stays: that is a credit, and no advert.
 */
import type { NovelBlock } from '../../shared/novel'
import { besidesNumber, lettersOf, plainLetters } from './novel-names'
import { withoutPause } from './novel-text'

const ADDRESS = /https?:\/\/|(?<![\w.])(?:t\.me|telegram\.(?:me|org)|discord\.(?:gg|com)|wattpad\.com|instagram\.com)\//
const TELEGRAM = /تي?لي?[جغقك]را?م|(?<!\p{L})(?:[وبف]?ال|لل)تي?لي(?!\p{L})|telegram/u
/** "قناة", also "قناتي" and "بقروب". */
const CHANNEL = /(?<!\p{L})[وبفل]?(?:ال)?(?:قناه|قناتي|[قج]روب(?:ي|ات)?)(?!\p{L})/u
const LINK = /(?<!\p{L})[وب]?(?:ال|هال)?(?:رابط|لينك|مجموعه)(?!\p{L})|(?<!\p{L})link(?!\p{L})/u
const CHAPTERS = /فصول|رواياتي|(?:ال|لل)روايات/
/** "The chapters come out there first": only beside an address or an account. */
const FIRST_THERE = /(?:تنزل|تلاقو|موجود).{0,25}فصول|فصول.{0,25}(?:تنزل|موجود|اول باول)/
const NETWORK = '(?:انستا?(?:[جغقك]رام)?|واتباد|ديسكورد|تويتر|باتريون|instagram|insta|wattpad|discord|twitter|patreon)'
/** "Insta: name_7", and "my accounts on Wattpad:" over a list of names. */
const ACCOUNT = new RegExp(`${NETWORK}[^:]{0,20}:\\s*@?[a-z0-9_.]{3,40}$`)
const ACCOUNTS = new RegExp(`حساب.{0,20}${NETWORK}\\s*:$`)
const HANDLE = /^[\p{L} ]{2,20}:\s*@?[a-z0-9_.]{3,40}$/u
const ASKS = /(?:لا تنس[وي]|ارجو|يرجي|اتمني|رجاء|ادعمو|شجعو).{0,60}(?:تعليق|تفاعل|النجمه|تصويت|فوت|لايك)|(?:تعليق|تفاعل|نجمه|لايك).{0,30}(?:يشجع|تشجع|تشجيع)/
const OF_THE_WORK = /فصل|فصول|روايه|ترجم|نشر|تشجيع|يشجعون|تشجعون/
const RIGHTS = /حقوق.{0,40}محفوظه|(?:يمنع|ممنوع|لا احلل|لا نحلل).{0,40}(?:نقل|نسخ|سرقه|اقتباس|نشر).{0,60}(?:ترجم|فصل|روايه|محتوي)/
/** What stands beside the name of a site. */
const BEFORE_SITE = '(?:موقع|مانجا|مانهوا|روايات|ترجمه|site|website)'
const BEHIND_SITE = '(?:manga|manhwa|comics?|scans?|toons?|novels?|translations?|moon|fly|world|land|hub|zone|مانجا|مانهوا|روايات)'
const READ_THERE = /موقع|اقرا|قراءه|ترجم|حصري|فصول|(?<!\p{L})(?:read|site|website|translated|chapters?)(?!\p{L})/u
const literally = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What a site is called: its name, in two languages as a rule ("Paper Moon — قمر الورق"), and its address. */
export const namesOfSite = (name: string, host: string): string[] => {
  const plain = host.replace(/^www\./, '').toLowerCase()
  return [plain, plain.replace(/\.[^.]+$/, ''), ...name.split(/\s[|–—-]\s/).map(plainLetters)].filter((word) => word.length > 3)
}

/** Does a line speak of its own site? A name of one word alone could be somebody's in a story. */
function speaksOf(names: readonly string[]): (line: string) => boolean {
  if (!names.length) return () => false
  const [host, label] = names
  const said = names.map((name) => (/\s/.test(name) || name === host || name === label ? literally(name) : `${literally(name)} ?${BEHIND_SITE}|${BEFORE_SITE} ${literally(name)}`))
  const pattern = new RegExp(`(?<!\\p{L})(?:${said.join('|')})(?!\\p{L})`, 'u')
  return (line) => pattern.test(line)
}

/** Longer than this is a paragraph of the story. */
const LINE = 320
/** Translators speak before the story begins and after it has ended. */
const TOP_LINES = 10
const END_LINES = 40

const wordsOf = (block: NovelBlock): string => ('t' in block && block.t.length <= LINE ? plainLetters(block.t) : '')
const speaksOfAddress = (line: string): boolean => TELEGRAM.test(line) || CHANNEL.test(line) || LINK.test(line) || FIRST_THERE.test(line)
const callsAway = (line: string): boolean =>
  ((TELEGRAM.test(line) || CHANNEL.test(line)) && CHAPTERS.test(line)) || (ASKS.test(line) && OF_THE_WORK.test(line)) || RIGHTS.test(line)

/**
 * The text without the lines that send its reader somewhere else: channels and
 * accounts of the translators, requests for comments, the site's name, and who may
 * not copy it. An address is never the story; words alone have to be clear, and
 * stand at an edge of the chapter: people in stories have telephones too. `site`:
 * what the site is called (namesOfSite). Some write that between the lines as well.
 */
export function withoutCalls(blocks: NovelBlock[], site: readonly string[] = []): NovelBlock[] {
  const lines = blocks.map(wordsOf)
  const isOfSite = speaksOf(site)
  const texts = blocks.flatMap((block, index) => ('t' in block ? [index] : []))
  const edges = [...texts.slice(0, TOP_LINES), ...texts.slice(-END_LINES)]
  const gone = new Set([...texts.filter((index) => ADDRESS.test(lines[index]) || (site.length > 0 && lines[index].includes(site[0]))), ...edges.filter((index) => ACCOUNT.test(lines[index]))])
  // What stands around an address or an account and speaks of it: "the next chapters are in my group:".
  for (const at of [...gone]) for (const step of [-1, 1]) {
    for (let near = at + step, left = 2; left > 0; near += step) {
      if (gone.has(near)) continue
      const line = lines[near]
      if (!line || !(speaksOfAddress(line) || (step < 0 && line.length < 100 && /[:↓👇]$/u.test(line)))) break
      gone.add(near)
      left--
    }
  }
  for (const index of texts) if (isOfSite(lines[index]) && READ_THERE.test(lines[index])) gone.add(index)
  for (const index of edges) {
    const line = lines[index]
    if (callsAway(line) || isOfSite(line)) gone.add(index)
    if (!ACCOUNTS.test(line) || !HANDLE.test(lines[index + 1] ?? '')) continue
    gone.add(index)
    for (let next = index + 1; HANDLE.test(lines[next] ?? ''); next++) gone.add(next)
  }
  if (!gone.size) return blocks
  const rest: NovelBlock[] = []
  blocks.forEach((block, index) => {
    if (!gone.has(index) && (block.k !== 'break' || (rest.length && rest[rest.length - 1].k !== 'break'))) rest.push(block)
  })
  while (rest[rest.length - 1]?.k === 'break') rest.pop()
  // Nothing else is there: then it is what the chapter says.
  return rest.length ? rest : blocks
}

/** Some translators set whole paragraphs as headings, for their looks. */
const HEADING = 90
const plainly = (block: NovelBlock): NovelBlock => (block.k === 'h' && block.t.length > HEADING ? { k: 'p', t: block.t } : block)

/** An opening that says what it is: a heading, not a paragraph. */
const OPENING = /^(?:ال)?(?:مقدمه|تمهيد|استهلال|افتتاحيه|خاتمه|prologue|epilogue)$/
/** Lines on top that can be the chapter's name once more. */
const NAMES_ON_TOP = 4
const LONGEST_NAME = 160
/** The original counts its chapters a little differently at times. */
const NEARLY = 10

/** The chapter's name is printed over the text already. The lines on top that say it again go; one that says more is its heading. */
export function underItsName(blocks: NovelBlock[], number: number | null, name: string): NovelBlock[] {
  let rest = blocks
  let heading: NovelBlock | null = null
  const known = new Set([lettersOf(name), lettersOf(besidesNumber(name, number) ?? '')].filter(Boolean))
  for (let count = 0; count < NAMES_ON_TOP; count++) {
    const first = rest[0]
    if (!first || !('t' in first) || first.t.length > LONGEST_NAME) break
    const said = besidesNumber(first.t, number)
    const letters = lettersOf(first.t)
    const bare = number !== null && /^\d{1,4}$/.test(letters) && Math.abs(Number(letters) - number) <= NEARLY
    if (said !== '' && !bare && !known.has(letters) && !(said && known.has(lettersOf(said)))) {
      if (heading || (first.k !== 'h' && !said && !OPENING.test(letters))) break
      heading = { k: 'h', t: first.t }
      known.add(letters)
      if (said) known.add(lettersOf(said))
    }
    rest = withoutPause(rest.slice(1))
  }
  if (!rest.length) return blocks
  return heading ? [heading, ...rest] : rest
}

/** The story of a chapter that is called `name`, from the blocks its page has. */
export const storyOnly = (blocks: NovelBlock[], number: number | null, name: string, site: readonly string[]): NovelBlock[] =>
  underItsName(withoutCalls(blocks.map(plainly), site), number, name)
