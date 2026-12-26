import { describe, expect, it } from 'vitest'
import { downloadsBadge, newsBadge, upscaleBadge } from '../src/renderer/src/components/rail-badges'
import { countByStatus, groupDownloads } from '../src/renderer/src/components/source-download-groups'
import type { SourceDownloadJobState } from '../src/shared/sources'
import type { UpscaleJobState } from '../src/shared/types'

const NOW = 1_000_000_000
const download = (patch: Partial<SourceDownloadJobState>): SourceDownloadJobState => ({
  id: 'a', sourceId: 'hazelwood', chapterUrl: 'https://x/1', seriesTitle: 'S', chapterTitle: 'C', status: 'queued',
  pagesTotal: null, pagesDone: 0, folder: null, error: null, createdAt: NOW, updatedAt: NOW, ...patch
})
const upscale = (patch: Partial<UpscaleJobState>): UpscaleJobState =>
  ({ id: 'u', status: 'running', progress: 0, paused: false, ...patch }) as UpscaleJobState

describe('downloadsBadge', () => {
  it('is empty without jobs', () => expect(downloadsBadge([], NOW)).toBeNull())
  it('shows the running chapter as a percentage', () =>
    expect(downloadsBadge([download({ status: 'running', pagesTotal: 76, pagesDone: 18 })], NOW)).toEqual({ text: '24%', tone: 'busy' }))
  it('says Starting while the page count is unknown', () =>
    expect(downloadsBadge([download({ status: 'running' })], NOW)).toEqual({ text: 'Starting', tone: 'busy' }))
  it('says Queued when nothing runs yet', () =>
    expect(downloadsBadge([download({})], NOW)).toEqual({ text: 'Queued', tone: 'busy' }))
  it('work in progress wins over an older failure', () =>
    expect(downloadsBadge([download({ status: 'error' }), download({ id: 'b' })], NOW)?.tone).toBe('busy'))
  it('counts failures when nothing is active', () =>
    expect(downloadsBadge([download({ status: 'error' }), download({ id: 'b', status: 'done' })], NOW)).toEqual({ text: '1 failed', tone: 'failed' }))
  it('mentions saved chapters for two minutes only', () => {
    const jobs = [download({ status: 'done', updatedAt: NOW - 60_000 })]
    expect(downloadsBadge(jobs, NOW)).toEqual({ text: '1 saved', tone: 'done' })
    expect(downloadsBadge(jobs, NOW + 61_000)).toBeNull()
  })
})

describe('the list of downloads', () => {
  it('counts the chapters of a work that have left it, too', () => {
    // Eighty of 120 are saved; the list keeps the last thirty.
    const done = Array.from({ length: 30 }, (_, index) => download({ id: `d${index}`, status: 'done', ...(index === 0 ? { more: 50 } : {}) }))
    const jobs = [...done, ...Array.from({ length: 40 }, (_, index) => download({ id: `q${index}`, status: index ? 'queued' : 'running' }))]
    expect(countByStatus(jobs)).toEqual({ queued: 39, running: 1, done: 80, error: 0 })
    expect(groupDownloads(jobs).map((group) => group.counts)).toEqual([{ queued: 39, running: 1, done: 80, error: 0 }])
  })
})

describe('newsBadge', () => {
  it('counts what waits, and stays short', () =>
    expect([0, 1, 99, 250].map((count) => newsBadge(count)?.text ?? null)).toEqual([null, '1 new', '99 new', '99+ new']))
})

describe('upscaleBadge', () => {
  it('is empty without work or failures', () => {
    expect(upscaleBadge([])).toBeNull()
    expect(upscaleBadge([upscale({ status: 'done', progress: 100 })])).toBeNull()
  })
  it('shows the running job, or that it is paused', () => {
    expect(upscaleBadge([upscale({ progress: 41.7 })])).toEqual({ text: '42%', tone: 'busy' })
    expect(upscaleBadge([upscale({ paused: true })])).toEqual({ text: 'Paused', tone: 'busy' })
    expect(upscaleBadge([upscale({ status: 'paused' })])).toEqual({ text: 'Paused', tone: 'busy' })
  })
  it('says Queued before the first job starts', () =>
    expect(upscaleBadge([upscale({ status: 'queued' })])).toEqual({ text: 'Queued', tone: 'busy' }))
  it('counts failures when nothing is active', () =>
    expect(upscaleBadge([upscale({ status: 'failed' })])).toEqual({ text: '1 failed', tone: 'failed' }))
})
