# Upscaling engine

Main-process engine plus the chapter upscaling feature. It wraps the official
**Real-ESRGAN ncnn Vulkan** build (`realesrgan-ncnn-vulkan.exe`) and upscales
page images. `upscaler.ts` is the low-level engine (queue, progress, cancel, GPU
probe); `upscale-jobs.ts` turns it into chapters: page extraction, a persistent
queue, output folders and the "Upscaled" edition. No React code lives in these
modules; the UI calls them over IPC.

## How far a page is upscaled

The reader picks a screen in Settings (the one in use, Full HD, 2K or 4K), not a number. `factorFor` in
`src/shared/upscale-size.ts` takes each page to about 1.4 times the screen's height: 2x to 4x, and a page that
is already sharp enough is copied into the edition as it is. A chapter with nothing to upscale says so and makes
no edition. The strong-lines model (`realesrgan-x4plus-anime`) only knows 4x.

Trials on 2026-12-23 with a page 728 x 1087: from the original to 2x the difference is plain; from 2x to 4x it
cannot be seen with the page filling the screen, not even on 4K, while the file grows three times. So nothing
above 4x is offered, and "Enhance while reading" stays at 2x.

## Install the tool once

```powershell
npm run fetch-tools
```

That downloads `realesrgan-ncnn-vulkan-20220424-windows.zip` from the Real-ESRGAN
GitHub release into `vendor/realesrgan/` and extracts it with Windows `tar`. Files that
are not the ones Manga Shelf ships are refused: their hash stands in
`scripts/fetch-upscaler.mjs` (`CONTENT`). `vendor/` is git-ignored; the binary is never
committed. Use `--force` to re-download.

`electron-builder.yml` copies `vendor/realesrgan` to `resources/realesrgan` as an
extra resource. `resolveUpscalerLocation()` picks:

| Build   | executable                                              |
| ------- | ------------------------------------------------------- |
| dev     | `<appPath>/vendor/realesrgan/realesrgan-ncnn-vulkan.exe` |
| packaged| `<process.resourcesPath>/realesrgan/realesrgan-ncnn-vulkan.exe` |

## Renderer API

The preload bridge exposes these on `window.mangaShelf` (types in `src/shared/types.ts`):

```ts
getUpscalerStatus(): Promise<UpscalerStatus>            // { available, gpuName } or the reason why not
startChapterUpscale(seriesId, chapterKey): Promise<UpscaleJobState>
retryUpscale(id): Promise<UpscaleJobState>
cancelUpscale(id): Promise<boolean>                     // false if the job already ended
onUpscaleJobs(listener), onUpscaleProgress(listener)    // both return a function that stops listening
```

The window names a chapter, never a folder: where pages are read from and written to is worked out in the main
process. (Until 1.9.3 there was also `startUpscale(job)` with an output folder of the caller's choice. Nothing in
the window used it, and it could write pictures anywhere, so it is gone. `UpscalerEngine.start(job)` below is
only called inside the main process.)

## Job rules

- `inputs`: non-empty list of absolute `.png`, `.jpg`/`.jpeg` or `.webp` paths,
  at most 5000. Order is preserved in the result.
- `outputDir`: absolute path. It is created if missing. It must not be the
  folder that holds the source pages, because output names are preserved and
  the engine refuses to overwrite an input (`page-001.png` → `page-001.png`).
  The caller should normally choose a **new** folder, never the user's manga
  folder.
- `model` / `scale`:
  - `realesr-animevideov3` (default): `2` (default), `3` or `4`.
  - `realesrgan-x4plus-anime`: `4` only.
- Output is written next to the final name as a hidden
  `.manga-shelf-<pid>-<job>-<n>.partial.<ext>` and renamed only after the
  tool exits successfully.
- A page that fails gets its own `error` in `result.files`; the remaining pages
  still run. The job only reports `result.error` when **every** page failed.
  Existing output files with the same name are replaced atomically.
- Of a picture it cannot open (a cut WebP, a page of words saved as `.jpg`) the
  tool only says "decode image … failed" and ends with code 0. Such a page is
  marked `unreadable`, is not tried twice, and goes into the edition as it is;
  the person is told which one it was. Any other failure still ends the chapter.
