import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import { DEFAULT_TRANSLATE_PREFS, type Lettering } from '../../../shared/translate-prefs'
import { cleanLine, LINE_MAX } from '../../../shared/translate'
import { showNotice } from '../components/Notices'
import { friendlyMessage } from '../pdf/sources'
import { faceOf, fontFamilyOf, fontOf } from './fit'
import { mending, type Bubble } from './mending'
import { openBubble, type OpenBubble } from './open-bubble'
import { translationStore } from './store'
import { isLineAt } from './turned-lines'
import { brokenLike, placesFor, type Place } from './write-place'

interface Props {
  bubble: Bubble
  /** The page as it lies in the window now; null when it is gone. */
  frame(): DOMRect | null
  /** Words that were typed before and thrown away. */
  draft?: string
  onClose(): void
  /** Opens it once more with these words. */
  onAgain(draft: string): void
}

const asStyle = ({ left, top, width, height }: Place): CSSProperties => ({ left, top, width, height })
const flat = (typed: string): string => cleanLine(typed) ?? ''

/** A canvas that was drawn already, as a part of the page. */
function Piece({ canvas, place, name }: { canvas: HTMLCanvasElement; place: Place; name: string }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { host.current?.replaceChildren(canvas) }, [canvas])
  return <div ref={host} className="write-piece" data-testid={`write-${name}`} style={asStyle(place)} aria-hidden="true" />
}

/**
 * Writing the words of a bubble by hand, in the bubble itself and in its own lettering, with the original words beside it. Enter or a press beside
 * it keeps them, Escape does not.
 */
export function WriteBubble({ bubble, frame, draft, onClose, onAgain }: Props) {
  const { reader, page, line } = bubble
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [opened, setOpened] = useState<{ it: OpenBubble; lettering: Lettering } | null>(null)
  const [typed, setTyped] = useState(draft ?? line.text)
  const caret = useRef<number | null>(null)
  const undone = useRef<string[]>([])
  /** Where the page lies; where it lay last when it is gone for the moment. */
  const [rect, setRect] = useState<DOMRect | null>(null)
  /** The mouse went down beside the bubble, and not in the words. */
  const isBeside = useRef(false)

  useEffect(() => {
    dialog.current?.showModal()
    // The page finds its new place some time after the window has its new size.
    let next = 0, last = ''
    const follow = () => {
      const now = frame(), place = now ? [now.left, now.top, now.width, window.innerWidth, window.innerHeight].join() : last
      if (place !== last) { last = place; setRect(now) }
      next = requestAnimationFrame(follow)
    }
    follow()
    // The page under it stays where it is, and none is turned.
    const wheel = (event: WheelEvent) => { event.preventDefault(); event.stopPropagation() }
    const element = dialog.current
    element?.addEventListener('wheel', wheel, { passive: false })
    return () => { cancelAnimationFrame(next); element?.removeEventListener('wheel', wheel) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let gone = false
    void (async () => {
      const lettering = await window.mangaShelf.getTranslatePrefs(bubble.language).catch(() => DEFAULT_TRANSLATE_PREFS)
      const names = await translationStore.namesOf(bubble.title.work, bubble.language)
      const lines = translationStore.chapterIn(bubble.language, reader.sourceUrl).doc?.pages[page] ?? [line]
      const it = await openBubble(reader, page, lines.find((one) => isLineAt(one, line.box)) ?? line, lines, lettering, names)
      if (!gone) setOpened({ it, lettering })
    })().catch((error) => { if (!gone) { showNotice(friendlyMessage(error)); onClose() } })
    return () => { gone = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const placeholder = languageOf(opened?.lettering.language).capitals ? 'A' : 'ا'
  const set = opened && opened.it.set(flat(typed) || placeholder)
  const value = set ? brokenLike(typed, set.rows.map(({ text }) => text)) : typed
  useLayoutEffect(() => {
    if (caret.current !== null) field.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [value])
  const isOpen = !!opened
  useLayoutEffect(() => {
    if (!isOpen) return
    field.current?.focus({ preventScroll: true })
    field.current?.setSelectionRange(typed.length, typed.length)
  }, [isOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  const isChanged = flat(typed) !== line.text && !!flat(typed)
  const save = useCallback(() => {
    onClose()
    if (!isChanged) return
    void mending.write(bubble, typed).catch((error) => showNotice(friendlyMessage(error), [{ label: 'Bring back', run: () => onAgain(typed) }]))
  }, [bubble, typed, isChanged, onClose, onAgain])
  const cancel = () => {
    onClose()
    if (isChanged) showNotice('Your words were not kept.', [{ label: 'Bring back', run: () => onAgain(flat(typed)) }])
  }

  const change = (next: string, at: number) => {
    caret.current = at
    setTyped(next.replace(/\s/g, ' '))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); save() }
    // There is nothing else here that a key could go to.
    if (event.key === 'Tab') event.preventDefault()
    // The rows are broken anew after every letter, and with that the browser forgets what it could take back.
    if (event.ctrlKey && event.code === 'KeyZ') {
      event.preventDefault()
      const before = undone.current.pop()
      if (before !== undefined) change(before, before.length)
    }
  }

  const shown = opened && set && rect && (() => {
    const { it: { page: whole, piece: [l, t, r, b], light, small }, lettering } = opened
    const font = lettering.font, language = lettering.language ?? 'ar', row = languageOf(language), face = faceOf(font, language)
    const scale = rect.width / whole.width
    const { times, own, original } = placesFor({ left: rect.left + l * scale, top: rect.top + t * scale, width: (r - l) * scale, height: (b - t) * scale }, small * scale, window.innerWidth, window.innerHeight)
    const large = scale * times, size = set.size * large, step = size * face.line, [first] = set.rows
    const ink = document.createElement('canvas').getContext('2d')!
    ink.direction = row.direction
    ink.font = fontOf(font, size, language)
    ink.textBaseline = 'middle'
    // The page is lettered from the middle of the letters, a text field from the middle of the row.
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ink.measureText(row.capitals ? 'H' : 'ا')
    const width = own.width * 2, style: CSSProperties = {
      left: first.x * large - width / 2, top: first.y * large + (down - up) / 2 - step / 2, width, height: step * (set.rows.length + 1),
      fontFamily: fontFamilyOf(font, language), fontWeight: face.weight, fontSize: size, lineHeight: `${step}px`, ...(set.rim ? { WebkitTextStrokeWidth: set.rim * 2 * large } : {})
    }
    return { own, original, style, tone: light ? 'light' : 'dark', row }
  })()

  return (
    <dialog ref={dialog} className="write-bubble" aria-label="Write it myself" data-testid="write-bubble" onContextMenu={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); cancel() }}
      onMouseDown={(event) => { isBeside.current = event.target === event.currentTarget; if (event.target !== field.current) event.preventDefault() }}
      onClick={(event) => { event.stopPropagation(); if (isBeside.current && event.target === event.currentTarget) save() }}>
      {opened && shown && <>
        <Piece canvas={opened.it.original} place={shown.original} name="original" />
        <Piece canvas={opened.it.empty} place={shown.own} name="own" />
        <div className="write-words" style={asStyle(shown.own)} data-tone={shown.tone} data-rim={!!set?.rim}>
          <textarea ref={field} value={value} style={shown.style} dir={shown.row.direction} lang={shown.row.id as LanguageId} spellCheck={false} maxLength={LINE_MAX} aria-label="The words of this bubble" data-testid="write-field"
            onChange={(event) => { undone.current.push(typed); change(event.target.value, event.target.selectionStart) }} onKeyDown={onKeyDown} />
        </div>
      </>}
    </dialog>
  )
}
