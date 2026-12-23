import { useEffect, useState } from 'react'
import type { EnhanceCacheStats } from '../../../shared/types'
import { hasBackend } from '../state/library'
import { Item, SaveError, SwitchItem, useSaving } from './parts'

function formatBytes(bytes: number): string {
  const megabytes = bytes / (1024 * 1024)
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`
  if (megabytes >= 10) return `${Math.round(megabytes)} MB`
  return `${megabytes.toFixed(1)} MB`
}

function describeCache(stats: EnhanceCacheStats): string {
  if (!stats.count) return `Empty · up to ${formatBytes(stats.capBytes)}`
  return `${formatBytes(stats.bytes)} of ${formatBytes(stats.capBytes)} · ${stats.count} ${stats.count === 1 ? 'page' : 'pages'}`
}

/** How pages move and look while reading. */
export function ReadingPane() {
  const [smooth, setSmooth] = useState<boolean | null>(null)
  const [restart, setRestart] = useState(false)
  const [cache, setCache] = useState<EnhanceCacheStats | null>(null)
  const { saving, error, save } = useSaving()
  useEffect(() => {
    if (!hasBackend()) return
    void save(async () => { setSmooth((await window.mangaShelf.getSettings()).gpuAcceleration) })
    void window.mangaShelf.getEnhanceCacheStats().then(setCache).catch(() => {})
  }, [save])

  return (
    <div>
      <h2>Reading</h2>
      <p className="set-lead">How pages move and look in the reader.</p>
      <SaveError error={error} />
      <SwitchItem title="Smooth animations" text="Page turns use the graphics card. Uses more memory." checked={smooth === true} disabled={smooth === null || saving}
        onChange={(on) => void save(async () => {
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
      <Item title="Sharpened pages" text="Pages sharpened by Enhance in the reader are kept, so they show instantly next time. The oldest are removed automatically." testId="enhance-cache" side={
        <button type="button" className="reader-control" data-testid="clear-enhance-cache" disabled={saving || !cache || cache.count === 0}
          onClick={() => void save(async () => { setCache(await window.mangaShelf.clearEnhanceCache()) })}>Clear</button>
      }>
        <p className="set-path" data-testid="enhance-cache-size">{cache ? describeCache(cache) : 'Checking…'}</p>
      </Item>
    </div>
  )
}
