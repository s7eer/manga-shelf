import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/main/library-store'
import { defaultOutputRoot } from '../src/main/upscale-folders'
import { variantLabel } from '../src/shared/scan-rules'
import type { Chapter, Variant } from '../src/shared/types'
import {
  UPSCALED_VARIANT_NAME,
  folderNameOf,
  mergeVariantLists,
  upscaledVariant,
  variantSourcePath,
  withUpscaledVariant
} from '../src/shared/variants'

describe('where enlarged chapters go when nobody has chosen a folder', () => {
  const home = 'C:\\Users\\me'
  it('is beside Pictures', () => {
    expect(defaultOutputRoot({ pictures: 'C:\\Users\\me\\Pictures', home, env: { OneDrive: 'C:\\Users\\me\\OneDrive' } })).toBe('C:\\Users\\me\\Manga Shelf Upscaled')
    expect(defaultOutputRoot({ pictures: 'D:\\Friend\\Pictures', home, env: {} })).toBe('D:\\Friend\\Manga Shelf Upscaled')
  })
  it('but never in OneDrive, which would send them to its cloud', () => {
    for (const pictures of ['C:\\Users\\me\\OneDrive\\الصور', 'C:\\Users\\me\\OneDrive - A School\\Pictures', 'E:\\Cloud\\Pictures']) {
      expect(defaultOutputRoot({ pictures, home, env: { OneDriveConsumer: 'e:\\cloud' } }), pictures).toBe('C:\\Users\\me\\Manga Shelf Upscaled')
    }
  })
})

describe('variant paths', () => {
  it('keeps the historical series-relative layout', () => {
    expect(variantSourcePath('C:\\Manga\\Tokyo Ghoul', 'ch1.pdf')).toBe('C:\\Manga\\Tokyo Ghoul\\ch1.pdf')
    expect(variantSourcePath('C:\\Manga\\Tokyo Ghoul\\', 'Chapter 2')).toBe('C:\\Manga\\Tokyo Ghoul\\Chapter 2')
  })

  it('uses absolutePath for editions outside the series root', () => {
    const path = 'D:\\Manga Shelf Upscaled\\Tokyo Ghoul\\Chapter 1'
    expect(variantSourcePath('C:\\Manga\\Tokyo Ghoul', 'Chapter 1', path)).toBe(path)
    expect(variantSourcePath('C:\\Manga\\Tokyo Ghoul', 'ch1.pdf', 'D:\\elsewhere\\ch1.pdf')).toBe('D:\\elsewhere\\ch1.pdf')
  })

  it('builds an image-folder variant named upscaled with a friendly label', () => {
    const variant = upscaledVariant('D:\\Out\\Series\\Chapter 12', 20, [3, 7])
    expect(variant).toMatchObject({
      name: UPSCALED_VARIANT_NAME,
      file: 'Chapter 12',
      kind: 'images',
      absolutePath: 'D:\\Out\\Series\\Chapter 12',
      pageCount: 20,
      widePages: [3, 7]
    })
    expect(variantLabel(variant.name)).toBe('Upscaled')
  })

  it('replaces an older upscaled edition and leaves other variants alone', () => {
    const chapter: Chapter = {
      key: '12',
      number: 12,
      label: 'Chapter 12',
      file: 'ch12.pdf',
      variants: [
        { name: 'color', file: 'ch12-color.pdf' },
        { name: 'upscaled', file: 'old', kind: 'images', absolutePath: 'D:\\Old\\12' }
      ]
    }
    const next = withUpscaledVariant(chapter, 'D:\\New\\12', 18, [2])
    expect(next.variants.map((variant) => variant.name)).toEqual(['color', 'upscaled'])
    expect(next.variants[1].absolutePath).toBe('D:\\New\\12')
    expect(next.variants[1].pageCount).toBe(18)
    expect(next.pageCount).toBeUndefined()
  })

  it('keeps external editions when a folder rescan replaces the variants', () => {
    const scanned: Variant[] = [{ name: 'color', file: 'ch12-color.pdf' }]
    const old: Variant[] = [
      { name: 'color', file: 'ch12-color.pdf' },
      { name: 'upscaled', file: 'Chapter 12', kind: 'images', absolutePath: 'D:\\Out\\Chapter 12' }
    ]
    expect(mergeVariantLists(scanned, old).map((variant) => variant.name)).toEqual(['color', 'upscaled'])
    expect(mergeVariantLists(scanned, old)[1].absolutePath).toBe('D:\\Out\\Chapter 12')
    // A scanned variant always wins over an old entry with the same name.
    expect(mergeVariantLists([{ name: UPSCALED_VARIANT_NAME, file: 'local' }], old)).toHaveLength(1)
  })

  it('shows the last folder segment as the variant file name', () => {
    expect(folderNameOf('D:\\Out\\Series\\Chapter 3')).toBe('Chapter 3')
    expect(folderNameOf('/mnt/out/Series/Chapter 3/')).toBe('Chapter 3')
    expect(folderNameOf('')).toBe('upscaled')
  })
})

describe('library persistence of absolute variants', () => {
  it('keeps absolutePath when loading a new library', () => {
    const library = normalizeLibrary({
      version: 1,
      series: [
        {
          id: 's1',
          title: 'Series',
          rootPath: 'C:\\Manga\\Series',
          volumeMap: null,
          spreadOffset: false,
          readingDirection: 'rtl',
          chapters: [
            {
              key: '1',
              number: 1,
              label: 'Chapter 1',
              file: 'ch1.pdf',
              variants: [
                { name: 'upscaled', file: 'Chapter 1', kind: 'images', absolutePath: 'D:\\Out\\Chapter 1', pageCount: 12 }
              ]
            }
          ]
        }
      ]
    })
    const variant = library.series[0].chapters[0].variants[0]
    expect(variant.absolutePath).toBe('D:\\Out\\Chapter 1')
    expect(variant.kind).toBe('images')
    expect(variant.pageCount).toBe(12)
  })

  it('still loads old library.json files without absolutePath', () => {
    const library = normalizeLibrary({
      version: 1,
      series: [
        {
          id: 's1',
          title: 'Series',
          rootPath: 'C:\\Manga\\Series',
          chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'ch1.pdf', variants: [{ name: 'color', file: 'ch1-color.pdf' }] }]
        }
      ]
    })
    const variant = library.series[0].chapters[0].variants[0]
    expect(variant).toEqual({ name: 'color', file: 'ch1-color.pdf', pageCount: undefined, widePages: undefined })
    expect('absolutePath' in variant).toBe(false)
  })
})
