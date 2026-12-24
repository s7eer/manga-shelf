import { describe, expect, it } from 'vitest'
import { mergeResults, relevance } from '../src/renderer/src/state/all-sites-merge'
import type { SourceId, SourceMangaSummary } from '../src/shared/sources'

const item = (sourceId: SourceId, title: string, thumbnail: string | null = null): SourceMangaSummary => ({ sourceId, title, thumbnail, url: `https://${sourceId}/${title}`, latestChapter: null })
const order: SourceId[] = ['3asq', 'custom:b.com', 'azorafly']

describe('search over all sites', () => {
  it('ranks the very name over names that contain it', () =>
    expect(['Solo Leveling', 'solo-leveling!', 'Solo Leveling: Ragnarok', 'The Solo of Leveling', 'Lookism'].map((title) => relevance(title, 'Solo Leveling'))).toEqual([3, 3, 2, 1, 0]))
  it('shows a work once with every site that has it, and fills in a missing cover', () => {
    const found = mergeResults('one piece', order, {
      '3asq': { items: [item('3asq', 'One Piece')] },
      'custom:b.com': { items: [item('custom:b.com', 'One Piece Party'), item('custom:b.com', 'ONE-PIECE', 'https://b.com/c.jpg')] },
      azorafly: { failed: true }
    })
    expect(found.map((work) => [work.title, work.places.length, work.thumbnail])).toEqual([['One Piece', 2, 'https://b.com/c.jpg'], ['One Piece Party', 1, null]])
  })
  it('a novel and the manga of the same name are two works', () => {
    const found = mergeResults('one piece', order, { '3asq': { items: [item('3asq', 'One Piece')] }, azorafly: { items: [{ ...item('azorafly', 'One Piece'), kind: 'novel' }] } })
    expect(found.map((work) => [work.novel, work.places.length])).toEqual([[false, 1], [true, 1]])
  })
  it('drops what a site answers to everything, unless it is all there is', () => {
    const answers = { '3asq': { items: [item('3asq', 'Newest Work')] }, 'custom:b.com': { items: [item('custom:b.com', 'Berserk')] } }
    expect(mergeResults('berserk', order, answers).map((work) => work.title)).toEqual(['Berserk'])
    expect(mergeResults('حدود شانغريلا', order, answers)).toHaveLength(2)
  })
})
