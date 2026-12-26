import { expect, it } from 'vitest'
import { backLabelOf } from '../src/renderer/src/state/back-label'

it('Back says where it leads: a work by its name, a page of the app by its own', () => {
  const works = [{ id: 'a', title: 'Berserk' }, { id: 'b', title: 'Naruto', web: { url: 'https://site.test/naruto' } }] as Parameters<typeof backLabelOf>[1]
  expect(backLabelOf({ name: 'shelf', seriesId: 'a' }, works)).toBe('Berserk')
  expect(backLabelOf({ name: 'source-manga', url: 'https://site.test/naruto' }, works)).toBe('Naruto')
  expect(backLabelOf({ name: 'source-manga', url: 'https://site.test/bleach' }, works)).toBe('Sites')
  expect((['sources', 'calendar', 'settings', 'library'] as const).map((name) => backLabelOf({ name }, works))).toEqual(['Sites', 'Calendar', 'Settings', 'Library'])
  expect(backLabelOf(undefined, works)).toBe('Library')
})
