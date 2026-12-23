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
    id: 'custom:flamecomics.xyz', name: 'Flame Comics', baseUrl: 'https://flamecomics.xyz', language: 'en',
    recipe: { render: [], works: 'series/*', list: null, search: null, index: '/browse' }
  }
]
