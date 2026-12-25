// Runs every end-to-end check against the built app (npm run test:e2e builds first).
// Some suites read a real manga folder of the person who runs them (books.mjs); without one they are skipped, and it says so.
// Pass --packaged to also smoke-test release/win-unpacked.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const here = import.meta.dirname
const scripts = ['add-series', 'reader-ch1', 'progress', 'reader-extras', 'reader-polish', 'vertical-resume', 'flip-flicker', 'page-turn', 'live-enhance', 'translate', 'web-library', 'settings', 'auto-update', 'covers', 'sources', 'edition-folders', 'download-watch', 'upscale-feature', 'smart-add', 'anilist', 'mangadex-covers', 'mangadex-volumes', 'automation', 'hardening', 'add-site', 'safety-net', 'hidden-browser', 'more-files', 'novel-reader', 'reader-strip', 'reader-care', 'site-pictures', 'library-kinds', 'home-page', 'follow-and-novels', 'together', 'memory-stress', 'taskmanager-memory']
if (process.argv.includes('--packaged')) scripts.push('packaged-smoke')

const failed = [], skipped = []
for (const name of scripts) {
  console.log(`\n=== ${name}`)
  const run = spawnSync(process.execPath, [resolve(here, `${name}.mjs`)], { encoding: 'utf8' })
  const output = `${run.stdout}${run.stderr}`
  const lines = output.split('\n').filter((line) => /^(PASS|FAIL|SKIP)|Error|PEAK|rendered:/.test(line))
  console.log(lines.join('\n'))
  if (run.status !== 0 || /^FAIL/m.test(output)) failed.push(name)
  else if (/^SKIP/m.test(output)) skipped.push(/^PASS/m.test(output) ? `${name} (in part)` : name)
}
if (skipped.length) console.log(`\nSKIPPED, so nothing is known about them: ${skipped.join(', ')}`)
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : skipped.length ? '\nALL CHECKS THAT RAN PASSED' : '\nALL E2E CHECKS PASSED')
process.exitCode = failed.length ? 1 : 0
