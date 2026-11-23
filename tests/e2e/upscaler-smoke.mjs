// Real-GPU smoke test for the upscale engine. Run from the repo root:
//   node tests/e2e/upscaler-smoke.mjs
// It generates PNG pages with zlib, runs vendor/realesrgan through the actual
// engine, checks 2x output sizes, and verifies cancellation kills the process.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { encodePng, UpscalerEngine } from '../../src/main/upscaler.ts'

const root = resolve(import.meta.dirname, '../..')
const executable = join(root, 'vendor', 'realesrgan', 'realesrgan-ncnn-vulkan.exe')
const modelsDir = join(root, 'vendor', 'realesrgan', 'models')

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function pngSize(bytes) {
  check(bytes.length >= 24 && bytes[0] === 0x89 && bytes.toString('ascii', 1, 4) === 'PNG', 'output is not a PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

function pagePixel(x, y) {
  return [(x * 7 + y * 3) % 256, (x * 3 + y * 11) % 256, (x * 5 + y * 5) % 256]
}

const work = await mkdtemp(join(tmpdir(), 'manga-shelf-upscaler-smoke-'))
const inputDir = join(work, 'pages')
const outputDir = join(work, 'out')
const cancelInputDir = join(work, 'cancel-pages')
const cancelOutputDir = join(work, 'cancel-out')
await mkdir(inputDir, { recursive: true })
await mkdir(cancelInputDir, { recursive: true })

try {
  if (!existsSync(executable)) {
    throw new Error(`Missing ${executable}. Run "npm run fetch-tools" first.`)
  }

  const pages = [
    { name: 'page-001.png', width: 240, height: 320 },
    { name: 'page-002.png', width: 320, height: 240 },
    { name: 'page-003.png', width: 200, height: 300 }
  ]
  for (const page of pages) {
    const png = encodePng(page.width, page.height, pagePixel)
    await writeFile(join(inputDir, page.name), png)
  }

  const events = []
  const engine = new UpscalerEngine({
    executable,
    modelsDir,
    tempDir: join(work, 'tmp'),
    probeTimeoutMs: 120_000,
    fileTimeoutMs: 600_000,
    onProgress: (progress) => events.push(progress)
  })

  const status = await engine.detectUpscaler()
  check(status.available, `detect failed: ${status.reason}`)
  console.log(`PASS detect: Real-ESRGAN available (GPU: ${status.gpuName ?? 'unknown'})`)

  const result = await engine.start({
    id: 'smoke-upscale',
    inputs: pages.map((page) => join(inputDir, page.name)),
    outputDir
  })
  check(!result.cancelled, 'normal job was cancelled unexpectedly')
  check(!result.error, `normal job failed: ${result.error}`)
  check(result.files.length === pages.length, `expected ${pages.length} results, got ${result.files.length}`)
  const sizes = []
  for (const [index, page] of pages.entries()) {
    const file = result.files[index]
    check(file.ok, `${page.name} failed: ${file.error}`)
    check(file.output === join(outputDir, page.name), `${page.name} kept the wrong output name`)
    const outputPng = await readFile(join(outputDir, page.name))
    const size = pngSize(outputPng)
    check(
      size.width === page.width * 2 && size.height === page.height * 2,
      `${page.name} is ${size.width}x${size.height}, expected ${page.width * 2}x${page.height * 2}`
    )
    sizes.push(`${size.width}x${size.height}`)
  }
  const finished = events.filter((event) => event.id === 'smoke-upscale' && event.phase === 'done')
  check(finished.length === 1 && finished[0].progress === 100, 'normal job did not report 100% overall progress')
  check(
    events.some((event) => event.id === 'smoke-upscale' && event.phase === 'running' && event.fileProgress > 0),
    'normal job never reported per-page progress'
  )
  console.log(`PASS upscale: 3 pages in order at 2x (${sizes.join(', ')})`)

  // "Enhance while reading" batches reader pages into one folder-mode run (model loaded once).
  const batchOutputDir = join(work, 'batch-out')
  const batch = await engine.start({
    id: 'enhance-smoke',
    inputs: pages.map((page) => join(inputDir, page.name)),
    outputDir: batchOutputDir,
    format: 'jpg',
    interactive: true
  })
  check(batch.files.every((file) => file.ok), `batch run failed: ${batch.files.map((file) => file.error).filter(Boolean).join('; ')}`)
  const batchEvents = events.filter((event) => event.id === 'enhance-smoke')
  check(
    !batchEvents.some((event) => event.phase === 'running' && event.fileProgress > 0),
    'batch pages went through the one-page-at-a-time fallback instead of one folder run'
  )
  for (const page of pages) {
    const jpeg = await readFile(join(batchOutputDir, page.name.replace(/\.png$/, '.jpg')))
    check(jpeg[0] === 0xff && jpeg[1] === 0xd8, `${page.name} batch output is not a JPEG`)
  }
  check((await readdir(batchOutputDir)).length === pages.length, 'batch run left scratch files in the output folder')
  console.log('PASS batch: 3 reader pages in one folder-mode run as JPEG')

  // A deliberately large page so cancellation arrives while the GPU is working.
  const cancelPage = join(cancelInputDir, 'cancel-page.png')
  await writeFile(cancelPage, encodePng(1800, 2400, pagePixel))

  let release = () => {}
  const sawProgress = new Promise((resolvePromise) => {
    release = resolvePromise
  })
  let cancelRequested = false
  const cancelEvents = []
  const cancelEngine = new UpscalerEngine({
    executable,
    modelsDir,
    tempDir: join(work, 'tmp'),
    probeTimeoutMs: 120_000,
    fileTimeoutMs: 600_000,
    onProgress: (progress) => {
      if (progress.id !== 'smoke-cancel') return
      cancelEvents.push(progress)
      if (!cancelRequested && progress.phase === 'running' && progress.fileProgress > 0) {
        cancelRequested = true
        release()
      }
    }
  })

  const running = cancelEngine.start({
    id: 'smoke-cancel',
    inputs: [cancelPage],
    outputDir: cancelOutputDir
  })
  await Promise.race([
    sawProgress,
    new Promise((_resolve, reject) =>
      setTimeout(() => reject(new Error('the real upscaler never reported progress')), 30_000)
    )
  ])
  check(cancelEngine.cancel('smoke-cancel'), 'cancel returned false for the active job')
  const cancelled = await running
  check(cancelled.cancelled, 'cancelled job did not report cancelled')
  check(!existsSync(join(cancelOutputDir, 'cancel-page.png')), 'cancelled job wrote a final page')
  const leftovers = await readdir(cancelOutputDir)
  check(leftovers.length === 0, `cancelled job left files behind: ${leftovers.join(', ')}`)
  console.log('PASS cancel: killed the GPU process and removed the partial output')

  console.log('\nALL UPSCALER SMOKE CHECKS PASSED')
} catch (error) {
  console.error(`FAIL ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
} finally {
  await rm(work, { recursive: true, force: true }).catch(() => {})
}
