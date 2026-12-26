import { useEffect, useRef, useState } from 'react'
import { DEFAULT_TRANSLATE_PREFS } from '../../../shared/translate-prefs'
import type { UpscalerModelChoice } from '../../../shared/types'
import { letterPage } from '../translate/letter-page'
import { samplePage } from './sample-page'

/** The part of the page that is shown, as shares of it. */
const PART = { left: 0.42, top: 0.06, width: 0.52, height: 0.24 }
const SHOWN = 1000

/** Draw the same part of a page, whatever its size, as large. */
function drawPart(canvas: HTMLCanvasElement | null, picture: CanvasImageSource & { width: number; height: number }): void {
  if (!canvas) return
  const width = picture.width * PART.width, height = picture.height * PART.height
  canvas.width = SHOWN
  canvas.height = Math.round((SHOWN * height) / width)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, picture.width * PART.left, picture.height * PART.top, width, height, 0, 0, canvas.width, canvas.height)
}

/** Part of a page before and after the real upscaler, with the chosen model. */
export function UpscalePreview({ model }: { model: UpscalerModelChoice }) {
  const before = useRef<HTMLCanvasElement>(null)
  const after = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'working' | 'ready' | 'failed'>('working')
  useEffect(() => {
    let gone = false
    setState('working')
    const run = async (): Promise<void> => {
      const sample = await samplePage()
      // The balloons of the drawn page are empty: without its words both pictures would look alike.
      const picture = sample.own ? sample.picture : await letterPage(sample.picture, sample.lines, DEFAULT_TRANSLATE_PREFS, 1)
      if (gone) return
      drawPart(before.current, picture)
      const jpeg = await new Promise<Blob | null>((resolve) => picture.toBlob(resolve, 'image/jpeg', 0.88))
      if (!jpeg || gone) return
      const made = await window.mangaShelf.tryUpscale(new Uint8Array(await jpeg.arrayBuffer()))
      const bitmap = await createImageBitmap(new Blob([made as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
      if (!gone) {
        drawPart(after.current, bitmap)
        setState('ready')
      }
      bitmap.close()
    }
    void run().catch(() => { if (!gone) setState('failed') })
    return () => { gone = true }
  }, [model])

  return (
    <aside className="set-preview" aria-label="Before and after" data-testid="upscale-preview" data-state={state} data-model={model}>
      <p className="micro">Before</p>
      <canvas ref={before} role="img" aria-label="Part of a page before upscaling" />
      <p className="micro">{state === 'ready' ? 'After' : state === 'working' ? 'After: upscaling…' : 'The upscaler could not make an example.'}</p>
      <canvas ref={after} role="img" aria-label="The same part after upscaling" hidden={state === 'failed'} className={state === 'working' ? 'is-waiting' : undefined} />
    </aside>
  )
}
