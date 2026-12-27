import type { LanguageId } from '../../../shared/languages/index'
import type { TranslatedLine } from '../../../shared/translate'
import type { Placement } from './bubbles'
import type { CleanAnswer, CleanRequest } from './clean-worker'

/** Taking the old lettering off a page can take half a second on a slow PC. It is done beside the window, so that pages go on turning meanwhile. */

/** Without a page for so long, the helper goes. */
const IDLE_MS = 20_000
/** Far longer than any page takes. A helper that has not answered by then never will, and the pages after this one wait for it. */
const GIVE_UP_MS = 45_000

let worker: Worker | null = null
let going = 0
let last: Promise<unknown> = Promise.resolve()

function helper(): Worker {
  window.clearTimeout(going)
  return worker ??= new Worker(new URL('./clean-worker.ts', import.meta.url), { type: 'module' })
}

function dismiss(): void {
  worker?.terminate()
  worker = null
}

function ask({ width, height, data }: ImageData, lines: TranslatedLine[], unit: number, hasTitles: boolean, language: LanguageId): Promise<Placement[]> {
  let timer = 0
  return new Promise<Placement[]>((resolve, reject) => {
    const one = helper()
    // It could not start, or it broke: nothing more comes from it.
    const giveUp = (why?: string): void => { dismiss(); reject(new Error(why || 'The page could not be prepared for translation.')) }
    timer = window.setTimeout(giveUp, GIVE_UP_MS)
    one.onmessage = ({ data: answer }: MessageEvent<CleanAnswer>) => { if ('error' in answer) reject(new Error(answer.error)); else resolve(answer.placements) }
    one.onerror = (event) => { event.preventDefault(); giveUp(event.message) }
    const request: CleanRequest = { page: { width, height, data }, lines, unit, hasTitles, language }
    one.postMessage(request, [data.buffer as ArrayBuffer])
  }).finally(() => window.clearTimeout(timer))
}

/**
 * Says for each line where it goes, with the piece of the page that has to be laid under it. The picture is used up. One page after the other.
 * `hasTitles`: it can be a cover or a title page. `language`: that of the lines.
 */
export function cleanPage(image: ImageData, lines: TranslatedLine[], unit: number, hasTitles: boolean, language: LanguageId = 'ar'): Promise<Placement[]> {
  const run = last.then(() => ask(image, lines, unit, hasTitles, language)).finally(() => { going = window.setTimeout(dismiss, IDLE_MS) })
  last = run.catch(() => {})
  return run
}
