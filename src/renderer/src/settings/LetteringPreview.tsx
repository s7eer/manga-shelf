import { useEffect, useRef, useState } from 'react'
import type { Lettering } from '../../../shared/translate-prefs'
import { letterPage } from '../translate/letter-page'
import { samplePage, type SamplePage } from './sample-page'

/** A translated page in the chosen font and size, drawn the same way as in the reader. */
export function LetteringPreview({ font, size }: Lettering) {
  const target = useRef<HTMLCanvasElement>(null)
  const [sample, setSample] = useState<SamplePage | null>(null)
  useEffect(() => {
    let gone = false
    // Once the settings themselves are there: lettering a page takes a moment of the window's own time.
    const calm = window.requestIdleCallback(() => void samplePage().then((page) => { if (!gone) setSample(page) }), { timeout: 1000 })
    return () => { gone = true; window.cancelIdleCallback(calm) }
  }, [])

  useEffect(() => {
    if (!sample) return
    let gone = false
    void letterPage(sample.picture, sample.lines, { font, size }, 2).then((made) => {
      const canvas = target.current
      if (gone || !canvas) return
      canvas.width = made.width
      canvas.height = made.height
      canvas.getContext('2d')!.drawImage(made, 0, 0)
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
