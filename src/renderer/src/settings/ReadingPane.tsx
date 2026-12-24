import { useEffect, useState } from 'react'
import type { LightChoice, LightMode } from '../../../shared/light-mode'
import type { EnhanceCacheStats } from '../../../shared/types'
import { hasBackend } from '../state/library'
import { chooseLight } from '../state/light'
import { Choices, Item, SaveError, SwitchItem, useSaving, type Choice } from './parts'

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

const LIGHT: Choice<LightChoice>[] = [
  { id: 'auto', name: 'Automatic', text: 'Decided by what this PC has', testId: 'light-auto' },
  { id: 'on', name: 'On', text: 'Calm and quick', testId: 'light-on' },
  { id: 'off', name: 'Off', text: 'Everything, always', testId: 'light-off' }
]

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
    void window.mangaShelf.getLightMode().then(setLight).catch(() => {})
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
        })}>
        {restart && (
          <div className="set-check">
            <button type="button" className="button" onClick={() => window.mangaShelf.relaunch()}>Restart now</button>
            <span className="micro">Restart to apply this change.</span>
          </div>
        )}
      </SwitchItem>
      <Item title="Light mode" text="For a PC that has little to spare: leaves out shadows and movement, opens fewer pictures ahead, and enlarges pages only when you ask." testId="light-mode">
        <Choices<LightChoice> label="Light mode" choices={LIGHT} columns={2} value={light?.choice ?? null} disabled={!light || saving}
          onChoose={(choice) => void save(async () => { setLight(await chooseLight(choice)) })} />
        <p className="set-path" role="status" data-testid="light-why">{light?.why ?? 'Looking at this PC…'}</p>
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
