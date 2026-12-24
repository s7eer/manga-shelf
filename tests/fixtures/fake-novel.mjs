// How the fake Claude Code and the fake Codex translate a part of a novel: the story of the tests has its Arabic already.
// FAKE_NOVEL_SHORT names a file with a number in it: that many answers leave their last paragraph out.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ARABIC, ENGLISH } from '../e2e/novel-fixtures.mjs'

const { FAKE_NOVEL_SHORT: short, FAKE_NOVEL_LOG: log, FAKE_NOVEL_DELAY: delay = '500' } = process.env

const inArabic = (text) => {
  const known = ENGLISH.indexOf(text)
  if (known >= 0) return ARABIC[known]
  const [, n, chapter, rest] = /^This is paragraph (\d+) of chapter (\d+)\. (.*)$/s.exec(text) ?? []
  if (n) return `هذه هي الفقرة رقم ${n} من الفصل ${chapter}. ${inArabic(rest)}`
  const [, number] = /^Chapter (\d+): A Night Without Wind$/.exec(text) ?? []
  return number ? `الفصل ${number}: ليلة بلا ريح` : `بالعربية: ${text}`
}

/** The answer to a message about a novel, or null when the message is about pages. */
export async function answerNovel(message, args) {
  const [, count, list] = /Translate these (\d+) paragraphs into Arabic:\n(\[.*\])/.exec(message) ?? []
  if (!count) return null
  const asked = JSON.parse(list)
  const before = /do not send it back\.\n(\[.*\])/.exec(message)
  const names = /already used in it:\n(\{.*\})/.exec(message)
  if (log) appendFileSync(log, JSON.stringify({ paragraphs: asked.length, first: asked[0].text, before: before ? JSON.parse(before[1]) : [], names: names ? JSON.parse(names[1]) : {}, again: /Your last answer/.test(message), leaked: args.join('\n').includes(asked[0].text) }) + '\n')
  await new Promise((resolve) => setTimeout(resolve, Number(delay)))
  const cut = short && existsSync(short) ? Number(readFileSync(short, 'utf8')) : 0
  if (cut > 0) writeFileSync(short, String(cut - 1))
  const paragraphs = asked.slice(0, cut > 0 ? -1 : undefined).map(({ n, text }) => ({ n, arabic: inArabic(text) }))
  const whole = asked.map(({ text }) => text).join('\n')
  return { names: [['Salem', 'سالم'], ['Layan', 'ليان']].filter(([name]) => whole.includes(name)).map(([name, arabic]) => ({ name, arabic })), paragraphs }
}
