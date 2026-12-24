/** Letters the table in day-page.ts does not know are drawn once and measured. */
import { measureWith } from './day-page'

let pen: CanvasRenderingContext2D | null = null
measureWith((text) => {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = "400 100px 'Dela Gothic One', 'Readex Pro', system-ui, sans-serif"
  return pen.measureText(text).width / 100
})
