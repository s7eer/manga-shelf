import { useEffect, useRef } from 'react'
import { pictureFailed } from '../pdf/thumbnails'

type Paint = (ctx: CanvasRenderingContext2D, image: HTMLImageElement) => void

/** Fill the canvas with the picture, cut to its shape, `from` of the spare height down. */
const fill = (ctx: CanvasRenderingContext2D, image: HTMLImageElement, from: number, edge = 0): void => {
  const width = ctx.canvas.width + edge * 2, height = ctx.canvas.height + edge * 2
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale
  ctx.drawImage(image, (width - w) / 2 - edge, (height - h) * from - edge, w, h)
}
const paintGlow: Paint = (ctx, image) => {
  ctx.filter = 'blur(9px) saturate(1.9)'
  fill(ctx, image, 0.35, 20)
}
const paintCover: Paint = (ctx, image) => {
  ctx.imageSmoothingQuality = 'high'
  fill(ctx, image, 0.5)
}

function Painted({ url, paint, className, width, height }: { url: string | null; paint: Paint; className: string; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!url) return
    let gone = false
    const image = new Image()
    image.onload = () => {
      const ctx = ref.current?.getContext('2d')
      if (gone || !ctx) return
      paint(ctx, image)
      ctx.canvas.dataset.ready = ''
    }
    // Not part of the page, so nobody else hears of it.
    image.onerror = () => pictureFailed(url)
    image.src = url
    return () => { gone = true }
  }, [url, paint])
  return <canvas key={url} className={className} ref={ref} width={width} height={height} aria-hidden="true" />
}

/** The colours of the cover as a soft light. A tiny blurred picture, stretched: a live blur this wide is slow to draw. */
export const HeroGlow = ({ url }: { url: string | null }) => <Painted url={url} paint={paintGlow} className="hero-glow" width={240} height={60} />

/** The cover itself, made smaller carefully: left to the page, the fine lines of a large cover turn rough. */
export const HeroCover = ({ url }: { url: string }) => <Painted url={url} paint={paintCover} className="hero-picture" width={448} height={672} />
