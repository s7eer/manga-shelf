import { describe, expect, it } from 'vitest'
import type { SourceFetcher } from '../src/main/sources/base'
import { splitNames } from '../src/main/sources/other-names'
import { findDetails, findWorks } from '../src/main/sources/structure'

/* The markup of the sites as it was on 24 December 2026. */

const site = (body: string | ((url: string) => string)): { fetch: SourceFetcher; minIntervalMs: number } => ({ fetch: async (url) => new Response(typeof body === 'string' ? body : body(url)), minIntervalMs: 0 })
/** One card of a search on a site with the theme Madara. */
const madara = (host: string, slug: string, title: string, label: string, names: string): string => `<div class="row c-tabs-item__content"><div class="col-4"><div class="tab-thumb"><a href="https://${host}/manga/${slug}/" title="${title}"><img src="https://${host}/c/${slug}-193x278.jpg"></a></div></div>
  <div class="col-8"><div class="tab-summary"><div class="post-title"><h3 class="h4"><a href="https://${host}/manga/${slug}/">${title}</a></h3></div>
  <div class="post-content"><div class="post-content_item mg_alternative "><div class="summary-heading"><h5> ${label} </h5></div><div class="summary-content"> ${names} </div></div>
  <div class="post-content_item mg_author "><div class="summary-heading"><h5> Authors </h5></div><div class="summary-content"><a href="https://${host}/m-author/x/">Somebody</a></div></div></div></div></div></div>`

describe('names in one line of text', () => {
  it.each([
    ['Attack On Titan, SNK', 'Shingeki no Kyojin', ['Attack On Titan', 'SNK']],
    ['منتقمو طوكيو, Tokyo 卍 Revengers, 東京卍リベンジャーズ', 'Tokyo Revengers', ['منتقمو طوكيو', 'Tokyo 卍 Revengers', '東京卍リベンジャーズ']],
    ['الضربة القاتلة ، اتشيقيكي ، ichigeki', 'Ichigeki', ['الضربة القاتلة', 'اتشيقيكي']],
    ['鬼滅の刃 (Japanese); 鬼灭之刃 (Chinese); Blade of Demon Destruction (English)', 'Demon Slayer', ['鬼滅の刃', '鬼灭之刃', 'Blade of Demon Destruction']],
    ['Alternative : 暁のヨナ (Japanese);拂晓的尤娜; Yona of the Dawn', 'Akatsuki no Yona', ['暁のヨナ', '拂晓的尤娜', 'Yona of the Dawn']],
    // A comma, and a slash, that belong to the name.
    ['I, Alone, Level Up!; 나 혼자만 레벨업', 'Solo Leveling', ['I, Alone, Level Up!', '나 혼자만 레벨업']],
    ['Fate/stay night, 命运', 'Fate', ['Fate/stay night', '命运']],
    ['Na Honjaman Lebel-eob | Only I Level Up | SOLO-LEVELING', 'Solo Leveling', ['Na Honjaman Lebel-eob', 'Only I Level Up']],
    ['One Piece', 'One Piece', []], ['', 'One Piece', []], [' , ; ', 'One Piece', []]
  ])('%s', (line, own, names) => expect(splitNames(line, own)).toEqual(names))
})

describe('the other names of a work', () => {
    expect(items.map((item) => [item.title, item.names])).toEqual([['Shingeki no Kyojin', ['Attack On Titan', 'SNK']], ['Just One', undefined]])
    const page = '<h1>Noisering</h1><div class="post-content_item"><div class="summary-heading"><h5>\n\tأسماء أخرى </h5></div>\n<div class="summary-content">\n ノイズリング, noise ring, حلقة الضجيج </div></div>'
  })
  it('stand in the search of every site with the same theme', () => {
  })
    const card = (id: number, slug: string, title: string, under: string): string => `<div><a href="/manga/${id}/${slug}"><figure><img data-src="https://c.com/${id}.png" alt="${title}"></figure></a><div><a href="/manga/${id}/${slug}" class="mb-2"><div class="mt-3 font-black">${title}</div>${under && `<div class="line-clamp-2 text-xs text-secondary mt-1">${under}</div>`}</a><div class="flex"><div>manga</div><div>2009</div><div>finished</div></div></div></div>`
    const page = card(5, 'shingeki-no-kyojin', 'Shingeki no Kyojin', 'Attack on Titan') + card(6, 'chaos-attack', 'Chaos Attack', '') + card(7, 'x', 'Shingeki no Kyojin - Birth of Levi', 'The Birth of Rivaille')
  })
  it.each([
    ['a list in the data', '<script type="application/ld+json">{"@type":"CreativeWorkSeries","alternateName":["Attack on Titan","SnK"]}</script><h1>Shingeki no Kyojin</h1>', ['Attack on Titan', 'SnK']],
    ['a site made with MangaThemesia', '<h1>Shingeki no Kyojin</h1><div class="wd-full"><b>Alternative Titles</b><span>Attack on Titan, SnK</span></div>', ['Attack on Titan', 'SnK']],
    ['a page that says nothing of the kind', '<h1>Shingeki no Kyojin</h1><div class="status">Ongoing</div><h2>Alternative versions</h2><p>None</p>', []]
  ])('are read from the page of a work: %s', (_name, html, names) => expect(findDetails(html, 'https://a.com/manga/shingeki-no-kyojin').names).toEqual(names))
    const altTitles = [{ ja: '名探偵コナン' }, { en: 'Case Closed' }, { en: 'Detective Conan' }, { es: 'Detective Conan' }, { 'pt-br': 'Detetive Conan' }, { ar: 'المحقق كونان' }, { id: 5 }]
    const work = { id: 'dc07afaa-643a-4bf4-a9d0-b21ecc101736', attributes: { title: { 'ja-ro': 'Meitantei Conan' }, altTitles, tags: [] }, relationships: [] }
    const [found] = (await connector.search('conan')).items
    expect([found.title, found.names]).toEqual(['Meitantei Conan', ['Detective Conan', 'Case Closed', 'المحقق كونان', '名探偵コナン']])
  })
    const novel = { arabic: 'وجهة نظر القارئ', english: "omniscient reader's viewpoint", slug: 'orv', num_chapters: 11 }
    const page = '<h1>Attack on Titan</h1><ul><li><strong>Associated Name(s)</strong>\n<ul class="list-disc list-inside"><li>Shingeki no Kyojin</li><li>進撃の巨人</li></ul></li><li><strong>Related Series(s)</strong><ul><li><a href="/series/x">Attack on Titan - Junior High</a></li></ul></li></ul>'
  })
})
