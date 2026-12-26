import { useEffect, useRef, useState } from 'react'

/** A picture of the book over the whole window. Any press, or Escape, puts it back. */
export function PictureView({ picture, onClose }: { picture: { src: string; alt: string } | null; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  /** Its shape, once it is there: so large that it fills the window, and no larger. */
  const [shape, setShape] = useState<{ of: string; ratio: number } | null>(null)
  useEffect(() => {
    const dialog = ref.current
    if (picture && dialog && !dialog.open) dialog.showModal()
  }, [picture])
  if (!picture) return null
  const there = shape?.of === picture.src
  return (
    <dialog ref={ref} className="novel-zoom" aria-label={picture.alt || 'The picture'} onClose={onClose} onClick={() => ref.current?.close()}>
      <img src={picture.src} alt={picture.alt} data-there={there || undefined} style={there ? { width: `min(100vw, ${shape.ratio * 100}dvh)`, height: 'auto' } : undefined}
        onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => { if (naturalWidth && naturalHeight) setShape({ of: picture.src, ratio: naturalWidth / naturalHeight }) }} />
    </dialog>
  )
}
