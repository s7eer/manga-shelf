/** The colour of the work that is being read, out of its picture on Home: for whoever lets the app take it on (state/look.ts). */
import { useEffect } from 'react'
import { mainColour } from '../../../shared/look/colour'
import { tellWorkColour } from '../state/look'

const SIDE = 64
/** Each picture is looked at once while the app is open. */
const seen = new Map<string, Promise<string | null>>()

async function colourOf(source: string): Promise<string | null> {
  const bitmap = await createImageBitmap(await (await fetch(source)).blob(), { resizeWidth: SIDE, resizeHeight: SIDE, resizeQuality: 'medium' })
  const context = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return mainColour(context.getImageData(0, 0, SIDE, SIDE).data)
}

export function useWorkColour(picture: string | null): void {
  useEffect(() => {
    if (!picture) return
    let gone = false
    const looking = seen.get(picture) ?? colourOf(picture)
    seen.set(picture, looking)
    looking.then((colour) => { if (!gone) tellWorkColour(colour) }, () => { seen.delete(picture) })
    return () => { gone = true }
  }, [picture])
}
