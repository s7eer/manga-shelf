import { useMemo, useState } from 'react'
import { nextUp, nextUpWords, pageWords } from '../../../shared/next-up'
import type { Series } from '../../../shared/types'
import { wayBack } from '../../../shared/way-back'
import { isShelved, lookupTitle } from '../../../shared/web-series'
import { plural } from '../components/common'
import { SeriesSettingsDialog } from '../components/Dialogs'
import { Icon } from '../components/icons'
import type { MenuItem } from '../components/menu-item'
import { MenuButton } from '../components/MenuButton'
import { MissingFolder } from '../components/MissingFolder'
import { NamesBook } from '../components/NamesBook'
import { showNotice } from '../components/Notices'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { SeriesAbout } from '../components/SeriesAbout'
import { COVER } from '../components/SitePicture'
import { shortNumber } from '../home/day-page'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { customCoverUrl } from '../pdf/thumbnails'
import { WayBackButton } from '../reader/WayBackButton'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useSiteStory } from '../state/site-stories'
import { webImageSrc } from '../state/sources'
import { ChapterRuler } from '../strips/ChapterRuler'
import { useRoom } from '../strips/useRoom'
import { markId } from '../translation-files/translated-marks'
import { chapterEntries, useSeriesEntries } from '../translation-files/menu'
import { DownloadMenu } from '../volumes/DownloadMenu'
import { Elsewhere } from '../volumes/Elsewhere'
import { rulerOf } from '../volumes/ruler-of'
import { WholeCover } from '../volumes/WholeCover'
import { WorkFacts } from '../volumes/WorkFacts'
import { WorkHead } from '../volumes/WorkHead'
import { ChapterSections } from './ChapterSections'
import { novelSections } from './contents'

/** A novel's own page: its name and its cover, how far along it is, its chapters by volume, and its names in the reader's language. */
export function NovelWork({ seriesId }: { seriesId: string }) {
  const { library } = useLibrary()
  const series = library.series.find((entry) => entry.id === seriesId)
  return series ? <Work series={series} /> : <p className="micro">This novel is no longer in your library.</p>
}

