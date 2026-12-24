import { Icon } from '../components/icons'
import { Option } from '../reader/ReaderTools'
import { SPEEDS } from './prefs'
import { languageName } from './sentences'
import { voiceName, type Sleep } from './speaker'
import { useNovelPrefs } from './usePrefs'
import type { VoiceControls } from './useVoice'

const SLEEPS: { value: Sleep; label: string }[] = [
  { value: null, label: 'Never' }, { value: 15, label: '15 min' }, { value: 30, label: '30 min' }, { value: 45, label: '45 min' }, { value: 'chapter', label: 'Chapter' }
]

interface Props {
  voice: VoiceControls
  /** The sentence that is read is not in the window. */
  away: boolean
  onFollow(): void
  onHide(): void
}

/** Reading aloud: pause, a sentence back and on, speed, voice, and when to stop. */
export function VoicePanel({ voice, away, onFollow, onHide }: Props) {
  const { speed } = useNovelPrefs()
  const missing = voice.trouble?.reason === 'no-voice' ? languageName(voice.trouble.lang) : null
  const says = voice.trouble?.reason === 'silent' ? 'Windows could not read this aloud. Check the sound of this PC and try again.'
    : voice.state === 'waiting' ? 'Waiting for the next chapter' : voice.state === 'paused' ? (voice.slept ? 'Stopped by the timer' : 'Paused') : 'Reading aloud'
  return (
    <div className="reader-tools novel-voice" id="novel-voice-panel" role="group" aria-label="Read aloud" data-state={missing ? 'no-voice' : voice.state}>
      {missing ? <>
        <p className="novel-voice-hint" role="alert" data-testid="no-voice">
          Windows has no {missing} voice yet. Add one in its settings under Manage voices, then restart Manga Shelf.
        </p>
        <div className="translate-actions">
          <button type="button" className="reader-control small" data-testid="speech-settings" onClick={() => window.mangaShelf.openSpeechSettings()}>Open Windows settings</button>
          <button type="button" className="reader-control small" onClick={() => window.mangaShelf.relaunch()}>Restart</button>
          <button type="button" className="reader-control small" onClick={voice.stop}>Close</button>
        </div>
      </> : <>
        <div className="novel-voice-keys">
          <button type="button" className="dock-button" title="A sentence back" onClick={() => voice.step(-1)}><Icon name="back" /><span className="sr-only">A sentence back</span></button>
          <button type="button" className="dock-button" id="voice-pause" title={voice.state === 'paused' ? 'Go on (Space)' : 'Pause (Space)'} onClick={voice.toggle}>
            <Icon name={voice.state === 'paused' ? 'play' : 'pause'} /><span className="sr-only">{voice.state === 'paused' ? 'Go on' : 'Pause'}</span>
          </button>
          <button type="button" className="dock-button novel-onward" title="A sentence further" onClick={() => voice.step(1)}><Icon name="back" /><span className="sr-only">A sentence further</span></button>
          <p role="status" data-testid="voice-state">{says}</p>
        </div>
        {away && <button type="button" className="reader-control small" onClick={onFollow}>Go to the sentence</button>}
        <Option label="Speed">
          {SPEEDS.map((value) => <button key={value} type="button" aria-pressed={speed === value} onClick={() => voice.setSpeed(value)}>{value}&#215;</button>)}
        </Option>
        {voice.voices.length > 1 && (
          <Option label="Voice">
            {voice.voices.map((entry) => <button key={entry.voiceURI} type="button" aria-pressed={voice.voice?.voiceURI === entry.voiceURI} onClick={() => voice.setVoice(entry)}>{voiceName(entry)}</button>)}
          </Option>
        )}
        <Option label="Stop after">
          {SLEEPS.map(({ value, label }) => <button key={label} type="button" data-testid={`sleep-${value ?? 'never'}`} aria-pressed={voice.sleep === value} onClick={() => voice.setSleep(value)}>{label}</button>)}
        </Option>
        <div className="translate-actions">
          <button type="button" className="reader-control small" data-testid="voice-stop" onClick={voice.stop}>Stop reading</button>
          <button type="button" className="reader-control small" onClick={onHide}>Hide</button>
        </div>
        <p className="micro">Press a sentence to hear it from there.</p>
      </>}
    </div>
  )
}
