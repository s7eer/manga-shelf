/** A cover beside the name of its work: whole, on a grey ground until it has come, and the name printed where there is none. */
import { useState } from 'react'
import { PrintedName } from '../components/PrintedName'

export function WholeCover({ src, title }: { src: string | null; title: string }) {
  const [broken, setBroken] = useState<string | null>(null), [here, setHere] = useState<string | null>(null)
  if (!src || src === broken) return <PrintedName title={title} />
  return <img className={`cover-art${here === src ? '' : ' is-away'}`} src={src} alt="" draggable={false} decoding="async" onLoad={() => setHere(src)} onError={() => setBroken(src)} />
}
