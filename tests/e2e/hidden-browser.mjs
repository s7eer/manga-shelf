// The hidden browser that reads sites, in a real Electron: no message boxes, no way to this computer or the home
// network, nothing of a page left running, and pages that load while reading are still all found.
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import electronPath from 'electron'
import { build } from 'vite'
import { QUIET, ROOT, cleanEnv } from './harness.mjs'

const OUT = resolve(ROOT, '.tmp/hidden-browser')
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
await build({
  configFile: false, root: ROOT, logLevel: 'error',
  build: {
    outDir: OUT, target: 'node24', minify: false, emptyOutDir: false,
    lib: { entry: resolve(import.meta.dirname, 'hidden-browser-app.ts'), formats: ['cjs'], fileName: () => 'main.cjs' },
    rollupOptions: { external: ['electron', /^node:/] }
  }
})
const child = spawn(electronPath, [...QUIET, resolve(OUT, 'main.cjs'), `--user-data-dir=${resolve(OUT, 'data')}`], { env: cleanEnv(), stdio: ['ignore', 'pipe', process.env.VERBOSE ? 'inherit' : 'ignore'] })
const stop = setTimeout(() => { console.log('FAIL  the hidden browser did not finish within two minutes'); child.kill() }, 120_000)
child.stdout.setEncoding('utf8').on('data', (text) => process.stdout.write(text))
child.on('close', (code) => { clearTimeout(stop); process.exitCode = code ? 1 : 0 })
