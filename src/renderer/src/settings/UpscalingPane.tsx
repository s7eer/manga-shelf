import { useEffect, useState } from 'react'
import type { UpscaleSettings, UpscalerModelChoice } from '../../../shared/types'
import { SCREENS, factorFor, type ScreenHeight } from '../../../shared/upscale-size'
import { hasBackend } from '../state/library'
import { Choices, Item, SaveError, useSaving } from './parts'
import { UpscalePreview } from './UpscalePreview'

const SCREEN_NAMES: Record<ScreenHeight, [string, string]> = {
  1080: ['Full HD', '1920 × 1080'], 1440: ['2K', '2560 × 1440'], 2160: ['4K', '3840 × 2160']
}
/** Pages as sites and scans have them: height, with the usual shape. */
const EXAMPLES: [string, number][] = [['Small', 1087], ['Usual', 1600], ['Large', 2400]]
type ScreenId = 'own' | `${ScreenHeight}`

/** How far chapters are upscaled: for a screen, not by a number. */
export function UpscalingPane() {
  const [settings, setSettings] = useState<UpscaleSettings | null>(null)
  const { saving, error, save } = useSaving()
  useEffect(() => {
    if (hasBackend()) void save(async () => { setSettings(await window.mangaShelf.getUpscaleSettings()) })
  }, [save])

  const screen = settings ? settings.screen ?? settings.ownScreen : null
  const strong = settings?.model === 'x4plus-anime'
  const status = settings
    ? settings.status.available ? `Ready${settings.status.gpuName ? ` · ${settings.status.gpuName}` : ''}` : settings.status.reason ?? 'The upscaler is not available.'
    : 'Checking the upscaler…'
  return (
    <div className="set-with-preview">
    <div>
      <h2>Upscaling</h2>
      <p className="set-lead">Makes small pages sharp on your screen. Pages that are already sharp enough are left as they are.</p>
      <SaveError error={error} />
      <Item title="Make pages sharp for">
        <Choices<ScreenId> label="Make pages sharp for" columns={2} disabled={!settings || saving}
          value={settings ? (settings.screen ? `${settings.screen}` : 'own') : null}
          choices={[
            { id: 'own', name: 'This screen', text: settings ? `Chosen by itself: ${SCREEN_NAMES[settings.ownScreen][0]}` : 'Checking…', testId: 'upscale-screen-own' },
            ...SCREENS.map((height) => ({ id: `${height}` as const, name: SCREEN_NAMES[height][0], text: SCREEN_NAMES[height][1], testId: `upscale-screen-${height}` }))
          ]}
          onChoose={(id) => void save(async () => { setSettings(await window.mangaShelf.setUpscaleScreen(id === 'own' ? null : (Number(id) as ScreenHeight))) })} />
        {screen && (
          <table className="set-facts" data-testid="upscale-examples">
            <thead><tr><th>Page in the chapter</th><th>What happens</th><th>Becomes</th></tr></thead>
            <tbody>
              {EXAMPLES.map(([name, height]) => {
                const needed = factorFor({ width: height * 0.7, height }, screen)
                const factor = needed > 1 && strong ? 4 : needed
                return (
                  <tr key={name}>
                    <td>{name}, {height} tall</td>
                    <td>{factor === 1 ? 'Left as it is' : `Upscaled ${factor}×`}</td>
                    <td>{height * factor}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Item>
      <Item title="Drawing model">
        <Choices<UpscalerModelChoice> label="Drawing model" columns={2} disabled={!settings || saving} value={settings?.model ?? null}
          choices={[
            { id: 'animevideov3', name: 'Standard', text: 'Fast, keeps the drawing natural.', testId: 'upscale-model-video' },
            { id: 'x4plus-anime', name: 'Strong lines', text: 'Darker, harder lines. Always 4×, about 3 times slower.', testId: 'upscale-model-x4' }
          ]}
          onChoose={(model) => void save(async () => { setSettings(await window.mangaShelf.setUpscaleModel(model)) })} />
        <p className="micro" data-testid="upscaler-status" role="status">{status}</p>
      </Item>
      <Item title="Output folder" text="Upscaled chapters become an extra edition in the reader, saved outside your manga folders." testId="upscale-output-folder" side={
        <button type="button" className="reader-control" disabled={!settings || saving} data-testid="choose-upscale-folder"
          onClick={() => void save(async () => {
            const saved = await window.mangaShelf.pickUpscaleOutputFolder()
            if (saved) setSettings(saved)
          })}>Choose&#8230;</button>
      }>
        <p className="set-path" title={settings?.outputFolder} data-testid="upscale-output-path">{settings?.outputFolder ?? 'Default'}</p>
      </Item>
    </div>
    {settings?.status.available && <UpscalePreview model={settings.model} />}
    </div>
  )
}
