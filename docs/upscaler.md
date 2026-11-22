# Upscaling engine

Main-process engine plus the chapter upscaling feature. It wraps the official
**Real-ESRGAN ncnn Vulkan** build (`realesrgan-ncnn-vulkan.exe`) and upscales
page images. `upscaler.ts` is the low-level engine (queue, progress, cancel, GPU
probe); `upscale-jobs.ts` turns it into chapters: page extraction, a persistent
queue, output folders and the "Upscaled" edition. No React code lives in these
modules; the UI calls them over IPC.

## Install the tool once

```powershell
npm run fetch-tools
```

That downloads `realesrgan-ncnn-vulkan-20220424-windows.zip` from the Real-ESRGAN
GitHub release into `vendor/realesrgan/`, extracts it with Windows `tar`, and
prints the SHA-256 of the zip and the executable. `vendor/` is git-ignored; the
binary is never committed. Use `--force` to re-download.

`electron-builder.yml` copies `vendor/realesrgan` to `resources/realesrgan` as an
extra resource. `resolveUpscalerLocation()` picks:

| Build   | executable                                              |
| ------- | ------------------------------------------------------- |
| dev     | `<appPath>/vendor/realesrgan/realesrgan-ncnn-vulkan.exe` |
| packaged| `<process.resourcesPath>/realesrgan/realesrgan-ncnn-vulkan.exe` |

## Renderer API

The preload bridge exposes four methods on `window.mangaShelf`
(types in `src/shared/types.ts`):

```ts
getUpscalerStatus(): Promise<UpscalerStatus>
startUpscale(job: UpscaleJob): Promise<UpscaleJobResult>
cancelUpscale(id: string): Promise<boolean>
onUpscaleProgress(listener: (progress: UpscaleProgress) => void): () => void
```

Typical use:

```ts
const status = await window.mangaShelf.getUpscalerStatus()
if (!status.available) {
  showMessage(status.reason) // e.g. "No Vulkan GPU was found…"
  return
}
console.log(`Using ${status.gpuName ?? 'the Vulkan GPU'}`)

const job = {
  id: crypto.randomUUID(),
  inputs: pageFiles, // absolute image paths, in reading order
  outputDir: 'D:\\Enlarged\\A work\\ch1',
  model: 'realesr-animevideov3' as const, // default; x2 for manga
  scale: 2 as const                         // default
}

const unsubscribe = window.mangaShelf.onUpscaleProgress((progress) => {
  if (progress.id !== job.id) return // other windows/jobs may report here
  updateBar(progress.fileIndex, progress.fileCount, progress.fileProgress, progress.progress)
  if (progress.phase === 'file-error') showPageError(progress.file, progress.error)
})

const result = await window.mangaShelf.startUpscale(job)
unsubscribe()

if (result.cancelled) showCancelled()
else if (result.error) showFailure(result.error) // every page failed
else showDone(result.files.filter((file) => file.ok).length)
```

To cancel (for example from a Cancel button):

```ts
await window.mangaShelf.cancelUpscale(job.id) // false if the job already ended
```

`startUpscale` resolves after the **whole** job, not after the first page.
Progress is delivered through `onUpscaleProgress`; always unsubscribe when the
view unmounts.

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
- Cancelling kills the active process (a `taskkill /T /F` fallback follows if
  it does not exit), deletes that page's partial file, and leaves already
  finished pages alone. A queued job is dropped immediately.
- Only one upscaler process runs at a time over all jobs; additional jobs wait
  in a queue.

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
  `Manga Shelf Upscaled` next to the user's Pictures folder; Settings can
  change it. It is never inside a manga folder. Jobs write into a hidden
  `.upscaling/<job id>` scratch folder and only replace the final edition
  folder when every page succeeded, so cancelling leaves no partial edition.
- **Edition.** A finished chapter is added to `library.json` as an image-folder
  variant named `upscaled` (label "Upscaled") with `absolutePath` set. Variants
  without `absolutePath` keep the historical `series.rootPath + file` layout;
  old library files still load.
- **Queue.** `upscale-jobs.json` in userData stores queued, running and finished
  jobs. On startup, `running`/`paused` jobs become `queued` and are extracted
  again from the start. The queue is loaded in `UpscaleJobManager`; PDF jobs
  wait for the renderer to register its page handler.
- **Robustness.** Free space is checked before a job starts (192 MB minimum,
  plus a per-page estimate), a missing source chapter fails with a friendly
  message, a tool crash retries the page once and then marks it failed while
  the remaining pages run, and a chapter with any failed page is not published
  as an edition.
- **Reading.** While page renders are in flight the renderer tells the main
  process (`upscale:reading`) and the engine pauses between pages; the
  Real-ESRGAN child also runs at below-normal process priority.

`node tests/e2e/upscale-feature.mjs` covers the feature with real GPU output:
it copies chapters into `.tmp`, upscales an image-folder chapter through the
UI, cancels a PDF job, and restarts the app to resume a queued chapter.
