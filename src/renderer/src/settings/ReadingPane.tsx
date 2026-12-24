import { useEffect, useState } from 'react'
import type { LightChoice, LightMode } from '../../../shared/light-mode'
import type { EnhanceCacheStats } from '../../../shared/types'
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
  const { saving, error, save } = useSaving()
  useEffect(() => {
    if (!hasBackend()) return
    void save(async () => { setSmooth((await window.mangaShelf.getSettings()).gpuAcceleration) })
    void window.mangaShelf.getEnhanceCacheStats().then(setCache).catch(() => {})
    void window.mangaShelf.getSitePictureStats().then(setPictures).catch(() => {})
    void lightNow().then(setLight).catch(() => {})
  }, [save])

  return (
    <div>
      <h2>Reading</h2>
      <p className="set-lead">How pages move and look in the reader.</p>
      <SaveError error={error} />
      <SwitchItem title="Smooth animations" text="Page turns use the graphics card. Uses more memory." checked={smooth === true} disabled={smooth === null || saving}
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
      <Item title="For slower PCs" text="No shadows and no movement, and fewer pictures opened ahead. If you turn it on yourself, Enhance waits until you press it." testId="light-mode" side={
        <div className="switcher" role="group" aria-label="For slower PCs">
          {LIGHT.map(([choice, name]) => (
            <button key={choice} type="button" aria-pressed={light?.choice === choice} disabled={!light || saving} data-testid={`light-${choice}`}
              onClick={() => void save(async () => { setLight(await chooseLight(choice)) })}>{name}</button>
          ))}
        </div>
      }>
        <p className="micro" role="status" data-testid="light-why">{light?.why ?? 'Looking at this PC…'}</p>
      </Item>
      <Item title="Pictures from sites" text="Pages and covers you have seen are kept, so they open at once next time. The oldest are removed automatically." testId="site-pictures" side={
        <button type="button" className="reader-control" data-testid="clear-site-pictures" disabled={saving || !pictures || pictures.count === 0}
          onClick={() => void save(async () => { setPictures(await window.mangaShelf.clearSitePictures()) })}>Clear</button>
      }>
        <p className="set-path" data-testid="site-pictures-size">{pictures ? describeCache(pictures, 'picture') : 'Checking…'}</p>
      </Item>
      <Item title="Sharpened pages" text="Pages sharpened by Enhance in the reader are kept, so they show instantly next time. The oldest are removed automatically." testId="enhance-cache" side={
        <button type="button" className="reader-control" data-testid="clear-enhance-cache" disabled={saving || !cache || cache.count === 0}
          onClick={() => void save(async () => { setCache(await window.mangaShelf.clearEnhanceCache()) })}>Clear</button>
      }>
        <p className="set-path" data-testid="enhance-cache-size">{cache ? describeCache(cache, 'page') : 'Checking…'}</p>
      </Item>
    </div>
  )
}