- Cancelling kills the active process (a `taskkill /T /F` fallback follows if
  it does not exit), deletes that page's partial file, and leaves already
  finished pages alone. A queued job is dropped immediately.
- Only one upscaler process runs at a time over all jobs; additional jobs wait
  in a queue.
- The tool dies (exit code 0xC0000409) when the *folder it writes to* has letters
  outside Windows' old code page: a work called رواية or 漫画, or an Arabic user
  name in the path. Reading from such folders is fine. The engine then lets it
  write into a plain folder (the temp folder, or `C:\Users\Public\Manga Shelf`)
  and moves each finished page, also to another drive.

## Progress shape

`UpscaleProgress` carries `id`, `phase`, `fileIndex` (0-based), `fileCount`,
`file`, `fileProgress` (0–100 for the current page), `progress` (0–100 for the
job), plus `output` or `error` when relevant. Phases:

`running` → `file-done` / `file-error` per page → `done`, `failed` or
`cancelled`. The final event has `progress: 100` for `done`/`failed`, and the
last completed fraction for `cancelled`.

## Main-process use and tests

```ts
const engine = new UpscalerEngine({
  executable,       // resolveUpscalerLocation(...).executable
  modelsDir,        // resolveUpscalerLocation(...).modelsDir
  tempDir,          // scratch for the 16×16 probe
  onProgress        // broadcast over IPC
})
```

`detectUpscaler()` caches a successful probe for five minutes. `start()` validates the
whole request before spawning anything; unsafe paths are rejected with a
friendly `Error`.

```powershell
npm test                                  # parser, path validation, fake-executable queue/cancel
npm run typecheck
node tests/e2e/upscaler-smoke.mjs         # real GPU: 3 pages at 2x + cancel
```

The e2e smoke test is intentionally **not** part of `npm run test:e2e`; it
needs the downloaded tool and a Vulkan GPU.

## Chapter feature (UI)

- **Page extraction.** Image folders and CBZ/ZIP chapters are read by the main
  process. PDF pages are rendered by the renderer with pdf.js at native size
  (1 pt = 1 px, long edge capped at 6000 px), encoded as PNG and sent to the
  main process one page at a time. The full PDF never crosses IPC.
- **Output.** Pages become JPEG (`-f jpg`, roughly quality 90–92) in
  `<output folder>/<Series>/<Chapter>/`. The default output folder is
  `Manga Shelf Upscaled` next to the user's Pictures folder, or in the home folder
  where Windows keeps Pictures in OneDrive (it would all be sent to the cloud);
  Settings can change it. It is never inside a manga folder. Jobs write into a hidden
  `.upscaling/<job id>` scratch folder beside the result and publish it only
  when every page succeeded, so cancelling leaves no partial edition.
- **Whose folder it is** (`src/main/upscale-folders.ts`). The output folder may
  hold anything, so a folder counts as a chapter's own only when the library
  says so. A `<Series>` folder that is not known to be this work's gets a twin
  with the end of the series id (`Berserk (a1b2c3)`): two works of one title,
  or other scans that already lie there, never mix. Making a chapter again
  moves its older edition to the Recycle Bin; where that is not possible the
  new one is put beside it (`Chapter 1 (2)`). The scratch folder is worked out
  from the result folder and never read from the saved queue, and a saved job
  whose result does not lie at `<output>/<Series>/<Chapter>` is dropped.
- **Edition.** A finished chapter is added to `library.json` as an image-folder
  variant named `upscaled` (label "Upscaled") with `absolutePath` set. Variants
  without `absolutePath` keep the historical `series.rootPath + file` layout;
  old library files still load.
- **Queue.** `upscale-jobs.json` in userData stores queued, running and finished
  jobs. On startup, `running`/`paused` jobs become `queued` and are extracted
  again from the start. The queue is loaded in `UpscaleJobManager`; PDF jobs
  wait for the renderer to register its page handler.
- **Robustness.** Free space is checked before a job starts (192 MB at least, more for large sources and PDF pages), a missing source chapter fails with a friendly
  message, a tool crash retries the page once and then marks it failed while
  the remaining pages run, and a chapter with any failed page is not published
  as an edition.
