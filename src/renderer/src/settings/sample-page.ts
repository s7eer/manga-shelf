import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { TranslatedLine } from '../../../shared/translate'
import { hasBackend } from '../state/library'

/** The page the settings show their choices on: one the reader translated, or a plain drawn one. */
export interface SamplePage {
  picture: HTMLCanvasElement
  lines: TranslatedLine[]
  /** From a chapter the reader translated, not the drawn example. */
  own: boolean
}

const canvasOf = (width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
}

function drawnPage(language: LanguageId): SamplePage {
  const { canvas, ctx } = canvasOf(740, 1060)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 740, 1060)
  ctx.lineWidth = 5
  ctx.strokeStyle = '#111'
  const panel = (x: number, y: number, w: number, h: number, shade: string): void => {
    ctx.fillStyle = shade
    ctx.fillRect(x, y, w, h)
    ctx.strokeRect(x, y, w, h)
  }
  const bubble = (x: number, y: number, rx: number, ry: number): void => {
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  panel(30, 30, 680, 320, '#c9ccd1')
  panel(30, 380, 330, 300, '#8f949c')
  panel(390, 380, 320, 300, '#dfe1e4')
  panel(30, 710, 680, 320, '#b3b7bd')
  bubble(540, 170, 140, 105)
  bubble(150, 230, 95, 80)
  bubble(195, 520, 110, 115)
  bubble(550, 500, 125, 85)
  bubble(520, 870, 155, 110)
  const line = (text: string, x: number, y: number): TranslatedLine => ({ text, box: [(x - 60) / 740, (y - 30) / 1060, (x + 60) / 740, (y + 30) / 1060] })
  const spots: [number, number][] = [[540, 170], [150, 230], [195, 520], [550, 500], [520, 870]]
  return {
    picture: canvas,
    own: false,
    lines: languageOf(language).samplePage.slice(0, spots.length).map((text, at) => line(text, ...spots[at]))
  }
}

async function ownPage(language: LanguageId): Promise<SamplePage | null> {
  const saved = hasBackend() ? await window.mangaShelf.loadTranslationSample(language) : null
  if (!saved) return null
  const bitmap = await createImageBitmap(new Blob([saved.jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  const { canvas, ctx } = canvasOf(bitmap.width, bitmap.height)
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return { picture: canvas, lines: saved.lines, own: true }
}

export const samplePage = async (language: LanguageId = 'ar'): Promise<SamplePage> => (await ownPage(language).catch(() => null)) ?? drawnPage(language)
