/** The text of a novel that was read or saved, and the pictures in it: here again without its site. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LookupError } from '../src/main/lookup'
import { SiteTexts } from '../src/main/novel/site-texts'
import { SourceService } from '../src/main/sources/service'
import type { NovelText } from '../src/shared/novel'
import type { LookupErrorCode } from '../src/shared/online'
import { makePng } from './fixtures'

describe('the pictures of a novel that is saved', () => {
  const HOME = 'https://larkspur.example'
  const [one, two, elsewhere] = [`${HOME}/wp-content/uploads/a.png`, `${HOME}/wp-content/uploads/b.png`, 'https://i.gone.example/c.png']
  const image = (src: string) => ({ k: 'img' as const, src: `manga://web/${encodeURIComponent(src)}` })
  const chapter = (...pictures: string[]): NovelText => ({ title: 'T', blocks: [{ k: 'p', t: 'مشى ببطء.' }, ...pictures.map(image)], lang: 'ar', dir: 'rtl' })
  const folders: string[] = []
  afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
  /** The app with one site, whose answers can be changed, and what it keeps on the disk. */
  function app(text: NovelText, directory = mkdtempSync(join(tmpdir(), 'manga-novel-pictures-'))) {
    folders.push(directory)
    const site = { asked: [] as string[], refuses: new Map<string, LookupErrorCode>(), silent: false }
    const fetchImage = async (url: string) => {
      site.asked.push(url)
      const code = site.silent ? 'offline' : site.refuses.get(url)
      if (code) throw new LookupError(code)
      return { bytes: new Uint8Array(makePng(30, 40)), contentType: 'image/png' }
    }
    const connector = { info: { id: 'larkspur', name: 'Larkspur', baseUrl: HOME, language: 'ar' as const, hasSearch: true, novels: true }, imageHostSuffixes: ['larkspur.example'], novelChapter: async () => { if (site.silent) throw new LookupError('offline'); return text }, fetchImage }
    const texts = new SiteTexts(directory)
    const service = new SourceService({ connectors: [connector as never], texts })
    const save = () => service.novelChapter('larkspur', `${HOME}/?p=1`, { pin: true })
    const shows = async (url: string): Promise<boolean> => (await service.webImageResponse(url).catch(() => null))?.status === 200
    return { site, texts, service, save, shows, directory }
  }

  it('are here without a connection, also after a new start', async () => {
    const { site, texts, save, shows, directory } = app(chapter(one, two))
    expect(await save()).toMatchObject({ ok: true })
    expect(site.asked.sort()).toEqual([one, two])
    expect(await texts.isSaved(`${HOME}/?p=1`)).toBe(true)
    site.silent = true
    expect([await shows(one), await shows(two), await shows(elsewhere)]).toEqual([true, true, false])
    const next = app(chapter(), directory)
    next.site.silent = true
    expect(await next.service.novelChapter('larkspur', `${HOME}/?p=1`)).toMatchObject({ ok: true, value: { blocks: [{ k: 'p' }, image(one), image(two)] } })
    expect([await next.shows(one), await next.shows(two)]).toEqual([true, true])
    expect(next.service.webImageHosts()).toContain('larkspur.example')
    // Saved once more: nothing is asked for again.
    next.site.silent = false
    expect(await next.save()).toMatchObject({ ok: true })
    expect(next.site.asked).toEqual([])
  })
  it('that are gone, or lie with somebody who does not answer, do not take the text along', async () => {
    const { site, texts, save, shows } = app(chapter(one, two, elsewhere))
    site.refuses.set(one, 'not-found')
    site.refuses.set(elsewhere, 'offline')
    expect(await save()).toMatchObject({ ok: true })
    expect(await texts.isSaved(`${HOME}/?p=1`)).toBe(true)
    site.silent = true
    expect([await shows(one), await shows(two)]).toEqual([false, true])
  })
  it('that the site itself keeps silent about are waited for: the chapter is not called saved', async () => {
    const { site, texts, save } = app(chapter(one, two))
    site.refuses.set(two, 'timeout')
    expect(await save()).toMatchObject({ ok: false, error: 'timeout' })
    expect(await texts.isSaved(`${HOME}/?p=1`)).toBe(false)
    site.refuses.clear()
    expect(await save()).toMatchObject({ ok: true })
    // The first one was here already.
    expect(site.asked).toEqual([one, two, two])
  })
  it('come after a chapter that an earlier version saved without them, once it is opened', async () => {
    const { site, texts, service, shows } = app(chapter(one))
    await texts.pin(`${HOME}/?p=1`, chapter(one))
    await service.novelChapter('larkspur', `${HOME}/?p=1`)
    await vi.waitFor(async () => expect(await texts.picture(one)).not.toBeNull())
    site.silent = true
    expect(await shows(one)).toBe(true)
  })
})

describe('the source service with novels', () => {
  it('keeps the text it read, and reads it again without the site', async () => {
    let asked = 0
    const kept = new Map<string, unknown>()
    const text = { title: 'T', blocks: [{ k: 'p' as const, t: 'Hello.' }], lang: null, dir: 'ltr' as const }
    const connector = { info: { id: 'larkspur', name: 'Larkspur', baseUrl: 'https://larkspur.example', language: 'ar' as const, hasSearch: true, novels: true }, imageHostSuffixes: [], novelChapter: async () => { asked++; return text } }
    const service = new SourceService({ connectors: [connector as never], texts: { get: async (url) => (kept.get(url) as never) ?? null, keep: async (url, value) => { kept.set(url, value) }, pin: async (url, value) => { kept.set(`saved ${url}`, value); kept.set(url, value) } } })
    expect(await service.novelChapter('larkspur', 'https://larkspur.example/?p=1')).toEqual({ ok: true, value: text })
    expect(await service.novelChapter('larkspur', 'https://larkspur.example/?p=1')).toEqual({ ok: true, value: text })
    expect(asked).toBe(1)
    await service.novelChapter('larkspur', 'https://larkspur.example/?p=1', { pin: true })
    expect(kept.has('saved https://larkspur.example/?p=1')).toBe(true)
    expect(service.isNovelSite('larkspur')).toBe(true)
    expect(await service.novelChapter('nobody', 'https://nobody.test/1')).toMatchObject({ ok: false })
  })
})
