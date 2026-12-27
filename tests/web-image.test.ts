/** Which copy of a cover is asked for. */
import { expect, it } from 'vitest'
import { COPY, forWidth, webImageSrc } from '../src/renderer/src/state/web-image'

it('a cover is asked for in the copy that is sharp enough where it stands', () => {
  const card = webImageSrc('https://a.test/1.jpg?w=480', COPY.card)
  expect(card).toBe('manga://web/https%3A%2F%2Fa.test%2F1.jpg%3Fw%3D480?w=480')
  expect(forWidth(card, 150)).toBe('manga://web/https%3A%2F%2Fa.test%2F1.jpg%3Fw%3D480?w=240')
  expect(forWidth(card, 250)).toMatch(/\?w=240$/)
  // On a screen of twice the density the same strip needs twice the dots.
  expect(forWidth(card, 300)).toBe(card)
})
it('a picture that is no card stays as it is', () => {
  for (const src of ['manga://web/https%3A%2F%2Fa.test%2F1.jpg', webImageSrc('https://a.test/1.jpg', COPY.large), 'manga://cover/1.jpg']) expect(forWidth(src, 100)).toBe(src)
})
