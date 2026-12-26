import { beforeEach, describe, expect, it, vi } from 'vitest'

let wishes: typeof import('../src/renderer/src/translation-files/wishes')
beforeEach(async () => { vi.resetModules(); wishes = await import('../src/renderer/src/translation-files/wishes') })

describe('what is asked of translation files', () => {
  it('waits until the window was fetched, and comes in its order', () => {
    const [fetched, answered] = [vi.fn(), vi.fn()]
    wishes.onFirstWish(fetched)
    expect(fetched).not.toHaveBeenCalled()
    wishes.wishFor({ path: '1' })
    wishes.wishFor({ path: '2' })
    expect(fetched).toHaveBeenCalled()
    const off = wishes.onWish(answered)
    wishes.wishFor({ path: '3' })
    expect(answered.mock.calls.map(([wish]) => wish.path)).toEqual(['1', '2', '3'])
    // Its listener is renewed now and then: nothing is lost in between.
    off()
    wishes.wishFor({ path: '4' })
    wishes.onWish(answered)
    expect(answered.mock.calls.map(([wish]) => wish.path)).toEqual(['1', '2', '3', '4'])
  })
  it('may come before anybody listens at all', () => {
    const fetched = vi.fn()
    wishes.wishFor({})
    wishes.onFirstWish(fetched)
    expect(fetched).toHaveBeenCalledTimes(1)
  })
  it('is taken out of dropped files, and says when others came along', () => {
    const answered = vi.fn()
    wishes.onWish(answered)
    expect(wishes.takeTranslations(['D:\\a.cbz', 'D:\\b.MangaTranslation'])).toEqual(['D:\\a.cbz'])
    expect(wishes.takeTranslations(['D:\\c.mangatranslation'])).toEqual([])
    expect(answered.mock.calls.map(([wish]) => wish)).toEqual([{ path: 'D:\\b.MangaTranslation', withOthers: true }, { path: 'D:\\c.mangatranslation', withOthers: false }])
  })
})
