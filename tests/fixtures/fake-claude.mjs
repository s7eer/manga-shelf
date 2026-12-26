// Stands in for Claude Code in tests: `auth status` and one translation answer, without any network.
// When it is asked to, the real one hands its answer over while it writes it, page by page, and so does this one.
// FAKE_CLAUDE_PAGE_MS is how long a page takes. FAKE_CLAUDE_STORY names a file with { line, names } in it: what it says from then on.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { answerNovel } from './fake-novel.mjs'
const { FAKE_CLAUDE_SIGNED_OUT: signedOut, FAKE_CLAUDE_LIMIT: limit, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_LINE = 'مرحبا بك في الصفحة', FAKE_CLAUDE_PAGE_MS: pageMs, FAKE_CLAUDE_STORY: story } = process.env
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
  const isLimit = () => limit && existsSync(limit)
  const end = (answer) => say(isLimit() ? { type: 'result', is_error: true, result: 'Usage limit reached' } : { type: 'result', is_error: false, structured_output: answer })
  const novel = images.length ? null : await answerNovel(content.at(-1).text, args)
  if (novel) {
    end(novel)
    process.exit(0)
  }
  const isHeard = args.includes('--include-partial-messages')
  const asks = JSON.parse(args[args.indexOf('--json-schema') + 1]).required
  if (log) appendFileSync(log, JSON.stringify({ images: images.length, last: content.at(-1).text, key: process.env.ANTHROPIC_API_KEY ?? null, isHeard, asks }) + '\n')
  const { line = FAKE_CLAUDE_LINE, names = [{ name: 'Tokio', arabic: 'توكيو', gender: 'm' }] } = story && existsSync(story) ? JSON.parse(readFileSync(story, 'utf8')) : {}
  const sizes = content.filter((part) => /^Page \d/.test(part.text ?? '')).map((part) => part.text.match(/(\d+) x (\d+)/).slice(1).map(Number))
  const pages = sizes.map(([w, h], index) => ({
    page: index + 1, ...(asks.includes('names') ? {} : { names: index ? [] : names }), items: [{ box: [w * 0.3, h * from, w * 0.7, h * (from + 0.1)].map(Math.round), arabic: line }]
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
