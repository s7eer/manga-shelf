import { useEffect, useRef } from 'react'

/**
 * A soft wash of a picture's colours behind a page's head. The picture is drawn
 * a few pixels wide and stretched, which costs nothing; a CSS blur this size is
 * slow without a graphics card.
 */
export function Glow({ image }: { image: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!image) return
    const picture = new Image()
    let live = true
    picture.onload = () => {
      const context = canvas.current?.getContext('2d')
      if (!live || !context) return
      context.imageSmoothingQuality = 'high'
      context.drawImage(picture, 0, picture.naturalHeight * 0.1, picture.naturalWidth, picture.naturalHeight * 0.5, 0, 0, 14, 7)
    }
    picture.src = image
    return () => { live = false }
  }, [image])
  return <canvas ref={canvas} className="glow" width={14} height={7} aria-hidden="true" />
}