- **Reading.** While page renders are in flight the renderer tells the main
  process (`upscale:reading`) and the engine pauses between pages; the
  Real-ESRGAN child also runs at below-normal process priority.

`node tests/e2e/upscale-feature.mjs` covers the feature with real GPU output:
it copies chapters into `.tmp`, upscales an image-folder chapter through the
UI, cancels a PDF job, and restarts the app to resume a queued chapter.

## Enhance while reading (reader toggle)

The main way to get sharper pages. The reader's **Enhance** button (key **E**, listed in the `?` sheet) is remembered in `settings.json` (`enhanceWhileReading: true`; absent = off). Whole-chapter upscaling above still works but now lives in "More" menus (volume page and reader toolbar), and in the menu of each chapter ("…" at its row, or the right mouse button). On the row itself it lay on the page count, where people press to go on reading.

How it works:
- The page always renders normally first. `src/renderer/src/reader/useEnhance.ts` plans the pages on screen plus a short look-ahead in reading order (`src/shared/enhance.ts`: spread mode = the next spread, single page and vertical = the next three pages) and asks the main process (`enhance:request`) for those that are shown **larger than their native pixels** (`needsEnhance`, 5 % margin). A page shown at or below native size is never enhanced. PDF native size is the page size in points (these scans are 1 pt = 1 px, as for chapter upscaling).
- `src/main/enhance.ts` (`EnhanceManager`) answers cache hits at once and queues the rest. Pages on screen go first in one engine run, the look-ahead pages follow in a second run. Folder and CBZ pages are copied or extracted into `userData/enhance-cache/.work/<run>`; PDF pages are rendered at native size by the app window through the same `upscale:pdf-page-request` bridge chapter jobs use. A request for another chapter, the toggle going off or leaving the reader cancels stale work.
- The shared `UpscalerEngine` runs the work as an `interactive` job: it goes before queued chapter jobs, ignores the "reader is rendering" pause, runs between two pages of a running chapter job (so there is still only one tool process), and processes several pages in **one tool run** (folder mode, the model loads once). Pages the folder run did not write fall back to the normal one-page path. The GPU probe never starts while a job is running.
- Output: `realesr-animevideov3` ×2, JPEG, cached in `userData/enhance-cache/<sha1>.jpg`. The name hashes the source path, file size and mtime, page, model and scale, so an edited chapter is enhanced again. `src/main/enhance-cache.ts` keeps a size-capped LRU (default 1.5 GB) rebuilt from the files at start; a used page gets its mtime bumped. Settings shows the size under "Sharpened pages" and has a "Clear" button there.
- Files are served at `manga://enhanced/<40 hex>.jpg`; only names of that exact shape are accepted, so nothing outside the cache folder can be reached.
- `src/renderer/src/reader/EnhancedLayer.tsx` lays the decoded image over the page canvas (the canvas is never replaced). A copy that is ready when a page appears shows in the same frame; one that arrives while the page is on screen fades in over 350 ms (no fade with reduced motion, nor in the light look). The page-turn leaf is painted from the enhanced copy too, so turning never flashes the plain page. A small chip above the page counter says "Enhancing…", "Enhanced", "Full detail" (nothing to do) or "Not enhanced" (failed).
- Failures never block reading: the page stays normal and at most one small notice is shown per session. Without a usable upscaler (no Vulkan GPU, tool or models missing) the button is disabled with the probe's reason as its tooltip.

Tests: `tests/enhance-cache.test.ts` (keys, LRU eviction, size cap, start-up scan), `tests/enhance-plan.test.ts` (look-ahead planning and the native-size rule), `tests/enhance.test.ts` (engine priority and batching, manager with the fake engine, source validation), and `tests/e2e/live-enhance.mjs`. The e2e runs without a GPU: development builds accept `MANGA_SHELF_FAKE_UPSCALER=<script>` (run with `ELECTRON_RUN_AS_NODE`) and `MANGA_SHELF_FAKE_UPSCALER_MODELS=<folder>`; `tests/fixtures/fake-upscaler.mjs` copies pages and understands `MANGA_SHELF_FAKE_UPSCALER_FAIL`, `_DELAY_MS` and `_LOG`. Packaged builds ignore these variables.
