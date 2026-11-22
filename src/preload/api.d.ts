import type { MangaShelfApi } from '../shared/types'

declare global {
  interface Window {
    mangaShelf: MangaShelfApi
  }
}

export {}
