/** The app's own files, as its window gets them. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

type Serve = (request: Request) => Promise<Response>
const app = vi.hoisted(() => ({ serve: null as unknown }))
vi.mock('electron', () => ({ protocol: { handle: (_scheme: string, serve: Serve) => { app.serve = serve } } }))
const { installProtocol } = await import('../src/main/protocol')

const folder = resolve(import.meta.dirname, '../.tmp/test-app-files')
const files = ['index.html', 'assets/index-a1.js', 'assets/pdf.worker.min-a1.mjs', 'assets/other/pdf.worker.min-a1.mjs', 'pdfjs/wasm/jbig2.wasm']
beforeAll(() => {
  for (const file of files) { mkdirSync(join(folder, file, '..'), { recursive: true }); writeFileSync(join(folder, file), 'x') }
  installProtocol({ rendererDir: folder, thumbnailDir: folder, coverDir: folder, contentSecurityPolicy: "default-src 'self'; script-src 'self'; object-src 'none'", isAllowedFile: () => false })
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))
const get = (file: string): Promise<Response> => (app.serve as Serve)(new Request(`manga://app/${file}`))

it('only the worker that reads PDFs may run WebAssembly, and nothing may make code out of text', async () => {
  const policies = await Promise.all(files.map(async (file) => [file, (await get(file)).headers.get('Content-Security-Policy')]))
  expect(Object.fromEntries(policies)).toEqual({
    'index.html': "default-src 'self'; script-src 'self'; object-src 'none'",
    'assets/index-a1.js': "default-src 'self'; script-src 'self'; object-src 'none'",
    'assets/pdf.worker.min-a1.mjs': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'",
    'assets/other/pdf.worker.min-a1.mjs': "default-src 'self'; script-src 'self'; object-src 'none'",
    'pdfjs/wasm/jbig2.wasm': "default-src 'self'; script-src 'self'; object-src 'none'"
  })
})

it('no path leads out of their folder', async () => {
  for (const file of ['..%2f..%2fpackage.json', '%2e%2e/package.json', 'assets/..%5c..%5c..%5cpackage.json']) expect((await get(file)).status).not.toBe(200)
})
