import { Icon } from '../components/icons'
import { Option } from '../reader/ReaderTools'
import { SPEEDS } from './prefs'
import { languageName } from '../../../shared/languages'
import { voiceName, type Sleep } from './speaker'
import { useNovelPrefs } from './usePrefs'
import type { VoiceControls } from './useVoice'

const SLEEPS: { value: Sleep; label: string }[] = [
  { value: null, label: 'Never' }, { value: 15, label: '15 min' }, { value: 30, label: '30 min' }, { value: 45, label: '45 min' }, { value: 'chapter', label: 'Chapter' }
]

/** What the voice is doing, when that is not simply reading. */
export const voiceSays = ({ state, slept, trouble }: VoiceControls): string | null =>
  trouble ? null : state === 'waiting' ? 'Waiting for the chapter' : slept ? 'Stopped by the timer' : state === 'paused' ? 'Paused' : null

/** The voice's own keys, in the bar in place of the slider: back, pause, on, stop. */
export function VoiceKeys({ voice }: { voice: VoiceControls }) {
  const still = voice.state === 'paused'
  return (
    <div className="dock-group" role="group" aria-label="Reading aloud" data-testid="voice-keys" data-state={voice.state}>
      <button type="button" className="dock-button" title="Previous sentence" onClick={() => voice.step(-1)}><Icon name="back" /><span className="sr-only">Previous sentence</span></button>
      <button type="button" className="dock-button" id="voice-pause" title={still ? 'Continue (Space)' : 'Pause (Space)'} onClick={voice.toggle}><Icon name={still ? 'play' : 'pause'} /><span className="sr-only">{still ? 'Continue' : 'Pause'}</span></button>
      <button type="button" className="dock-button novel-onward" title="Next sentence" onClick={() => voice.step(1)}><Icon name="back" /><span className="sr-only">Next sentence</span></button>
      <button type="button" className="dock-button" id="voice-stop" title="Stop reading aloud (R)" onClick={voice.stop}><span aria-hidden="true">&#215;</span><span className="sr-only">Stop reading aloud</span></button>
      <span className="sr-only" role="status">{voiceSays(voice) ?? 'Reading aloud'}</span>
    </div>
  )
}

/** How it is read aloud: speed, voice, and when to stop. Without a voice for the language, how to get one. */
export function VoicePanel({ voice }: { voice: VoiceControls }) {
  const { speed } = useNovelPrefs()
  if (voice.trouble?.reason === 'no-voice') {
    return (
      <div className="reader-tools novel-voice" id="novel-voice-panel" role="group" aria-label="Read aloud">
        <p className="novel-voice-hint" role="alert" data-testid="no-voice">
          Windows has no {languageName(voice.trouble.lang)} voice yet. Add one in its settings, under Manage voices, then restart Manga Shelf.
        </p>
        <div className="translate-actions">
          <button type="button" className="reader-control small" data-testid="speech-settings" onClick={() => window.mangaShelf.openSpeechSettings()}>Open Windows settings</button>
          <button type="button" className="reader-control small" onClick={() => window.mangaShelf.relaunch()}>Restart</button>
          <button type="button" className="reader-control small" onClick={voice.stop}>Close</button>
        </div>
      </div>
    )
  }
  return (
    <div className="reader-tools novel-voice" id="novel-voice-panel" role="group" aria-label="Read aloud">
      {voice.trouble && <p className="novel-voice-hint" role="alert">Windows could not read this aloud. Check the speakers and volume, then try again.</p>}
      <Option label="Speed">
        {SPEEDS.map((value) => <button key={value} type="button" data-testid={`speed-${value}`} aria-pressed={speed === value} onClick={() => voice.setSpeed(value)}>{value}&#215;</button>)}
      </Option>
      {voice.voices.length > 1 && (
        <Option label="Voice">
          {voice.voices.map((entry) => <button key={entry.voiceURI} type="button" aria-pressed={voice.voice?.voiceURI === entry.voiceURI} onClick={() => voice.setVoice(entry)}>{voiceName(entry)}</button>)}
        </Option>
      )}
      <Option label="Stop after">
        {SLEEPS.map(({ value, label }) => <button key={label} type="button" data-testid={`sleep-${value ?? 'never'}`} aria-pressed={voice.sleep === value} onClick={() => voice.setSleep(value)}>{label}</button>)}
      </Option>
      <p className="micro">Press a sentence to hear it from there.</p>
    </div>
  )
}
