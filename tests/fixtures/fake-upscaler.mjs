// Stand-in for realesrgan-ncnn-vulkan.exe in unit and e2e tests. It never touches the GPU.
// Run by node (the engine's `executableArgs` test seam), it accepts the same
// flags, streams fake progress to stderr and writes the output file. Like the
// real tool, a folder input (-i dir -o dir) processes every image in one run and
// names each output <name>.<format>, and a file it cannot open ("no picture") is
// only named in what it says: it ends as if all were well and writes nothing.
// Optional environment (used by tests/e2e/live-enhance.mjs):
//   MANGA_SHELF_FAKE_UPSCALER_FAIL      a file path; while it exists every run fails
//   MANGA_SHELF_FAKE_UPSCALER_DELAY_MS  extra time per run
//   MANGA_SHELF_FAKE_UPSCALER_LOG       append one JSON line per run (start, end, pages)
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'

const args = process.argv.slice(2)
const flag = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? null : args[index + 1]
}

const input = flag('-i')
const output = flag('-o')
const format = flag('-f') ?? 'png'
if (!input || !output) {
  console.error('Usage: fake-upscaler -i <input> -o <output>')
  process.exit(2)
}

const started = Date.now()
const failFile = process.env.MANGA_SHELF_FAKE_UPSCALER_FAIL
const forcedFailure = !!failFile && existsSync(failFile)
const extraDelay = Number(process.env.MANGA_SHELF_FAKE_UPSCALER_DELAY_MS) || 0
const isFolder = statSync(input).isDirectory()
const folderInputs = isFolder ? readdirSync(input).filter((name) => /\.(png|jpe?g|webp)$/i.test(name)).sort() : []

// Like the real tool it dies when the folder it writes to has letters outside Windows' old code page.
if (/[^\x00-\xff]/.test(isFolder ? output : dirname(output))) process.exit(9)

const log = (extra) => {
  const file = process.env.MANGA_SHELF_FAKE_UPSCALER_LOG
  if (!file) return
  try {
    appendFileSync(file, `${JSON.stringify({ start: started, end: Date.now(), folder: isFolder, pages: isFolder ? folderInputs.length : 1, ...extra })}\n`)
  } catch {
    // Logging is best effort.
  }
}

const name = basename(input).toLowerCase()
const slow = name.startsWith('slow')
const fail = !isFolder && name.startsWith('bad')
// "flaky" pages crash the tool on the first attempt and succeed on the retry.
const marker = join(tmpdir(), `fake-upscaler-${basename(output)}.attempted`)
const flaky = !isFolder && name.startsWith('flaky')
const firstFlakyRun = flaky && !existsSync(marker)
if (flaky) writeFileSync(marker, '1')

console.error('[0 Fake Vulkan GPU]  queueC=2[8]  queueG=0[16]  queueT=1[2]')
if (!isFolder && /^(?:no picture|$)/.test(readFileSync(input).subarray(0, 10).toString('latin1'))) {
  console.error(`decode image ${input} failed`)
  log({ ok: false })
  process.exit(0)
}
if (!isFolder) writeFileSync(output, 'partial')

const steps = slow ? Array.from({ length: 40 }, (_, index) => ((index + 1) / 40) * 100) : [0, 25, 50, 75, 100]
let step = 0

const finish = () => {
  if (forcedFailure) {
    console.error('fake-upscaler: vkQueueSubmit failed (forced failure)')
    log({ ok: false })
    process.exit(1)
  }
  if (isFolder) {
    mkdirSync(output, { recursive: true })
    for (const file of folderInputs) {
      if (file.toLowerCase().includes('bad')) continue
      const stem = file.slice(0, file.length - extname(file).length)
      writeFileSync(join(output, `${stem}.${format}`), readFileSync(join(input, file)))
    }
    log({ ok: true })
    process.exit(0)
  }
  if (fail || firstFlakyRun) {
    console.error('fake-upscaler: could not decode page')
    log({ ok: false })
    process.exit(1)
  }
  if (flaky) {
    try {
      unlinkSync(marker)
    } catch {
      // already gone
    }
  }
  writeFileSync(output, readFileSync(input))
  log({ ok: true })
  process.exit(0)
}

const tick = () => {
  if (step >= steps.length) {
    setTimeout(finish, extraDelay)
    return
  }
  console.error(`${steps[step].toFixed(2)}%\r`)
  step += 1
  setTimeout(tick, slow ? 100 : 5)
}

tick()
