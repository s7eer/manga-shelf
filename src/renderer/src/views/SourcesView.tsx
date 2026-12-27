/** Sites: what is new on all of them, each work once, or on the ones that are chosen; and the search over them. */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react'
import type { FeedOrder } from '../../../shared/feed'
import { watchedWorks } from '../../../shared/new-chapters'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import { useMissingArt } from '../home/key-art'
import { FirstSite } from '../sites/FirstSite'
import { FoundHead } from '../sites/FoundHead'
import { FoundWorks } from '../sites/FoundWorks'
import { JustOut } from '../sites/JustOut'
import { useMissingSites } from '../sites/missing'
import { shortName } from '../sites/names'
import { ownWorks, type OwnWork } from '../sites/own-works'
import { useReading } from '../sites/reading'
import { hasLine, SinceRow } from '../sites/SinceRow'
import { useSiteArt } from '../sites/site-art'
import { EVERYTHING, keepChoice, noWorksWords, readChoice, sitesFor, siteWords, withoutGone, type Choice } from '../sites/site-choice'
import { useSiteDialogs, type SiteDialogs } from '../sites/SiteDialogs'
import { SiteFinds } from '../sites/SiteFinds'
import { SitesBar } from '../sites/SitesBar'
import { SitesField } from '../sites/SitesField'
import { SiteTrouble } from '../sites/SiteTrouble'
import type { StripFacts } from '../sites/strip-of'
import { useOnline, useSavedChapters } from '../sites/useOnline'
import { usePresses } from '../sites/usePresses'
import { useSiteSearch } from '../sites/useSiteSearch'
import { useSamePlace } from '../sites/useSamePlace'
import { AT_FIRST, keyOf, useSitesFeed } from '../sites/useSitesFeed'
import { useVisit, useWall } from '../sites/useWall'
import { momentWords, sinceWords } from '../sites/words'
import { Wall } from '../sites/Wall'
import { YoursMenu } from '../sites/YoursMenu'
import { useFollowChecks } from '../state/follow-checks'
import { hasBackend, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useKeptLists, useOffers } from '../state/site-lists'
import { sourceName, useSourceList } from '../state/sources'
import { useRoom } from '../strips/useRoom'

/** Works that come with every step, and the most the feed gives. */
const STEP = 60, MOST = 3000
/** So far down the page begins with the line to choose by. */
const BEGIN = 60
/** A look for new chapters that begins so soon after "Check now" was meant by it. */
const PRESS_MS = 3000

type WhenAdded = (sites: SourceId[], moved: boolean) => void

export function SourcesView({ initialSourceId, find, openMissing = false }: { initialSourceId?: SourceId; find?: string; openMissing?: boolean }) {
  const { sources, loading } = useSourceList()
  /** The page that stands there with the first site is another one than before it. A list that lies open stays open meanwhile. */
  const whenAdded = useRef<WhenAdded>(() => undefined), dialogs = useSiteDialogs((sites, moved) => whenAdded.current(sites, moved))
  /** Somebody came here for a site that is not here: works of the library know where it is. */
  const missing = useMissingSites(), { replace } = useNav()
  const isGone = !loading && !!initialSourceId && !sources.some(({ id }) => id === initialSourceId)
  useEffect(() => {
    if (!isGone) return
    if (missing.some(({ id }) => id === initialSourceId)) dialogs.openMissing([initialSourceId!])
    replace({ name: 'sources' })
  }, [isGone]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openMissing) { dialogs.openMissing(); replace({ name: 'sources' }) } }, [openMissing]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!hasBackend()) return <p className="boot-status">Sites need the desktop app.</p>
  return (
    <>
      {sources.length ? <SitesPage sources={sources} initialSourceId={isGone ? undefined : initialSourceId} find={find} dialogs={dialogs} whenAdded={whenAdded} /> : !loading && <FirstSite dialogs={dialogs} find={find} />}
      {dialogs.dialogs}
    </>
  )
}