function Work({ series }: { series: Series }) {
  const { library, removeBookmark, shelveWebWork, missingSeries } = useLibrary()
  const { navigate, home } = useNav()
  const [ref, room] = useRoom<HTMLDivElement>()
  const [query, setQuery] = useState('')
  const [settings, setSettings] = useState(false)
  const [menu, setMenu] = useState<{ key: string; at: MenuPlace } | null>(null)
  const [shown, setShown] = useState<{ key: string; turn: number } | null>(null)
  const mark = useMarking(series.id)
  const { story, waits } = useSiteStory(series, true)
  const translations = useSeriesEntries(series)

  const { chapters } = series
  const read = useMemo(() => readSet(library, series.id), [library.read[series.id]]) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => new Set(series.newChapters ?? []), [series.newChapters])
  const sections = useMemo(() => novelSections(series), [series.chapters, series.volumeMap, series.web]) // eslint-disable-line react-hooks/exhaustive-deps
  const place = library.progress[series.id]
  const next = useMemo(() => nextUp(series, place, read), [series, place, read])
  /** Another place where they have read. */
  const back = place?.other ? wayBack(series, place.other, read) : null
  const ruler = useMemo(() => rulerOf(series, [], next, read), [series, next, read])
  const cover = series.customCovers?.['1'] ? customCoverUrl(series.customCovers['1']) : series.web?.thumbnail ? webImageSrc(series.web.thumbnail, COVER.large) : null
  /** By its key: a look for new chapters may have brought a new list since the menu opened. */
  const chosen = menu && chapters.find((chapter) => chapter.key === menu.key)
  const volumes = new Set(sections.flatMap((section) => section.volume ?? [])).size
  const bookmarks = (library.bookmarks[series.id] ?? []).flatMap((entry) => {
    const chapter = chapters.find((one) => one.key === entry.chapterKey)
    return chapter ? [{ entry, chapter }] : []
  }).sort((a, b) => chapters.indexOf(a.chapter) - chapters.indexOf(b.chapter) || a.entry.page - b.entry.page)

  /** The red line in the list says where reading stopped: in the chapter it stands before, or behind the last one that was finished. */
  const at = next && next.step !== 'start' && next.step !== 'done' ? next.step === 'resume' ? next.chapter : chapters[chapters.indexOf(next.chapter) - 1] : undefined
  const stopped = at && shortNumber(at)
  const open = (key: string, paragraph: number, focusKey: string): void => navigate({ name: 'novel', seriesId: series.id, chapterKey: key, paragraph }, { focusKey })
  const shelve = (): void => {
    shelveWebWork(series.id)
    showNotice(`${series.title} is in your library.`)
  }
  const pick = (index: number): void => {
    const chapter = chapters.find(({ key }) => key === ruler.keys[index])
    if (!chapter) return
    setQuery('')
    setShown((now) => ({ key: chapter.key, turn: (now?.turn ?? 0) + 1 }))
  }
  const entries: MenuItem[] = [
    ...(series.web ? [{ testId: 'site-page', label: 'Site page', run: () => navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url }, { focusKey: 'work-more' }) }] : []),
    ...(!series.web && hasBackend() ? [{ testId: 'find-on-sites', label: 'Find on sites', run: () => navigate({ name: 'sources', find: lookupTitle(series) }, { focusKey: 'work-more' }) }] : []),
    ...translations,
    { testId: 'series-settings', label: 'Series settings', run: () => setSettings(true) }
  ]
  return (
    <div className="series-page novel-work" data-testid="novel-work">
      <div ref={ref} className="page-room" aria-hidden="true" />
      <WorkHead title={series.title} room={room} cover={<span className="work-whole" aria-hidden="true"><WholeCover src={cover} title={series.title} /></span>}>
        <SeriesAbout text={story?.text || null} waits={waits} wide={room.wide} />
        <WorkFacts series={series} author={story?.author} size={`${volumes > 1 ? `${plural(volumes, 'volume')} · ` : ''}${plural(chapters.length, 'chapter')}`} isCounted />
        <div className="work-does">
          {next && <button type="button" className="button" id="read" data-focus-key="read" onClick={() => open(next.chapter.key, next.page, 'read')}>{nextUpWords(next)} <span aria-hidden="true">&#8594;</span></button>}
          {back && <WayBackButton words={back.words} className="reader-control" onBack={() => open(back.chapterKey, back.page, 'way-back')} />}
          {!isShelved(series) && <button type="button" className="reader-control" id="source-to-library" onClick={shelve}>+ Add to library</button>}
          {series.web && hasBackend() && <DownloadMenu series={series} next={next} read={read} />}
          <MenuButton id="work-more" focusKey="work-more" label={series.title} says="More" items={entries}><span className="more-dots" aria-hidden="true">&#183;&#183;&#183;</span></MenuButton>
        </div>
      </WorkHead>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}
      {ruler.chapters.length > 1 && <ChapterRuler chapters={ruler.chapters} place={ruler.place} onPick={pick} />}

      <div className="work-columns">
        <section className="work-list" aria-labelledby="chapters-title">
          <div className="volume-head">
            <h2 id="chapters-title">{fresh.size ? `${fresh.size} new for you` : 'Chapters'}</h2>
            {chapters.length > 8 && (
              <label className="field novel-search">
                <Icon name="find" size={18} />
                <input type="search" dir="auto" value={query} placeholder="Find a chapter" aria-label="Find a chapter" data-testid="chapter-search" onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-testid=found-chapters] .chapter-button')?.click() }} />
              </label>
            )}
          </div>
          {chapters.length
            ? <ChapterSections sections={sections} chapters={chapters} query={query} current={next && next.step !== 'start' && next.step !== 'done' ? next.chapter.key : null} note={next?.step === 'resume' ? pageWords(next) : null} left={back && { key: back.chapterKey, inside: back.inside }}
              place={at ? stopped ? `You are at ${stopped}` : 'You are here' : null} shown={shown}
              read={read} fresh={fresh} markOf={(chapter) => markId(series, chapter)} onMore={({ key }, place) => setMenu({ key, at: place })} onOpen={(key) => open(key, next?.step === 'resume' && key === next.chapter.key ? next.page : key === back?.chapterKey ? back.page : 1, `chapter-${key}`)} />
            : <p className="micro">This novel has no chapters yet.</p>}
          {menu && chosen && <PopMenu label={chosen.label} at={menu.at} items={[...markEntries(series, chosen, read, mark), ...chapterEntries(series, chosen)]} onClose={() => setMenu(null)} />}
        </section>
        <div className="work-beside">
          {series.web && hasBackend() && <Elsewhere key={series.web.url} series={series} next={next} />}
          {bookmarks.length > 0 && (
            <section className="bookmarks-of" aria-labelledby="bookmarks-title">
              <h2 id="bookmarks-title">Bookmarks</h2>
              <ol className="chapters bookmarks" id="bookmarks">
                {bookmarks.map(({ entry, chapter }) => {
                  const place = chapter.pageCount ? `${Math.round((entry.page / chapter.pageCount) * 100)}%` : `paragraph ${entry.page}`
                  return (
                    <li key={entry.id} className="chapter-row">
                      <button type="button" className="chapter-button" data-focus-key={`bookmark-${entry.id}`} onClick={() => open(chapter.key, entry.page, `bookmark-${entry.id}`)}>
                        <span className="chapter-label"><bdi>{chapter.label}</bdi></span>
                        <span className="chapter-end"><span className="chapter-pages">{place}</span></span>
                      </button>
                      <button type="button" className="bookmark-remove" aria-label={`Remove the bookmark in ${chapter.label}, ${place}`} onClick={() => removeBookmark(series.id, entry.id)}>&#215;</button>
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
          <NamesBook work={series.title} />
        </div>
      </div>
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </div>
  )
}
