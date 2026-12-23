/**
 * Unit tests for the web-source chapter download queue: the folder-name rules,
 * queue normalization, and the manager flow with fake site plumbing. No network.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SourceDownloadManager,
  chapterFolderName,
  extensionForContentType,
  normalizeDownloadJobs
} from '../src/main/source-downloads'
import { parseDownloadChapterName } from '../src/shared/scan-rules'

/** Poll until check() passes; fails after `ms`. */
async function until(check: () => boolean, ms = 3000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('timed out waiting for the condition')
}

describe('chapterFolderName', () => {
  it('names a numbered chapter "Chapter N - title" and drops a leading copy of the number', () => {
    const name = chapterFolderName('354 - مشروع الطريق - العمق', 354, 400)
    expect(name).toBe('Chapter 354 - مشروع الطريق - العمق')
    expect(parseDownloadChapterName(name)).toEqual({ number: 354, key: '354' })
  })

  it('keeps a title that already parses as-is', () => {
    expect(chapterFolderName('Chapter 1044', 1044, 1044)).toBe('Chapter 1044')
    expect(chapterFolderName('Chapter 12.5 - Finale', 12.5, 12.5)).toBe('Chapter 12.5 - Finale')
  })

  it('gives a special chapter a stable synthetic number above every real chapter', () => {
    const name = chapterFolderName('Bonus Story', null, 100)
    expect(name).toMatch(/^Chapter 100\.\d{3} - Bonus Story$/)
    const parsed = parseDownloadChapterName(name)
    expect(parsed).not.toBeNull()
    expect(parsed!.number).toBeGreaterThan(100)
    expect(parsed!.number).toBeLessThan(101)
    // The same title always gets the same name.
    expect(chapterFolderName('Bonus Story', null, 100)).toBe(name)
    // Different titles get different numbers (almost always).
    expect(chapterFolderName('Author Note', null, 100)).not.toBe(name)
  })

  it('handles a missing title and illegal file-name characters', () => {
    expect(chapterFolderName('', 12, 0)).toBe('Chapter 12')
    const name = chapterFolderName('Chapter 5: "Greeting" <v2>', 5, 5)
    expect(name).not.toMatch(/[<>:"/\\|?*]/)
    expect(parseDownloadChapterName(name)).toEqual({ number: 5, key: '5' })
  })
})

describe('extensionForContentType', () => {
  it('maps image content types to page extensions', () => {
    expect(extensionForContentType('image/jpeg')).toBe('.jpg')
    expect(extensionForContentType('image/png; charset=utf-8')).toBe('.png')
    expect(extensionForContentType('image/webp')).toBe('.webp')
    expect(extensionForContentType('image/gif')).toBe('.gif')
    expect(extensionForContentType('application/octet-stream')).toBe('.jpg')
  })
})

describe('normalizeDownloadJobs', () => {
  it('keeps well-formed jobs and drops the rest', () => {
    const jobs = normalizeDownloadJobs({
      version: 1,
      jobs: [
        {
          id: 'a', sourceId: '3asq', seriesTitle: 'X', chapterTitle: 'Chapter 1',
          chapterUrl: 'https://3asq.online/manga/x/1/', status: 'done',
          pagesTotal: 5, pagesDone: 5, folder: 'C:\\x', createdAt: 1, updatedAt: 2
        },
        { id: 'b', sourceId: 'unknown-site', chapterUrl: 'https://x/', seriesTitle: 'Y', status: 'queued' },
        { id: 'c', sourceId: 'mangadex', seriesTitle: 'Z', status: 'queued' }, // no chapterUrl
        { id: 'a', sourceId: 'mangadex', chapterUrl: 'https://x/', seriesTitle: 'W', status: 'queued' } // duplicate id
      ]
    })
    expect(jobs).toHaveLength(1)
    expect(jobs[0].id).toBe('a')
    expect(jobs[0].status).toBe('done')
    expect(jobs[0].folder).toBe('C:\\x')
  })

  it('resumes an interrupted job as queued from page one', () => {
    const jobs = normalizeDownloadJobs([
      { id: 'b', sourceId: 'mangadex', chapterUrl: 'https://x/', seriesTitle: 'Y', status: 'running', pagesTotal: 10, pagesDone: 4 }
    ])
    expect(jobs).toHaveLength(1)
    expect(jobs[0].status).toBe('queued')
    expect(jobs[0].pagesDone).toBe(0)
    expect(jobs[0].pagesTotal).toBeNull()
  })
})

describe('SourceDownloadManager', () => {
  const request = {
    sourceId: '3asq' as const,
    seriesTitle: 'Test Series',
    chapterTitle: '12 - The Title',
    chapterUrl: 'https://3asq.online/manga/test/12/',
    number: 12,
    maxRealNumber: 20
  }

  const jpeg = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x20]), contentType: 'image/jpeg' }
  const png = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x20]), contentType: 'image/png' }

  it('writes the chapter pages into the download folder as an ordinary chapter', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({ ok: true as const, images: ['https://img/1.jpg', 'https://img/2.png'] }),
        fetchImage: async (url) => (url.endsWith('.png') ? png : jpeg)
      })
      manager.startProcessing()
      const job = await manager.enqueue(request)
      // The queue starts the job immediately, so it is queued or already running.
      expect(job.status === 'queued' || job.status === 'running').toBe(true)
      await until(() => manager.list()[0]?.status === 'done')
      const done = manager.list()[0]
      expect(done.pagesDone).toBe(2)
      expect(done.pagesTotal).toBe(2)
      expect(done.folder).toBe(join(dir, 'downloads', 'Test Series', 'Chapter 12 - The Title'))
      expect(existsSync(done.folder!)).toBe(true)
      const files = readdirSync(done.folder!).sort()
      expect(files).toEqual(['001.jpg', '002.png'])
      expect(readFileSync(join(done.folder!, '001.jpg'))).toEqual(Buffer.from(jpeg.bytes))
      // The queue file persists for the next launch.
      expect(existsSync(join(dir, 'source-downloads.json'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('restores finished jobs from the queue file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const options = {
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({ ok: true as const, images: ['https://img/1.jpg'] }),
        fetchImage: async () => jpeg
      }
      const first = new SourceDownloadManager(options)
      first.startProcessing()
      await first.enqueue(request)
      await until(() => first.list()[0]?.status === 'done')
      const second = new SourceDownloadManager(options)
      const jobs = second.list()
      expect(jobs).toHaveLength(1)
      expect(jobs[0].status).toBe('done')
      expect(jobs[0].chapterUrl).toBe(request.chapterUrl)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('does not queue the same chapter twice while it is queued or running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        // Never finishes: the job stays queued.
        chapterPages: async () => ({ ok: true as const, images: ['https://img/1.jpg'] }),
        fetchImage: async () => jpeg
      })
      const first = await manager.enqueue(request)
      const second = await manager.enqueue(request)
      expect(second.id).toBe(first.id)
      expect(manager.list()).toHaveLength(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('removes a queued job when it is cancelled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({ ok: true as const, images: ['https://img/1.jpg'] }),
        fetchImage: async () => jpeg
      })
      const job = await manager.enqueue(request)
      expect(manager.cancel(job.id)).toBe(true)
      expect(manager.list()).toHaveLength(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('downloads pages in parallel and keeps their order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const images = Array.from({ length: 6 }, (_, i) => `https://img/${i + 1}.jpg`)
      let inFlight = 0
      let maxInFlight = 0
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({ ok: true as const, images }),
        fetchImage: async (url) => {
          inFlight++
          maxInFlight = Math.max(maxInFlight, inFlight)
          await new Promise((resolve) => setTimeout(resolve, 10))
          inFlight--
          const index = Number(url.slice('https://img/'.length, -4))
          return { bytes: new Uint8Array([0xff, 0xd8, index]), contentType: 'image/jpeg' }
        }
      })
      manager.startProcessing()
      await manager.enqueue(request)
      await until(() => manager.list()[0]?.status === 'done')
      const done = manager.list()[0]
      expect(done.pagesDone).toBe(6)
      expect(done.pagesTotal).toBe(6)
      // Pages overlap (the pool) yet each file keeps its reading-order name.
      expect(maxInFlight).toBeGreaterThan(1)
      const folder = done.folder!
      expect(readdirSync(folder).sort()).toEqual(['001.jpg', '002.jpg', '003.jpg', '004.jpg', '005.jpg', '006.jpg'])
      expect(readFileSync(join(folder, '003.jpg'))).toEqual(Buffer.from([0xff, 0xd8, 3]))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails the job when one page cannot be downloaded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({
          ok: true as const,
          images: ['https://img/1.jpg', 'https://img/2.jpg', 'https://img/3.jpg']
        }),
        fetchImage: async (url) => (url.endsWith('3.jpg') ? null : jpeg)
      })
      manager.startProcessing()
      await manager.enqueue(request)
      await until(() => manager.list()[0]?.status === 'error')
      expect(manager.list()[0].error).toMatch(/Page 3/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails the job with the site message when the chapter cannot be listed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => join(dir, 'downloads'),
        chapterPages: async () => ({ ok: false as const, message: 'The site could not be reached.' }),
        fetchImage: async () => jpeg
      })
      manager.startProcessing()
      await manager.enqueue(request)
      await until(() => manager.list()[0]?.status === 'error')
      expect(manager.list()[0].error).toBe('The site could not be reached.')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails the job when no download folder is chosen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-source-dl-'))
    try {
      const manager = new SourceDownloadManager({
        directory: dir,
        getRoot: () => null,
        chapterPages: async () => ({ ok: true as const, images: ['https://img/1.jpg'] }),
        fetchImage: async () => jpeg
      })
      manager.startProcessing()
      await manager.enqueue(request)
      await until(() => manager.list()[0]?.status === 'error')
      expect(manager.list()[0].error).toMatch(/download folder/i)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('a long queue across a restart', () => {
  const stored = (id: string, status: string) => ({
    id, sourceId: '3asq', seriesTitle: 'S', chapterTitle: id, chapterUrl: `https://3asq.online/${id}`, number: 1, maxRealNumber: 200, status
  })
  it('keeps every waiting chapter and only trims finished ones', () => {
    const finished = Array.from({ length: 40 }, (_, i) => stored(`done${i}`, 'done'))
    const waiting = Array.from({ length: 100 }, (_, i) => stored(`wait${i}`, i === 0 ? 'running' : 'queued'))
    const jobs = normalizeDownloadJobs({ jobs: [...finished, ...waiting] })
    expect(jobs.filter((job) => job.status === 'queued').map((job) => job.id)).toEqual(waiting.map((job) => job.id))
    expect(jobs.filter((job) => job.status === 'done').map((job) => job.id)).toEqual(finished.slice(-30).map((job) => job.id))
  })
})
