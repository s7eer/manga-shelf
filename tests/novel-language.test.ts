/** A novel translated into English: paragraphs that are not translated yet keep their own language. */
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const laid = {
  text: { title: 'فصل', blocks: [{ k: 'p', t: 'نص عربي' }, { k: 'p', t: 'فقرة ثانية' }], lang: 'ar', dir: 'rtl' },
  lang: 'ar', title: 'فصل', titled: false,
  paragraphs: ['نص عربي', 'فقرة ثانية'], words: [0, 2, 4],
  chunks: [{ blocks: [{ block: { k: 'p', t: 'نص عربي' }, n: 1 }, { block: { k: 'p', t: 'فقرة ثانية' }, n: 2 }], first: 1, last: 2 }]
}
const translation = { lines: { 1: 'Hello' }, edition: 0, done: 1, need: 2, working: false, resting: false, failure: null }

describe('the language of a novel paragraph', () => {
  it('is the original one where the paragraph is not translated yet, also when other paragraphs are in English', async () => {
    const { NovelChapter } = await vi.importActual<{ NovelChapter: (props: Record<string, unknown>) => ReactElement }>('../src/renderer/src/novel/NovelChapter')
    const html = renderToStaticMarkup(createElement(NovelChapter, {
      item: { chapter: { key: '1', number: 1, label: 'فصل', file: 'book#1', kind: 'text', variants: [] }, laid, error: null },
      drawn: [0, 0], heights: new Map(), layout: '', metrics: { letters: 40, line: 30, gap: 10, width: 700 },
      translation, language: 'en', last: null, away: null, onRetry: () => {}, tryAgain: 'Try again', onSkip: null,
      elsewhere: () => null, onPicture: () => {}
    }))
    expect(html).toContain('lang="en">Hello</p>')
    expect(html).toMatch(/<p[^>]*dir="rtl"[^>]*lang="ar"[^>]*>فقرة ثانية<\/p>|<p[^>]*lang="ar"[^>]*dir="rtl"[^>]*>فقرة ثانية<\/p>/)
  })
})
