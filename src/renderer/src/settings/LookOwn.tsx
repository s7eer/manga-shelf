/** A design of one's own, open to be changed: its name, and each part of it. What nobody touched is "Auto". */
import { useState, type ReactNode } from 'react'
import { designOf, INK } from '../../../shared/look/designs'
import { lineOf, LONGEST_NAME, type OwnDesign, type OwnPart } from '../../../shared/look/own-design'
import { paletteOf } from '../../../shared/look/palette'
import type { Moved as MovedPart, Worn } from '../../../shared/look/worked-out'
import { canUndo, changeOwn, deleteOwn, isReset, renameOwn, resetOwn, tryOwn, undoOwn } from '../state/own-looks'
import { ColourField, type Hex } from './ColourField'
import { Moved } from './LookColour'

type Save = (work: () => Promise<void>) => Promise<void>
/** What the second colour begins with: far enough from the first to be seen. */
const secondFor = ({ ground, colour }: Worn): Hex => (ground.light ? colour : '#4a2a6a') as Hex

export function LookOwn({ own, worn, save }: { own: OwnDesign; worn: Worn; save: Save }) {
  const [copied, setCopied] = useState(false)
  const { ground, around } = worn, values = paletteOf(worn), from = designOf(own.from) ?? INK
  const change = (part: OwnPart, value: string | undefined) => void save(() => changeOwn(own.id, { [part]: value }))
  const field = (part: OwnPart, label: string, value: string) => (
    <ColourField key={part} label={label} value={value} testId={`own-${part}`} isOn={part !== 'ground' && part !== 'second' && !!own[part]} onTry={(colour) => tryOwn(own.id, { [part]: colour })} onKeep={(colour) => change(part, colour)} />
  )
  const auto = (part: OwnPart, label: string) => (
    <button type="button" className="reader-control small" aria-label={`${label}: Auto`} aria-pressed={!own[part]} data-testid={`own-${part}-auto`} onClick={() => change(part, undefined)}>Auto</button>
  )
  /** One of a few, the usual one without a value of its own. */
  const pick = (part: OwnPart, label: string, choices: readonly (readonly [value: string | undefined, name: string])[], chosen: string | undefined = own[part]) => (
    <div className="switcher" role="group" aria-label={label}>
      {choices.map(([value, name]) => <button key={name} type="button" aria-pressed={chosen === value} data-testid={`own-${part}-${value?.replace('#', '') ?? 'usual'}`} onClick={() => change(part, value)}>{name}</button>)}
    </div>
  )
  return (
    <div className="set-item look-mine" data-testid="look-mine">
      <div className="look-head">
        <span className="field"><input key={`${own.id} ${own.name}`} aria-label="Name of the design" defaultValue={own.name} maxLength={LONGEST_NAME} spellCheck={false} dir="auto" data-testid="own-name"
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
          onBlur={(event) => { const { value } = event.target; if (value.trim()) void save(() => renameOwn(own, value)); else event.target.value = own.name }} /></span>
        <button type="button" className="reader-control" disabled={!canUndo(own.id)} data-testid="own-undo" onClick={() => void save(() => undoOwn(own.id))}>Undo</button>
        <button type="button" className="reader-control" disabled={isReset(own)} data-testid="own-reset" onClick={() => void save(() => resetOwn(own))}>Back to {from.name}</button>
        <button type="button" className="reader-control" data-testid="own-copy" onBlur={() => setCopied(false)} onClick={() => void save(async () => { await window.mangaShelf.copyText(lineOf(own)); setCopied(true) })}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="reader-control danger" data-testid="own-delete" onClick={() => void save(() => deleteOwn(own))}>Remove</button>
      </div>
      <Part name="Background" moved={is(worn, 'ground') || is(worn, 'second')}>
        {field('ground', 'Background', ground.flow?.[0] ?? ground.bg)}
        {ground.flow
          ? <>{field('second', 'Second colour of the background', ground.flow[1])}<button type="button" className="reader-control small" data-testid="own-second-off" onClick={() => change('second', undefined)}>One colour</button></>
          : <button type="button" className="reader-control small" data-testid="own-second-on" onClick={() => change('second', secondFor(worn))}>Two colours</button>}
      </Part>
      <Part name="Cards and panels" moved={is(worn, 'cards')}>{field('cards', 'Cards and panels', ground.surface)}{auto('cards', 'Cards and panels')}</Part>
      <Part name="Words" moved={is(worn, 'words')}>{field('words', 'Words', ground.text)}{auto('words', 'Words')}</Part>
      <Part name="New chapters" moved={!!own.fresh && values['--leaf'] !== own.fresh}>{field('fresh', 'New chapters', values['--leaf'])}{auto('fresh', 'New chapters')}</Part>
      <Part name="Large numbers">{pick('numbers', 'Large numbers', [[undefined, 'Pictures'], ['words', 'Like the words'], ['place', 'Same as the accent colour']])}</Part>
      <Part name="Corners">{pick('corners', 'Corners', [['sharp', 'Sharp'], [undefined, 'Usual'], ['round', 'Round']])}</Part>
      <Part name="Round a page" moved={is(worn, 'around')}>
        {pick('around', 'Round a page', [[undefined, 'Black'], ['ground', 'The background'], [own.around?.startsWith('#') ? own.around : ground.surface, 'A colour']])}
        {own.around?.startsWith('#') && around && field('around', 'Colour round a page', around.bg)}
      </Part>
    </div>
  )
}
const is = ({ moved }: Worn, part: MovedPart): boolean => !!moved?.includes(part)

const Part = ({ name, moved, children }: { name: string; moved?: boolean; children: ReactNode }) => (
  <div className="look-part"><h4>{name}</h4><div className="look-part-side">{children}</div>{moved && <Moved />}</div>
)
