import type { UpdateSnapshot } from '../../../shared/types'
import { AboutPane } from '../settings/AboutPane'
import { AccountsPane } from '../settings/AccountsPane'
import { LibraryPane } from '../settings/LibraryPane'
import { LookPane } from '../settings/LookPane'
import { ReadingPane } from '../settings/ReadingPane'
import { TranslationPane } from '../settings/TranslationPane'
import { UpscalingPane } from '../settings/UpscalingPane'
import { UpdateSettings } from '../components/Updates'
import { hasBackend } from '../state/library'
import type { SettingsSection } from '../state/nav'

const SECTIONS: [SettingsSection, string][] = [
  ['translation', 'Translation'], ['look', 'Look'], ['reading', 'Reading'], ['library', 'Library'], ['upscaling', 'Upscaling'], ['accounts', 'Accounts'], ['updates', 'Updates'], ['about', 'About']
]

/** The settings page: sections down the side, one open at a time. */
export function SettingsView({ section, updates, onSection }: { section: SettingsSection; updates: UpdateSnapshot | null; onSection: (section: SettingsSection) => void }) {
  return (
    <>
      <h1 className="set-title" id="settings-title">Settings</h1>
      <div className="set">
        <nav className="set-nav" aria-label="Settings sections">
          {SECTIONS.map(([id, name]) => (
            <button key={id} type="button" aria-current={section === id ? 'true' : undefined} data-testid={`settings-${id}`} onClick={() => onSection(id)}>{name}</button>
          ))}
        </nav>
        <div className="set-pane" key={section}>
          {!hasBackend() && <p className="dialog-error" role="alert">Settings are available in the desktop app.</p>}
          {section === 'translation' && <TranslationPane />}
          {section === 'look' && <LookPane />}
          {section === 'reading' && <ReadingPane />}
          {section === 'library' && <LibraryPane />}
          {section === 'upscaling' && <UpscalingPane />}
          {section === 'accounts' && hasBackend() && <AccountsPane />}
          {section === 'updates' && updates && <UpdateSettings snapshot={updates} />}
          {section === 'about' && <AboutPane />}
        </div>
      </div>
    </>
  )
}
