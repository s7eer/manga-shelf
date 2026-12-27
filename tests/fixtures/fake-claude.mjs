// Stands in for Claude Code in tests: `auth status` and one translation answer, without any network.
// When it is asked to, the real one hands its answer over while it writes it, page by page, and so does this one.
// FAKE_CLAUDE_MEND names a file with what it says when one bubble is to be mended: { ms, items: [{ box, arabic }] }, with boxes as shares of the
// box of the bad line. The piece of the page it was sent is laid beside it as last-piece.jpg.
// In the file of FAKE_CLAUDE_STORY `items` can hold the lines of each page of a request, with boxes as shares of the page, or `strip` those of one
// long page that is sent in parts.
// FAKE_CLAUDE_KEEP names a folder: the pictures of the last request of pages are laid into it as sent-1.jpg, sent-2.jpg ...
// FAKE_CLAUDE_PAGE_MS is how long a page takes. FAKE_CLAUDE_STORY names a file with { line, names } in it: what it says from then on.
// What it says is in the language of the schema it is given, under the key of that language: arabic or english.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { answerNovel } from './fake-novel.mjs'
const { FAKE_CLAUDE_SIGNED_OUT: signedOut, FAKE_CLAUDE_LIMIT: limit, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_LINE = 'مرحبا بك في الصفحة', FAKE_CLAUDE_PAGE_MS: pageMs, FAKE_CLAUDE_STORY: story, FAKE_CLAUDE_MEND: mend, FAKE_CLAUDE_KEEP: keep } = process.env
/** Where its one line of a page stands, from the top. */
const from = Number(process.env.FAKE_CLAUDE_TOP ?? 0.3)
const args = process.argv.slice(2)
const say = (event) => console.log(JSON.stringify(event))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
if (args[0] === 'auth') {
  say({ loggedIn: !(signedOut && existsSync(signedOut)) })
} else {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const { content } = JSON.parse(input).message
  const images = content.filter((part) => part.type === 'image')
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1])
  const asks = schema.required
  const key = JSON.stringify(schema).includes('"english"') ? 'english' : 'arabic'
  const isLimit = () => limit && existsSync(limit)
  const end = (answer) => say(isLimit() ? { type: 'result', is_error: true, result: 'Usage limit reached' } : { type: 'result', is_error: false, structured_output: answer })
  const novel = images.length ? null : await answerNovel(content.at(-1).text, args)
  if (novel) {
    end(novel)
    process.exit(0)
  }
  const isHeard = args.includes('--include-partial-messages')
  if (log) appendFileSync(log, JSON.stringify({ images: images.length, last: content.at(-1).text, key: process.env.ANTHROPIC_API_KEY ?? null, isHeard, asks, into: key }) + '\n')
  const [, place] = /^Mend one bubble[^]*?The bad line stood at (\[[^\]]+\])/.exec(content.at(-1).text) ?? []
  if (place) {
    const { ms = 700, items = [] } = JSON.parse(readFileSync(mend, 'utf8')), [l, t, r, b] = JSON.parse(place)
    const written = (entry) => entry[key] ?? entry.arabic ?? entry.english ?? ''
    writeFileSync(join(dirname(mend), 'last-piece.jpg'), Buffer.from(images[0].source.data, 'base64'))
    await wait(ms)
    if (signedOut && existsSync(signedOut)) { say({ type: 'result', is_error: true, result: 'Not logged in. Please run /login' }); process.exit(0) }
    end({ names: [], pages: [{ page: 1, items: items.map((entry) => ({ box: [l + entry.box[0] * (r - l), t + entry.box[1] * (b - t), l + entry.box[2] * (r - l), t + entry.box[3] * (b - t)].map(Math.round), [key]: written(entry) })) }] })
    process.exit(0)
  }
  if (keep) images.forEach((image, index) => writeFileSync(join(keep, `sent-${index + 1}.jpg`), Buffer.from(image.source.data, 'base64')))
  const { items, strip, line: storyLine, names: storyNames } = story && existsSync(story) ? JSON.parse(readFileSync(story, 'utf8')) : {}
  const line = storyLine ?? (key === 'english' ? process.env.FAKE_CLAUDE_LINE_EN ?? 'Hello from the page' : FAKE_CLAUDE_LINE)
  const names = (storyNames ?? (key === 'english' ? [{ name: 'Tokio', english: 'Tokio', gender: 'm' }] : [{ name: 'Tokio', arabic: 'توكيو', gender: 'm' }]))
    .map((entry) => ({ name: entry.name, [key]: entry[key] ?? entry.arabic ?? entry.english ?? entry.written ?? entry.name, ...(entry.gender ? { gender: entry.gender } : {}) }))
  const written = (entry) => entry[key] ?? entry.arabic ?? entry.english ?? ''
  const sizes = content.filter((part) => /^Page \d/.test(part.text ?? '')).map((part) => part.text.match(/(\d+) x (\d+)/).slice(1).map(Number))
  const tall = sizes.reduce((sum, [, h]) => sum + h, 0), above = sizes.map((_, index) => sizes.slice(0, index).reduce((sum, [, h]) => sum + h, 0))
  const inPart = ([, h], index) => strip.map(({ box: [l, t, r, b], ...entry }) => ({ box: [l, (t * tall - above[index]) / h, r, (b * tall - above[index]) / h], text: written(entry) })).filter(({ box }) => box[1] >= 0 && box[3] <= 1)
  const pages = sizes.map(([w, h], index) => ({
    page: index + 1, ...(asks.includes('names') ? {} : { names: index ? [] : names }),
    items: (strip ? inPart([w, h], index) : items?.[index]?.map(({ box, ...entry }) => ({ box, text: written(entry) })) ?? [{ box: [0.3, from, 0.7, from + 0.1], text: line }])
      .map(({ box, text }) => ({ box: box.map((part, side) => Math.round(part * (side % 2 ? h : w))), [key]: text }))
  }))
  const time = Number(pageMs ?? 1200 / pages.length)
  if (isHeard) {
    say({ type: 'stream_event', event: { type: 'message_start' } })
    const written = JSON.stringify({ pages })
    let at = 0
    for (const page of pages) {
      await wait(time)
      if (isLimit()) break
      const stop = written.indexOf(JSON.stringify(page)) + JSON.stringify(page).length + 1
      // Pieces end anywhere, as the real ones do.
      for (const next of [at + 9, stop]) { say({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: written.slice(at, next) } } }); at = next }
    }
  } else await wait(time * pages.length)
  end(asks.includes('names') ? { names, pages } : { pages })
}
