/** The one colour of the app: that of the design, one of eight, one of the person's own, or one that is found. */
import { colourOf, type ColourChoice } from '../../../shared/look/choice'
import { COLOURS, designOf, INK } from '../../../shared/look/designs'
import { shadesOf } from '../../../shared/look/palette'
import { cssVars } from '../components/common'
import { chooseLook, tryLook, type Look } from '../state/look'
import { changeOwn, tryOwn } from '../state/own-looks'
import { ColourField, type Hex } from './ColourField'
import { Item } from './parts'

const FOUND: { id: ColourChoice; name: string }[] = [
  { id: 'design', name: 'The design’s own' }, { id: 'windows', name: 'From Windows' }, { id: 'work', name: 'From the series you read' }
]

/** `hasSeries`: there is one whose colour the app can take. Without one that choice would change nothing. */
export function LookColour({ look, hasSeries, save }: { look: Look; hasSeries: boolean; save: (work: () => Promise<void>) => Promise<void> }) {
  const { choice, worn, found } = look, { own } = worn
  /** The colour as a mark on this ground. */
  const seen = (colour: string): string => shadesOf(colour, worn.ground).mark
  const swatch = (colour: string) => cssVars({ '--c': seen(colour) })
  const isOn: ColourChoice = own ? own.place ?? 'design' : choice.colour, design = designOf(own?.from ?? worn.id) ?? INK
  const place = (colour: ColourChoice) => ({ place: colour === 'design' ? undefined : colour })
  const choose = (colour: ColourChoice) => () => void save(() => (own ? changeOwn(own.id, place(colour)) : chooseLook({ colour })))
  /** One of the eight keeps the last own colour for later, a design of one's own has it anyway. */
  const last = own ? worn.colour : choice.own ?? worn.colour, isListed = COLOURS.some(({ colour }) => colour === isOn)
  return (
    <Item title={own ? 'Accent colour' : 'Colour'} testId="look-colour">
      <div className="look-found" role="group" aria-label="Where the colour comes from">
        {FOUND.map(({ id, name }) => (
          <button key={id} type="button" className="reader-control" aria-pressed={isOn === id} data-testid={`colour-${id}`} disabled={id === 'work' && !hasSeries && isOn !== id} title={id === 'work' && !hasSeries ? 'Your library is still empty' : undefined} onClick={choose(id)}>
            <i className="look-swatch" style={swatch(colourOf(id, design, found))} aria-hidden="true" />{own && id === 'design' ? 'Auto' : name}
          </button>
        ))}
      </div>
      <div className="look-colours" role="group" aria-label="Colours">
        {COLOURS.map(({ name, colour }) => (
          <button key={name} type="button" className="look-pick" aria-label={name} title={name} aria-pressed={isOn === colour} style={swatch(colour)} data-testid={`colour-${name.toLowerCase()}`} onClick={choose(colour as Hex)} />
        ))}
        <ColourField key={worn.id} label="Your own colour" testId="colour-own" value={own ? seen(last) : last} isOn={isOn === last && !isListed}
          onTry={(colour) => (own ? tryOwn(own.id, place(colour)) : tryLook({ colour, own: colour }))}
          onKeep={(colour) => void save(() => (own ? changeOwn(own.id, place(colour)) : chooseLook({ colour, own: colour })))} />
      </div>
      {own && isOn.startsWith('#') && seen(isOn) !== isOn && <Moved />}
    </Item>
  )
}

/** Said beside a colour that is not quite the one somebody asked for. */
export const Moved = () => <small className="look-moved" role="status">Adjusted slightly so it stays readable.</small>
