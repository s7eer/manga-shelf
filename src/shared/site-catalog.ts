/**
 * Ready-made sites: every one of them passed the same check a reader's own site
 * goes through (tests/sites-live.test.ts repeats it against the live sites).
 */
import type { SiteDefinition } from './sites'

export const SITE_CATALOG: SiteDefinition[] = [
  {
    id: 'custom:fareeqx.com', name: 'Team X — فريق إكس', baseUrl: 'https://fareeqx.com', language: 'ar',
    recipe: { render: [], works: 'series/*', list: '/series/?page={n}&order=update', search: '/search?keyword={q}' }
  },
  {
    id: 'custom:komascans.com', name: 'KOMA Scans', baseUrl: 'https://komascans.com', language: 'ar',
    recipe: { render: [], works: 'ar/series/*', list: '/ar/series/?page={n}&order=update', search: '/ar/browse?query={q}', home: '/ar' }
  },
  {
    id: 'custom:lavascans.com', name: 'Lava Scans — لافا سكانز', baseUrl: 'https://lavascans.com', language: 'ar',
    recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: '/?s={q}' }
  },
  {
    id: 'custom:mangatik.com', name: 'MangaTik — مانجاتك', baseUrl: 'https://mangatik.com', language: 'ar',
    recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: '/manga?q={q}' }
  },
  {
    id: 'custom:mangaread.org', name: 'MangaRead', baseUrl: 'https://www.mangaread.org', language: 'en',
    recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: '/?s={q}&post_type=wp-manga' }
  },
  {
    id: 'custom:mangapill.com', name: 'Mangapill', baseUrl: 'https://mangapill.com', language: 'en',
    recipe: { render: [], works: 'manga/#/*', list: null, search: '/search?q={q}' }
  },
  {
    id: 'custom:kingofshojo.com', name: 'King of Shojo', baseUrl: 'https://kingofshojo.com', language: 'en',
    recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: '/?s={q}' }
  },
  {
    id: 'custom:topmanhua.fan', name: 'TopManhua', baseUrl: 'https://www.topmanhua.fan', language: 'en',
    recipe: { render: [], works: 'manhua/*', list: '/page/{n}/', search: '/?s={q}&post_type=wp-manga' }
  },
  {
    id: 'custom:flamecomics.xyz', name: 'Flame Comics', baseUrl: 'https://flamecomics.xyz', language: 'en',
    recipe: { render: [], works: 'series/*', list: null, search: null, index: '/browse' }
  }
]
