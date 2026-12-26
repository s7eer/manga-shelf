import { describe, expect, it } from 'vitest'
import { splitNames } from '../src/main/sources/other-names'
import { findDetails, findWorks } from '../src/main/sources/structure'
import { madeUpSite, THEME } from './made-up-site'

/* The sites in here are made up; their pages are written in the ways that sites write such names. */

const site = (body: string | ((url: string) => string)) => madeUpSite('hazelwood.example', THEME, async (url) => new Response(typeof body === 'string' ? body : body(url)), { language: 'ar' })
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
  it('stand in the search of a site, and on its pages', async () => {
    const cards = madara('hazelwood.example', 'shingeki', 'Shingeki no Kyojin', 'أسماء أخرى', 'Attack On Titan, SNK') + madara('hazelwood.example', 'just-one', 'Just One', 'أسماء أخرى', '')
    const { items } = await site(cards).search('هجوم العمالقة')
    expect(items.map((item) => [item.title, item.names])).toEqual([['Shingeki no Kyojin', ['Attack On Titan', 'SNK']], ['Just One', undefined]])
    const page = '<h1>Noisering</h1><div class="post-content_item"><div class="summary-heading"><h5>\n\tأسماء أخرى </h5></div>\n<div class="summary-content">\n ノイズリング, noise ring, حلقة الضجيج </div></div>'
    expect((await site((url) => (url.includes('ajax') ? '' : page)).details('https://hazelwood.example/manga/noisering/')).names).toEqual(['ノイズリング', 'حلقة الضجيج'])
  })
  it('stand in the search of every site with the same theme', () => {
    const page = [['a', 'Attack On Titan', 'SHINGEKI NO KYOJIN'], ['b', 'Soul Land', '斗罗大陆 ; Combat Continent'], ['c', 'Fairy Tail', 'Fairy Tail']].map(([slug, title, names]) => madara('www.poplar.example', slug, title, 'Alternative', names)).join('')
    expect(findWorks(page, 'https://www.poplar.example/?s=x', 'manga/*')?.works.map((work) => [work.title, work.names])).toEqual([['Attack On Titan', ['SHINGEKI NO KYOJIN']], ['Soul Land', ['斗罗大陆', 'Combat Continent']], ['Fairy Tail', undefined]])
  })
  it('stand under the name, in a search and on the page', () => {
    const card = (id: number, slug: string, title: string, under: string): string => `<div><a href="/manga/${id}/${slug}"><figure><img data-src="https://c.com/${id}.png" alt="${title}"></figure></a><div><a href="/manga/${id}/${slug}" class="mb-2"><div class="mt-3 font-black">${title}</div>${under && `<div class="line-clamp-2 text-xs text-secondary mt-1">${under}</div>`}</a><div class="flex"><div>manga</div><div>2009</div><div>finished</div></div></div></div>`
    const page = card(5, 'shingeki-no-kyojin', 'Shingeki no Kyojin', 'Attack on Titan') + card(6, 'chaos-attack', 'Chaos Attack', '') + card(7, 'x', 'Shingeki no Kyojin - Birth of Levi', 'The Birth of Rivaille')
    expect(findWorks(page, 'https://marble.example/search?q=x', 'manga/#/*')?.works.map((work) => [work.title, work.names])).toEqual([['Shingeki no Kyojin', ['Attack on Titan']], ['Chaos Attack', undefined], ['Shingeki no Kyojin - Birth of Levi', ['The Birth of Rivaille']]])
    expect(findDetails('<div><h1 class="font-bold">Shingeki no Kyojin</h1><div class="text-sm text-secondary">Attack on Titan</div></div><p>Hundreds of years ago.</p>', 'https://marble.example/manga/5/shingeki-no-kyojin').names).toEqual(['Attack on Titan'])
  })
  it.each([
    ['in the data of the page', '<script type="application/ld+json">{"@type":"ComicSeries","name":"Shingeki no Kyojin","alternateName":"Shingeki no Kyojin, Attack on Titan, 進撃の巨人, L\'Attacco dei Giganti"}</script><h1>Shingeki no Kyojin</h1>', ['Attack on Titan', '進撃の巨人', "L'Attacco dei Giganti"]],
    ['a list in the data', '<script type="application/ld+json">{"@type":"CreativeWorkSeries","alternateName":["Attack on Titan","SnK"]}</script><h1>Shingeki no Kyojin</h1>', ['Attack on Titan', 'SnK']],
    ['a labelled line', '<h1>Shingeki no Kyojin</h1><div class="post-content_item"><div class="summary-heading"><h5> Alternative </h5></div><div class="summary-content"> ATTACK ON TITAN </div></div><div class="post-content_item"><h5>Author(s)</h5>Somebody</div>', ['ATTACK ON TITAN']],
    ['by the name of its class', '<h1>Shingeki no Kyojin</h1><p class="text WorkPage-module__ab12cd__altTitles small">Attack on Titan | SnK </p><button class="WorkPage-module__ab12cd__altTitlesButton">more</button>', ['Attack on Titan', 'SnK']],
    ['a site made with MangaThemesia', '<h1>Shingeki no Kyojin</h1><div class="wd-full"><b>Alternative Titles</b><span>Attack on Titan, SnK</span></div>', ['Attack on Titan', 'SnK']],
    ['by the words for screen readers', '<h1>Shingeki no Kyojin</h1><div class="hero__alt"><button aria-label="Alternative titles"><span>Attack on Titan<span class="sep"> / </span>SnK<span class="sep"> / </span>進撃の巨人</span></button></div>', ['Attack on Titan', 'SnK', '進撃の巨人']],
    ['a page that says nothing of the kind', '<h1>Shingeki no Kyojin</h1><div class="status">Ongoing</div><h2>Alternative versions</h2><p>None</p>', []]
  ])('are read from the page of a work: %s', (_name, html, names) => expect(findDetails(html, 'https://a.com/manga/shingeki-no-kyojin').names).toEqual(names))
  it('are the ones behind a label with a list under it', () => {
    const page = '<h1>Attack on Titan</h1><ul><li><strong>Associated Name(s)</strong>\n<ul class="list-disc list-inside"><li>Shingeki no Kyojin</li><li>進撃の巨人</li></ul></li><li><strong>Related Series(s)</strong><ul><li><a href="/series/x">Attack on Titan - Junior High</a></li></ul></li></ul>'
    expect(findDetails(page, 'https://northwind.example/series/01J/Shingeki-No-Kyojin').names).toEqual(['Shingeki no Kyojin', '進撃の巨人'])
  })
})
