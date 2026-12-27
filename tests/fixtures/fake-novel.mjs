// How the fake Claude Code and the fake Codex translate a part of a novel: the story of the tests has its two languages already.
// FAKE_NOVEL_SHORT names a file with a number in it: that many answers leave their last paragraph out.
// FAKE_NOVEL_DELAY is how long an answer takes. Claude Code hands it over while it writes it, when it is asked to: so does the fake one.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ARABIC, ENGLISH } from './novel-story.mjs'

/** Pieces an answer comes in. */
const STEPS = 12
const { FAKE_NOVEL_SHORT: short, FAKE_NOVEL_LOG: log, FAKE_NOVEL_DELAY: delay = '500' } = process.env

const inArabic = (marked) => {
  // Words in italics come between <i> and </i>.
  const text = marked.replace(/<\/?i>/g, '')
  const known = ENGLISH.indexOf(text)
  if (known >= 0) return ARABIC[known]
  const [, n, chapter, rest] = /^This is paragraph (\d+) of chapter (\d+)\. (.*)$/s.exec(text) ?? []
  if (n) return `هذه هي الفقرة رقم ${n} من الفصل ${chapter}. ${inArabic(rest)}`
  const [, number] = /^Chapter (\d+): A Night Without Wind$/.exec(text) ?? []
  return number ? `الفصل ${number}: ليلة بلا ريح` : `بالعربية: ${text}`
}

const inEnglish = (marked) => {
  const text = marked.replace(/<\/?i>/g, '')
  const known = ARABIC.indexOf(text)
  if (known >= 0) return ENGLISH[known]
  const [, n, chapter, rest] = /^هذه هي الفقرة رقم (\d+) من الفصل (\d+)\. (.*)$/s.exec(text) ?? []
  if (n) return `This is paragraph ${n} of chapter ${chapter}. ${inEnglish(rest)}`
  const [, number] = /^الفصل (\d+): ليلة بلا ريح$/.exec(text) ?? []
  return number ? `Chapter ${number}: A Night Without Wind` : `In English: ${text}`
}

/** The answer to a message about a novel, or null when the message is about pages. */
export async function answerNovel(message, args) {
  const [, count, into, list] = /Translate these (\d+) paragraphs into (Arabic|English):\n(\[.*\])/.exec(message) ?? []
  if (!count) return null
  const key = into === 'English' ? 'english' : 'arabic'
  const asked = JSON.parse(list)
  const before = /do not send it back\.\n(\[.*\])/.exec(message)
  const names = /already used in it:\n(\{.*\})/.exec(message)
  if (log) appendFileSync(log, JSON.stringify({ paragraphs: asked.length, first: asked[0].text, before: before ? JSON.parse(before[1]) : [], names: names ? JSON.parse(names[1]) : {}, again: /Your last answer/.test(message), leaked: args.join('\n').includes(asked[0].text), into: key }) + '\n')
  const cut = short && existsSync(short) ? Number(readFileSync(short, 'utf8')) : 0
  if (cut > 0) writeFileSync(short, String(cut - 1))
  const paragraphs = asked.slice(0, cut > 0 ? -1 : undefined).map(({ n, text }) => ({ n, [key]: key === 'english' ? inEnglish(text) : inArabic(text) }))
  const whole = asked.map(({ text }) => text).join('\n')
  const people = [['Salem', 'سالم', 'm'], ['Layan', 'ليان', 'f']]
  const met = key === 'english'
    ? people.filter(([, from]) => whole.includes(from)).map(([to, from, gender]) => ({ name: from, [key]: to, gender }))
    : people.filter(([from]) => whole.includes(from)).map(([from, to, gender]) => ({ name: from, [key]: to, gender }))
  // Only a successful second answer brings this name.
  if (!cut && /Your last answer/.test(message)) met.push(key === 'english' ? { name: 'زيد', [key]: 'Zed', gender: 'm' } : { name: 'Zed', [key]: 'زيد', gender: 'm' })
  const answer = { paragraphs, names: met, teller: { name: '', gender: '-' } }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  if (!args.includes('--include-partial-messages')) { await wait(Number(delay)); return answer }
  const written = JSON.stringify(answer)
  const size = Math.ceil(written.length / STEPS)
  const say = (event) => console.log(JSON.stringify({ type: 'stream_event', event }))
  say({ type: 'message_start' })
  for (let step = 0; step < STEPS; step++) {
    await wait(Number(delay) / STEPS)
    say({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: written.slice(step * size, (step + 1) * size) } })
  }
  return answer
}
