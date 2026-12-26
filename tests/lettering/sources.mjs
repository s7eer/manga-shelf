/** Stands in for the readers of archives, documents and sites: a page is a picture with an address. */
export const isImageSource = () => true
export const imagePages = async () => []
export const pageBitmap = async (url) => createImageBitmap(await (await fetch(url)).blob())
export const pageRenderer = {}
export const webImageSrc = (url) => url
/** No page is turned. */
export const pageTurns = { at: () => 0 }
