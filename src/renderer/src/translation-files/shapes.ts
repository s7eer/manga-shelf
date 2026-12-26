/** Width by height of the pages of a chapter. The lists and documents the reader keeps open are left alone: here many chapters are looked at once. */
import type { PageSize } from '../pdf/renderer'
import { openDocument } from '../pdf/documents'
import { fetchPageList, isImageSource, pageBitmap } from '../pdf/sources'
import { webImageSrc } from '../state/sources'

const shapeOf = ({ width, height }: PageSize): number => (width > 0 && height > 0 ? width / height : 0)

/** Of a file or a folder of pictures. 0 for a page that cannot be opened. */
export async function shapesOnDisk(url: string): Promise<number[]> {
  if (isImageSource(url)) {
    const { pages } = await fetchPageList(url)
    const shapes: number[] = []
    for (const { url: page, width, height } of pages) {
      shapes.push(width && height ? width / height : await pageBitmap(page).then((picture) => { const shape = shapeOf(picture); picture.close(); return shape }, () => 0))
    }
    return shapes
  }
  const { doc } = await openDocument(url)
  try {
    const shapes: number[] = []
    for (let page = 1; page <= doc.numPages; page++) shapes.push(shapeOf((await doc.getPage(page)).getViewport({ scale: 1 })))
    return shapes
  } finally {
    await doc.loadingTask.destroy().catch(() => {})
  }
}

/** A page that has not come after this long is one nobody knows the shape of. */
const PATIENCE_MS = 20_000

const pictureShape = (address: string): Promise<number> => new Promise((resolve) => {
  const image = new Image()
  const finish = (shape: number): void => {
    window.clearTimeout(timer)
    image.onload = image.onerror = null
    image.src = ''
    resolve(shape)
  }
  const timer = window.setTimeout(() => finish(0), PATIENCE_MS)
  image.onload = () => finish(shapeOf({ width: image.naturalWidth, height: image.naturalHeight }))
  image.onerror = () => finish(0)
  image.src = webImageSrc(address)
})

/** Of a chapter on a site, as far as its pictures are here. With `load` the others are fetched: only for a chapter that somebody reads now. */
export async function shapesOnSite(images: readonly string[], load = false): Promise<number[]> {
  const known = await window.mangaShelf.pictureSizes([...images]).catch(() => [])
  // What only the site says of a picture can be the size of the first one, said of all.
  const shapes = images.map((_, at) => { const size = known[at]; return size && !size.stated ? shapeOf(size) : 0 })
  return load ? Promise.all(shapes.map((shape, at) => shape || pictureShape(images[at]))) : shapes
}
