import { useEffect, useRef, useState } from 'react'
import type { Lettering } from '../../../shared/translate-prefs'
import { preparePage } from '../translate/bubbles'
import { pageUnit } from '../translate/fit'
import { drawLettering, loadLettering } from '../translate/lettering'
import { canvasOf, samplePage, type SamplePage } from './sample-page'

/** A translated page in the chosen font and size, drawn the same way as in the reader. */
export function LetteringPreview({ font, size }: Lettering) {
  const target = useRef<HTMLCanvasElement>(null)
  const [sample, setSample] = useState<SamplePage | null>(null)
  useEffect(() => {
    let gone = false
    void samplePage().then((page) => { if (!gone) setSample(page) })
    return () => { gone = true }
  }, [])

  useEffect(() => {
    if (!sample) return
    let gone = false
    void loadLettering({ font, size }).then(() => {
      const canvas = target.current
      if (gone || !canvas) return
      const { width, height } = sample.picture
      const cleaned = canvasOf(width, height)
      cleaned.ctx.drawImage(sample.picture, 0, 0)
      const pixels = cleaned.ctx.getImageData(0, 0, width, height)
      const placements = preparePage(pixels, sample.lines, () => {})
      cleaned.ctx.putImageData(pixels, 0, 0)
      canvas.width = width * 2
      canvas.height = height * 2
      const ctx = canvas.getContext('2d')!
      ctx.scale(2, 2)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(cleaned.canvas, 0, 0)
      drawLettering(ctx, placements, { font, size }, pageUnit(width, height))
      canvas.dataset.drawn = `${font}-${size}`
    })
    return () => { gone = true }
  }, [sample, font, size])

  return (
    <aside className="set-preview" aria-label="Preview">
      <p className="micro">{sample?.own ? 'Preview, from a chapter you translated' : 'Preview'}</p>
      <canvas ref={target} data-testid="lettering-preview" role="img" aria-label="A page in the chosen lettering" />
    </aside>
  )
}
