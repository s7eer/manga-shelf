import { useEffect, useRef } from 'react'

/** A picture of the book over the whole window. Any press, or Escape, puts it back. */
export function PictureView({ picture, onClose }: { picture: { src: string; alt: string } | null; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (picture && dialog && !dialog.open) dialog.showModal()
  }, [picture])
  if (!picture) return null
  return (
    <dialog ref={ref} className="novel-zoom" aria-label={picture.alt || 'The picture'} onClose={onClose} onClick={() => ref.current?.close()}>
      <img src={picture.src} alt={picture.alt} />
    </dialog>
  )
}
