// Stands in for Claude Code in tests: `auth status` and one translation answer, without any network.
import { appendFileSync, existsSync } from 'node:fs'
import { answerNovel } from './fake-novel.mjs'
const { FAKE_CLAUDE_SIGNED_OUT: signedOut, FAKE_CLAUDE_LIMIT: limit, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_LINE: line = 'مرحبا بك في الصفحة' } = process.env
/** Where its one line of a page stands, from the top. */
const from = Number(process.env.FAKE_CLAUDE_TOP ?? 0.3)
const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: !(signedOut && existsSync(signedOut)) }))
} else {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const { content } = JSON.parse(input).message
  const images = content.filter((part) => part.type === 'image')
  const novel = images.length ? null : await answerNovel(content.at(-1).text, args)
  if (novel) {
    console.log(JSON.stringify(limit && existsSync(limit) ? { type: 'result', is_error: true, result: 'Usage limit reached' } : { type: 'result', is_error: false, structured_output: novel }))
    process.exit(0)
  }
  if (log) appendFileSync(log, JSON.stringify({ images: images.length, last: content.at(-1).text, key: process.env.ANTHROPIC_API_KEY ?? null }) + '\n')
  await new Promise((resolve) => setTimeout(resolve, 1200))
  if (limit && existsSync(limit)) {
    console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Usage limit reached' }))
  } else {
    const sizes = content.filter((part) => /^Page \d/.test(part.text ?? '')).map((part) => part.text.match(/(\d+) x (\d+)/).slice(1).map(Number))
    const pages = sizes.map(([w, h], index) => ({ page: index + 1, items: [{ box: [w * 0.3, h * from, w * 0.7, h * (from + 0.1)].map(Math.round), arabic: line }] }))
    console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: { names: [{ name: 'Tokio', arabic: 'توكيو' }], pages } }))
  }
}
