import { describe, expect, it } from 'vitest'
import { volumeFromFileName } from '../src/main/covers'

describe('cover file names', () => {
  it('reads the volume number', () => {
    expect(volumeFromFileName('vol01.jpg')).toBe(1)
    expect(volumeFromFileName('Volume 4.png')).toBe(4)
    expect(volumeFromFileName('Tokyo Ghoul re v12.webp')).toBe(12)
    expect(volumeFromFileName('tokyo-ghoul-re-vol-16.jpeg')).toBe(16)
    expect(volumeFromFileName('7.jpg')).toBe(7)
    expect(volumeFromFileName('cover.jpg')).toBeNull()
  })
})
