// Runs every end-to-end check against the built app (npm run test:e2e builds first).
// Needs the real manga folder (read-only): D:/Manga/TokyoGhoulRe
// Pass --packaged to also smoke-test release/win-unpacked.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const here = import.meta.dirname
const scripts = ['add-series', 'reader-ch1', 'progress', 'reader-extras', 'reader-polish', 'vertical-resume', 'flip-flicker', 'page-turn', 'live-enhance', 'translate', 'web-library', 'settings', 'auto-update', 'covers', 'sources', 'edition-folders', 'download-watch', 'upscale-feature', 'smart-add', 'anilist', 'mangadex-covers', 'mangadex-volumes', 'automation', 'hardening', 'add-site', 'safety-net', 'hidden-browser', 'more-files', 'novel-reader', 'reader-strip', 'reader-care', 'site-pictures', 'library-kinds', 'home-page', 'follow-and-novels', 'together', 'memory-stress', 'taskmanager-memory']
if (process.argv.includes('--packaged')) scripts.push('packaged-smoke')

const failed = []
for (const name of scripts) {
  console.log(`\n=== ${name}`)
  const run = spawnSync(process.execPath, [resolve(here, `${name}.mjs`)], { encoding: 'utf8' })
  const output = `${run.stdout}${run.stderr}`
  const lines = output.split('\n').filter((line) => /^(PASS|FAIL)|Error|PEAK|rendered:/.test(line))
  console.log(lines.join('\n'))
  if (run.status !== 0 || /^FAIL/m.test(output)) failed.push(name)
}
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : '\nALL E2E CHECKS PASSED')
process.exitCode = failed.length ? 1 : 0
