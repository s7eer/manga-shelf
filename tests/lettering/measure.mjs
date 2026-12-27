// How good the lettering of translated pages is, counted: old letters that are still there, outlines and drawings that were painted over, white
// boxes, words that are cut off, that run into the drawing, nearly touch it or are too small. Out of sight, with the app's own code; nothing is translated.
//   node tests/lettering/measure.mjs            pages that are made up (places.mjs): what they look like without their letters is known
//   node tests/lettering/measure.mjs <folder>   your own: one folder for each chapter, with its translation as translation.json (a file of
//                                               "translations" in the app's data) and its pages, named by their numbers
//   --app=<copy>    letters with another copy of the project, to compare two versions
//   --out=<folder>  writes somewhere else than to .tmp/lettering, which git leaves alone
//   --only=a/12     one chapter, or one page of it
//   --font=playpen --size=medium --language=ar   (en for a translation into English)
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { build } from 'vite'
import { QUIET, ROOT, cleanEnv } from '../e2e/harness.mjs'

const given = process.argv.slice(2), option = (name, usual) => given.find((one) => one.startsWith(`--${name}=`))?.slice(name.length + 3) ?? usual
const folder = given.find((one) => !one.startsWith('--'))
const OUT = resolve(option('out', join(ROOT, '.tmp/lettering'))), APP = resolve(option('app', ROOT))
const only = option('only', '').split(',').filter(Boolean).map((one) => one.split('/'))
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const jobs = !folder ? [] : readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap(({ name: chapter }) => {
  const at = resolve(folder, chapter), { pages } = JSON.parse(readFileSync(join(at, 'translation.json'), 'utf8'))
  return readdirSync(at).filter((name) => /^\d/.test(name)).sort((a, b) => parseInt(a) - parseInt(b))
    .map((name) => ({ chapter, page: parseInt(name), picture: join(at, name), lines: pages[parseInt(name)] ?? [] }))
}).filter(({ chapter, page, lines }) => lines.length && (!only.length || only.some(([name, number]) => name === chapter && (!number || Number(number) === page))))

const stubs = join(import.meta.dirname, 'sources.mjs')
await build({
  configFile: false, root: import.meta.dirname, publicDir: false, logLevel: 'warn', cacheDir: join(OUT, 'cache'),
  resolve: { alias: { app: join(APP, 'src/renderer/src') } },
  // The pages come as plain pictures here, not out of archives, documents or sites.
  plugins: [{ name: 'plain-pictures', enforce: 'pre', resolveId: (id, from) => (/page-image\.ts$/.test(from ?? '') && /(pdf\/sources|pdf\/renderer|state\/sources|state\/page-turns)$/.test(id) ? stubs : null) }],
  build: { outDir: join(OUT, 'app'), emptyOutDir: true, target: 'esnext', minify: false, assetsInlineLimit: (file) => file.endsWith('.woff2'), lib: { entry: join(import.meta.dirname, 'page.mjs'), formats: ['es'], fileName: () => 'page.js', cssFileName: 'page' } }
})
writeFileSync(join(OUT, 'jobs.json'), JSON.stringify({ jobs, lettering: { language: option('language', 'ar'), font: option('font', 'playpen'), size: option('size', 'medium') } }))
const code = await new Promise((done) => {
  spawn(electronPath, [...QUIET, join(import.meta.dirname, 'main.cjs'), `--user-data-dir=${join(OUT, 'data')}`], { env: cleanEnv({ LETTERING_OUT: OUT }), stdio: ['ignore', 'inherit', process.env.VERBOSE ? 'inherit' : 'ignore'] }).on('close', done)
})
if (code) process.exitCode = 1

const { summary } = await import('./summary.mjs')
console.log(summary(JSON.parse(readFileSync(join(OUT, 'facts.json'), 'utf8'))))
