// Runs every end-to-end check against the built app (npm run test:e2e builds first).
// Some suites read a real manga folder of the person who runs them (books.mjs); without one they are skipped, and it says so.
//   node tests/e2e/run-all.mjs calendar sources   only these
//   --lane=2/3    the second of three parts, for three computers beside each other
//   --again       a suite that failed runs once more; what passes only then is named at the end
//   --packaged    release/win-unpacked as well
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const here = import.meta.dirname
const scripts = ['add-series', 'reader-ch1', 'progress', 'reader-extras', 'reader-polish', 'vertical-resume', 'flip-flicker', 'page-turn', 'live-enhance', 'translate', 'translate-next', 'language-choice', 'fix-bubble', 'translation-files', 'web-library', 'web-reader', 'web-sources', 'settings', 'look', 'look-own', 'auto-update', 'hostile-input', 'covers', 'sources', 'edition-folders', 'download-watch', 'upscale-feature', 'smart-add', 'anilist', 'anilist-names', 'missing-covers', 'site-volumes', 'automation', 'hardening', 'add-site', 'recipes', 'safety-net', 'who-is-asked', 'backup', 'mishaps', 'hidden-browser', 'more-files', 'open-files', 'folder-life', 'moved-works', 'novel-reader', 'reader-strip', 'reader-care', 'reader-pages', 'page-pairs', 'rotate', 'rotate-kept', 'reader-input', 'finding-ones-way', 'work-page', 'site-pictures', 'strips', 'site-work', 'site-walk', 'anime-flag', 'keep-ahead', 'other-sites', 'own-lists', 'hostile-lists', 'missing-sites', 'search-sites', 'all-sites', 'sites-wall', 'library-kinds', 'home-page', 'home-care', 'ways-back', 'calendar', 'calendar-bells', 'follow-and-novels', 'comics-and-novels', 'saved-chapters', 'move-work', 'names-book', 'together', 'first-day', 'memory-stress', 'taskmanager-memory', 'keyboard-only', 'keyboard-look', 'keyboard-look-light', 'dead-ends']
if (process.argv.includes('--packaged')) scripts.push('packaged-smoke')

/** The first makes a library and the others go on with it, so they stay in one part and in this order. */
const ONE_LIBRARY = ['add-series', 'reader-ch1', 'progress', 'reader-extras', 'reader-polish', 'vertical-resume', 'flip-flicker', 'covers', 'memory-stress', 'taskmanager-memory']
const options = process.argv.slice(2)
const named = options.filter((option) => !option.startsWith('--'))
const [lane, lanes] = (options.find((option) => option.startsWith('--lane='))?.slice(7) ?? '1/1').split('/').map(Number)
const alone = scripts.filter((name) => !ONE_LIBRARY.includes(name))
const chosen = named.length ? named : scripts.filter((name) => (ONE_LIBRARY.includes(name) ? 0 : alone.indexOf(name) % lanes) === lane - 1)
if (!chosen.length) { console.log(`There is no part ${lane} of ${lanes}.`); process.exit(1) }

/** 'passed', 'failed', 'skipped', or 'skipped in part'. */
function result(name) {
  const run = spawnSync(process.execPath, [resolve(here, `${name}.mjs`)], { encoding: 'utf8' })
  const output = `${run.stdout}${run.stderr}`
  const lines = output.split('\n').filter((line) => /^(PASS|FAIL|SKIP)|Error|PEAK|rendered:/.test(line))
  console.log(lines.join('\n'))
  if (run.status !== 0 || /^FAIL/m.test(output)) {
    // Where it stopped and what it waited for, for whoever sees only these lines.
    console.log(output.split('\n').filter((line) => line.trim() && !/^PASS|\[renderer warning\]/.test(line)).slice(-40).join('\n'))
    return 'failed'
  }
  return !/^SKIP/m.test(output) ? 'passed' : /^PASS/m.test(output) ? 'skipped in part' : 'skipped'
}

const failed = [], skipped = [], unsteady = []
for (const name of chosen) {
  console.log(`\n=== ${name}`)
  let said = result(name)
  if (said === 'failed' && options.includes('--again')) {
    console.log(`\n=== ${name}, once more`)
    said = result(name)
    if (said !== 'failed') unsteady.push(name)
  }
  if (said === 'failed') failed.push(name)
  else if (said !== 'passed') skipped.push(said === 'skipped' ? name : `${name} (in part)`)
}
if (skipped.length) console.log(`\nSKIPPED, so nothing is known about them: ${skipped.join(', ')}`)
if (unsteady.length) console.log(`\nPASSED ONLY THE SECOND TIME: ${unsteady.join(', ')}`)
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : skipped.length ? '\nALL CHECKS THAT RAN PASSED' : '\nALL E2E CHECKS PASSED')
process.exitCode = failed.length ? 1 : 0
