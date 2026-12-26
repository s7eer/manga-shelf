import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Files of pdf.js that a PDF can need, by folder: characters of Chinese, Japanese and Korean, the two fonts Windows has no
 * equal of (all others are taken from Windows), and decoders for the pictures of scanners.
 */
const PDF_FILES: Record<string, RegExp> = {
  cmaps: /\.bcmap$|^LICENSE/,
  standard_fonts: /^Foxit(?:Symbol|Dingbats)\.pfb$|^LICENSE_FOXIT$/,
  wasm: /^(?:jbig2|openjpeg)\.wasm$|^LICENSE_(?:PDFJS_)?(?:JBIG2|OPENJPEG)$/
}

/** Lays them beside the window under their own names, which pdf.js asks for (src/renderer/src/pdf/pdfjs.ts). */
function pdfFiles(): Plugin {
  const at = (...path: string[]): string => resolve(import.meta.dirname, 'node_modules/pdfjs-dist', ...path)
  return {
    name: 'pdf-files',
    configureServer({ middlewares }) {
      middlewares.use('/pdfjs', (request, response, next) => {
        const [, folder = '', name = ''] = /^\/(\w+)\/([\w.-]+)$/.exec(request.url ?? '') ?? []
        if (PDF_FILES[folder]?.test(name)) response.end(readFileSync(at(folder, name)))
        else next()
      })
    },
    generateBundle() {
      for (const [folder, wanted] of Object.entries(PDF_FILES)) {
        for (const name of readdirSync(at(folder)).filter((entry) => wanted.test(entry))) this.emitFile({ type: 'asset', fileName: `pdfjs/${folder}/${name}`, source: readFileSync(at(folder, name)) })
      }
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    build: {
      rollupOptions: { input: resolve(import.meta.dirname, 'src/renderer/index.html') }
    },
    plugins: [react(), pdfFiles()],
    worker: { format: 'es' }
  }
})
