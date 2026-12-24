import type { Mouth, Voice } from './speaker'

/** The voices of Windows through the window's own speech synthesis: nothing is sent anywhere, and no text goes on a command line. */

/** Kept while it speaks, or the browser may forget it and never say that it ended. */
const speaking = new Set<SpeechSynthesisUtterance>()

export const mouth: Mouth = {
  say(text, voice, rate, on) {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = window.speechSynthesis.getVoices().find((known) => known.voiceURI === voice.voiceURI) ?? null
    utterance.lang = voice.lang
    utterance.rate = rate
    utterance.onstart = on.start
    utterance.onend = on.end
    utterance.onerror = on.end
    speaking.clear()
    speaking.add(utterance)
    window.speechSynthesis.speak(utterance)
  },
  hush() {
    speaking.clear()
    window.speechSynthesis.cancel()
  }
}

/** The voices Windows has. The list is empty for a moment after the start, and says when it is there. */
export function watchVoices(listener: (voices: Voice[]) => void): () => void {
  const tell = (): void => listener(window.speechSynthesis.getVoices())
  tell()
  window.speechSynthesis.addEventListener('voiceschanged', tell)
  return () => window.speechSynthesis.removeEventListener('voiceschanged', tell)
}
