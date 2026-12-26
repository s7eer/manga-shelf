// Stands in for Codex in tests: `login status` and one translation answer, without any network.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { answerNovel } from './fake-novel.mjs'
const { FAKE_CODEX_SIGNED_OUT: signedOut, FAKE_CODEX_LIMIT: limit, FAKE_CODEX_LOG: log } = process.env
const args = process.argv.slice(2)
const say = (event) => console.log(JSON.stringify(event))
/** Width and height out of a JPEG's frame header. */
const sizeOf = (bytes) => {
  for (let at = 2; at < bytes.length;) {
    if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xc2) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
    at += 2 + bytes.readUInt16BE(at + 2)
  }
  return [0, 0]
}
if (args[0] === 'login') {
  const out = signedOut && existsSync(signedOut)
  console.error(out ? 'Not logged in' : 'Logged in using ChatGPT')
  process.exitCode = out ? 1 : 0
} else {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const images = args.flatMap((arg, index) => (arg === '-i' ? [args[index + 1]] : []))
  const novel = images.length ? null : await answerNovel(input, args)
  if (novel) {
    say({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(novel) } })
    process.exit(0)
  }
  const sizes = images.map((file) => sizeOf(readFileSync(file)))
  const schema = JSON.parse(readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8'))
  const instructions = readFileSync(JSON.parse(args.find((arg) => arg.startsWith('model_instructions_file=')).slice(24)), 'utf8')
  if (log) appendFileSync(log, JSON.stringify({ instructions, images: images.length, longest: Math.max(...sizes.flat()), files: images, asks: schema.required, last: input, key: process.env.OPENAI_API_KEY ?? null }) + '\n')
  await new Promise((resolve) => setTimeout(resolve, 600))
  say({ type: 'item.completed', item: { type: 'error', message: 'a note along the way' } })
  if (limit && existsSync(limit)) {
    say({ type: 'turn.failed', error: { message: "You've hit your usage limit." } })
    process.exitCode = 1
  } else {
    // A bubble that is mended: its words stand where the bad line stood.
    const [, place] = /Mend one bubble[^]*?The bad line stood at (\[[^\]]+\])/.exec(input) ?? []
    const pages = place ? [{ page: 1, items: [{ box: JSON.parse(place), arabic: 'أصلحها المترجم الثاني' }] }] : images.map((_file, index) => ({ page: index + 1, items: [{ box: [300, 300, 700, 400], arabic: 'أهلا من المترجم الثاني' }] }))
    say({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify({ names: [], pages }) } })
    say({ type: 'turn.completed', usage: {} })
  }
}
