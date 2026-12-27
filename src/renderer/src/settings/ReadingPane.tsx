import { useEffect, useState } from 'react'
import { aheadWords, KEEP_AHEAD } from '../../../shared/keep-ahead'
import type { LightChoice, LightMode } from '../../../shared/light-mode'
import type { EnhanceCacheStats } from '../../../shared/types'
import { switchAnimeStops } from '../state/anime-stop'
import { useKeepAhead } from '../state/keep-ahead'
import { hasBackend } from '../state/library'
import { chooseLight, lightNow } from '../state/light'
import { Item, SaveError, SwitchItem, useSaving } from './parts'

function formatBytes(bytes: number): string {
  const megabytes = bytes / (1024 * 1024)
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`
  if (megabytes >= 10) return `${Math.round(megabytes)} MB`
  return `${megabytes.toFixed(1)} MB`
}

function describeCache(stats: EnhanceCacheStats, what: string): string {
  if (!stats.count) return `Empty · up to ${formatBytes(stats.capBytes)}`
  return `${formatBytes(stats.bytes)} of ${formatBytes(stats.capBytes)} · ${stats.count} ${what}${stats.count === 1 ? '' : 's'}`
}

const LIGHT: [LightChoice, string][] = [['auto', 'Automatic'], ['on', 'On'], ['off', 'Off']]

/** How pages move and look while reading. */
export function ReadingPane() {
  const [smooth, setSmooth] = useState<boolean | null>(null)
  const [restart, setRestart] = useState(false)
  const [cache, setCache] = useState<EnhanceCacheStats | null>(null)
  const [pictures, setPictures] = useState<EnhanceCacheStats | null>(null)
  const [light, setLight] = useState<LightMode | null>(null)
  const [keeps, setKeeps] = useState<boolean | null>(null)
  const [anime, setAnime] = useState<{ marked: boolean; canAsk: boolean } | null>(null)
  const ahead = useKeepAhead()
  const { saving, error, save } = useSaving()
  useEffect(() => {
    if (!hasBackend()) return
    void save(async () => {
      const { gpuAcceleration, keepAhead, animeStops, autoLookupOnline } = await window.mangaShelf.getSettings()
      setSmooth(gpuAcceleration)
      setKeeps(keepAhead !== 0)
      setAnime({ marked: animeStops !== false, canAsk: autoLookupOnline })
    })
    void window.mangaShelf.getEnhanceCacheStats().then(setCache).catch(() => {})
    void window.mangaShelf.getSitePictureStats().then(setPictures).catch(() => {})
    void lightNow().then(setLight).catch(() => {})
  }, [save])

  return (
    <div>
      <h2>Reading</h2>
      <SaveError error={error} />
      <SwitchItem title="Smooth animations" text="Uses more memory." checked={smooth === true} disabled={smooth === null || saving}
        onChange={(on) => save(async () => {
          setSmooth((await window.mangaShelf.setGpuAcceleration(on)).gpuAcceleration)
          setRestart(true)
          setLight(await lightNow())
        })}>
        {restart && (
          <div className="set-check">
            <button type="button" className="button" onClick={() => window.mangaShelf.relaunch()}>Restart now</button>
            <span className="micro">Restart to apply this change.</span>
          </div>
        )}
      </SwitchItem>
      <Item title="For slower PCs" text="No shadows and no movement." testId="light-mode" side={
        <div className="switcher" role="group" aria-label="For slower PCs">
          {LIGHT.map(([choice, name]) => (
            <button key={choice} type="button" aria-pressed={light?.choice === choice} disabled={!light || saving} data-testid={`light-${choice}`}
              onClick={() => void save(async () => { setLight(await chooseLight(choice)) })}>{name}</button>
          ))}
        </div>
      }>
        {(!light || light.choice === 'auto') && <p className="micro" role="status" data-testid="light-now">{!light ? 'Looking at this PC…' : light.on ? 'On for this PC' : 'Off for this PC'}</p>}
      </Item>
      <SwitchItem title="Next chapters from sites" text={`The next ${KEEP_AHEAD} chapters are saved while you read and open without a connection.`} testId="keep-ahead"
        checked={keeps === true} disabled={keeps === null || saving} onChange={(on) => save(async () => { setKeeps((await window.mangaShelf.setKeepAhead(on)).keepAhead !== 0) })}>
        {keeps && ahead && <p className="set-path" role="status" data-testid="keep-ahead-state">{aheadWords(ahead, formatBytes)}</p>}
      </SwitchItem>
      <SwitchItem title="Where the anime stopped" text="Marks that chapter in a manga that has an anime." testId="anime-stops"
        checked={anime?.marked === true} disabled={!anime || saving} onChange={(on) => save(async () => { const marked = await switchAnimeStops(on); setAnime((old) => old && { ...old, marked }) })}>
        {anime?.marked && !anime.canAsk && <p className="micro" data-testid="anime-stops-silent">Turn on “Look up new series online” in Settings › Library.</p>}
      </SwitchItem>
      <Item title="Pictures from sites" testId="site-pictures" side={
        <button type="button" className="reader-control" data-testid="clear-site-pictures" disabled={saving || !pictures || pictures.count === 0}
          onClick={() => void save(async () => { setPictures(await window.mangaShelf.clearSitePictures()) })}>Clear</button>
      }>
        <p className="set-path" data-testid="site-pictures-size">{pictures ? describeCache(pictures, 'picture') : 'Checking…'}</p>
      </Item>
      <Item title="Upscaled pages" testId="enhance-cache" side={
        <button type="button" className="reader-control" data-testid="clear-enhance-cache" disabled={saving || !cache || cache.count === 0}
          onClick={() => void save(async () => { setCache(await window.mangaShelf.clearEnhanceCache()) })}>Clear</button>
      }>
        <p className="set-path" data-testid="enhance-cache-size">{cache ? describeCache(cache, 'page') : 'Checking…'}</p>
      </Item>
    </div>
  )
}