interface PageProps { sources: SourceInfo[]; initialSourceId?: SourceId; find?: string; dialogs: SiteDialogs; whenAdded: RefObject<WhenAdded> }
function SitesPage({ sources, initialSourceId, find, dialogs: { add, save, openFile, openMissing, move, openList, options }, whenAdded }: PageProps) {
  const { library } = useLibrary()
  const { entry, replace } = useNav()
  const [kept, setKept] = useState<Choice>(() => (initialSourceId ? { ...EVERYTHING, sites: [initialSourceId] } : readChoice()))
  const choice = useMemo(() => withoutGone(sources, kept), [sources, kept])
  const [, again] = useReducer((turn: number) => turn + 1, 0)
  const [box, room] = useRoom<HTMLDivElement>(), heldKey = useSamePlace(room)
  const visit = useVisit(entry.id)
  const { query, some, one, searches, found, search } = useSiteSearch(entry.id, sources, choice), reading = useReading()

  const choose = useCallback((next: Choice) => {
    setKept(next)
    keepChoice(next)
    // What is chosen is seen from its beginning.
    if (window.scrollY > BEGIN) window.scrollTo(0, BEGIN)
  }, [])
  // Somebody came here for one site, or with a name to look for. That counts once: coming back, the page is as it was left.
  useEffect(() => {
    if (initialSourceId) {
      const ask = { ...EVERYTHING, sites: [initialSourceId] }
      keepChoice(ask)
      // Something is wrong there, or nobody would be sent here: it is asked now.
      void window.mangaShelf.feed(ask, AT_FIRST).then(() => window.mangaShelf.refreshFeed([initialSourceId])).catch(() => { /* The page says it. */ })
    }
    if (find) search(find, true)
    if (find || initialSourceId) replace({ name: 'sources' })
  }, [find, initialSourceId]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- the works ---------- */
  // Another address of a site makes another page: everything on the old one leads to the old address. So does one that has closed.
  const addresses = useMemo(() => sources.map(({ id, baseUrl, closed }) => `${id} ${closed ? '' : baseUrl}`).join(), [sources]), key = `${keyOf(choice)} ${addresses}`, stand = visit.stands.get(key)
  const online = useOnline(), feed = useSitesFeed(key, choice, stand?.count ?? AT_FIRST, stand?.until)
  const states = useMemo(() => new Map([...(feed?.others ?? []), ...(feed?.sites ?? [])].map((site) => [site.sourceId, site])), [feed?.others, feed?.sites])
  const offline = !online || ((feed?.sites.length ?? 0) > 2 && feed!.sites.every(({ state }) => state === 'silent'))
  const chosen = sitesFor(sources, choice), alone = chosen.length === 1 ? chosen[0] : null
  const now = Date.now(), minute = Math.floor(now / 60_000)
  const own = useMemo(() => ownWorks(library, Date.now()), [library.series, library.followed, library.progress, library.read, library.news]) // eslint-disable-line react-hooks/exhaustive-deps
  const fits = useCallback(({ sourceId, kind }: OwnWork): boolean => (!choice.kind || kind === choice.kind) && sitesFor(sources, { ...choice, kind: null }).some(({ id }) => id === sourceId), [sources, choice])
  const wall = useWall(visit, { key, feed, own, fits, library, room, whole: !!alone || choice.kind === 'novel' || !!feed?.unsorted, popular: choice.order === 'popular', offline })
  // A page that was made before can stand there without its answer: only the last ones are kept.
  const art = useSiteArt(wall.ready && feed ? feed.works : null)
  useMissingArt(useMemo(() => [...own.fresh, ...own.going].flatMap(({ series }) => series ?? []).slice(0, 8), [own]))

  const nameOf = useCallback((id: string) => shortName(sourceName(sources, id)), [sources]), saved = useSavedChapters(offline)
  const isMixed = useCallback((id: string) => !choice.kind && !!sources.find((site) => site.id === id)?.alsoNovels, [choice.kind, sources])
  const byKey = useMemo(() => new Map([...wall.best, ...wall.days.flatMap(({ known, rest }) => [...known, ...rest])].map((work) => [work.id, work])), [wall.best, wall.days])
  const { openSite, openStrip, openMenu, opening, menu } = usePresses(own, byKey, nameOf)
  const facts = useMemo((): StripFacts => ({ now: Date.now(), alone: !!alone, offline, nameOf, saved, isMixed, opening }), [minute, !!alone, offline, nameOf, saved, isMixed, opening]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The plate that is open belongs to the page as it stands: coming back, the page has its full height at once. */
  const { open } = wall.stand
  const openPlate = useCallback((plate: string) => { wall.stand.open = wall.stand.open === plate ? null : plate; again() }, [wall.stand])
  const further = useCallback((until: number) => { Object.assign(wall.stand, { count: Math.min(MOST, wall.stand.count + STEP), until }); again() }, [wall.stand])
  /** The page is made anew, with all that is here by now. */
  const anew = useCallback(() => { visit.stands.clear(); again(); window.scrollTo(0, 0); document.getElementById('sources')?.focus({ preventScroll: true }) }, [visit])

  // What was asked for by hand is wanted now: new chapters, and everything once the connection is back. What the app finds by itself waits for "New works".
  const { running, found: came } = useFollowChecks(), pressed = useRef(0), byHand = useRef(false), tried = useRef(false)
  useEffect(() => {
    if (running) { byHand.current = Date.now() - pressed.current < PRESS_MS; return }
    if (byHand.current && came) window.setTimeout(anew, 150)
    byHand.current = false
  }, [running]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!offline && tried.current) { tried.current = false; anew() } }, [offline, anew])
  useEffect(() => { whenAdded.current = (sites, moved) => { if (moved) anew(); else choose({ ...EVERYTHING, order: choice.order, sites }) }; return () => { whenAdded.current = () => undefined } })
  const offers = useOffers(), lists = useKeptLists(), news = lists.reduce((sum, { fresh, others }) => sum + fresh + others, 0)

  /* ---------- the page ---------- */
  const isYours = watchedWorks(library).length > 0 || own.going.length > 0
  const title = query ? (one ? <>On <bdi>{shortName(one.name)}</bdi></> : 'Sites') : offline ? 'No connection' : wall.begins ? sinceWords(wall.begins, now) : isYours ? 'Nothing new for you' : 'Just out'
  const when = wall.since ? momentWords(wall.since, now) : undefined, silent = alone && !offline && states.get(alone.id)?.state === 'silent' ? states.get(alone.id)! : null
  const button = query ? some && <button type="button" className="reader-control" data-testid="all-sites" onClick={() => search(query, true)}>All sites</button>
    : offline && online ? <button type="button" className="button" data-testid="sites-again" onClick={() => { tried.current = true; void window.mangaShelf.refreshFeed() }}>Try again</button>
    : (wall.late > 0 || wall.ownLate) && !wall.waiting && <button type="button" className="button" data-testid="new-works" onClick={anew}>New series</button>
  return (
    <div className="sites">
      <div className="sites-top">
        {query && !one ? <FoundHead found={found} /> : <h2 id="sources-title">{title}</h2>}
        {button}
        {!query && <YoursMenu sources={sources} onCheck={() => { pressed.current = Date.now() }} onSeen={() => window.setTimeout(anew)} />}
        <SitesField query={query} where={some ? siteWords(some) : null} onSearch={search} />
      </div>
      {!query && <SitesBar {...{ sites: sources, choice, states, art, offline, offers, news }} onChoose={choose} onAgain={(site) => void window.mangaShelf.refreshFeed([site])} onAdd={add} onSave={save} onOpenFile={openFile} onOpenMissing={() => openMissing()} onOptions={options} />}
      <div className="sites-rows" ref={box} key="rows">
        {query && one ? (
          <SiteFinds key={one.id} site={one} query={query} onlyNovels={choice.kind === 'novel' && !!one.alsoNovels} room={room} reading={reading} onOpen={(work) => openSite(work, work)} onClear={() => search('')} offer={offers.get(one.id)} onMove={(address) => move(one, address)} onList={openList} />
        ) : query ? (
          <div className="sites-found"><FoundWorks found={found} sources={searches} reading={reading} onClear={() => search('')} meanwhile={<JustOut works={byKey} facts={facts} room={room} onOpen={openStrip} />} /></div>
        ) : (
          <>
            {alone && silent && <SiteTrouble site={alone} trouble={silent.trouble ?? { message: 'The site could not be reached.' }} offer={offers.get(alone.id)} onAgain={() => void window.mangaShelf.refreshFeed([alone.id])} onMove={(address) => move(alone, address)} onList={openList} />}
            <SinceRow {...{ wall, own, facts, room, when, open }} onOpen={openStrip} onMenu={openMenu} onRest={openPlate} />
            <section className="sites-wall" aria-label="Series" data-testid="sites-wall">
              {(!wall.ready || wall.days.length > 0 || choice.order === 'popular') && <OrderSwitch order={choice.order} onChoose={(order) => choose({ ...choice, order })} />}
              <Wall key={key} {...{ wall, facts, room, when, open }} atOf={own.at} more={feed?.more ?? wall.ready} said={hasLine(wall)} focusKey={heldKey() ?? entry.focusKey} onOpen={openStrip} onMenu={openMenu} onRest={openPlate} onFurther={further} />
              {wall.ready && !wall.days.length && !wall.best.length && !silent && !offline && <p className="source-state-title">{noWorksWords(sources, choice)}</p>}
            </section>
          </>
        )}
      </div>
      {menu}
    </div>
  )
}

const ORDERS: { value: FeedOrder; label: string }[] = [{ value: 'new', label: 'New' }, { value: 'popular', label: 'Popular' }]
function OrderSwitch({ order, onChoose }: { order: FeedOrder; onChoose(order: FeedOrder): void }) {
  return (
    <div className="pick sites-order" role="group" aria-label="Order" data-testid="sites-order">
      {ORDERS.map(({ value, label }) => <button key={value} type="button" aria-pressed={order === value} onClick={() => onChoose(value)}>{label}</button>)}
    </div>
  )
}
