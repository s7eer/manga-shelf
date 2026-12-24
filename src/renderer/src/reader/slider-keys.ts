/**
 * A slider that was moved with the mouse gives the keyboard back: Space, the arrows and the letters belong to the page
 * again. One that was reached with the keyboard keeps its keys, as everywhere.
 */
export function giveKeysBack(slider: HTMLInputElement): () => void {
  const press = () => {
    const over = new AbortController()
    const release = () => {
      over.abort()
      // The browser tells the new value after the release: only then may the slider lose the focus.
      window.setTimeout(() => slider.blur())
    }
    for (const name of ['pointerup', 'pointercancel']) document.addEventListener(name, release, { signal: over.signal })
  }
  slider.addEventListener('pointerdown', press)
  return () => slider.removeEventListener('pointerdown', press)
}
