import { useState } from 'react'
import { colourOf } from '../../../shared/look/choice'
import { DESIGNS, designOf, INK } from '../../../shared/look/designs'
import { MOST_OWN } from '../../../shared/look/own-design'
import { wornOf, type Worn } from '../../../shared/look/worked-out'
import { useLibrary } from '../state/library'
import { chooseLook, useLook } from '../state/look'
import { FULL, makeMine, pasteOwn } from '../state/own-looks'
import { LookColour } from './LookColour'
import { LookOwn } from './LookOwn'
import { LookPicture } from './LookPicture'
import { Item, SaveError, SwitchItem, useSaving } from './parts'

type Place = 'design' | 'light' | 'dark'

/** How the app looks: its design and its colour. */
export function LookPane() {
  const look = useLook(), { choice, worn, found } = look, { mine = [] } = choice, { library } = useLibrary()
  const { error, save } = useSaving()
  const [said, setSaid] = useState('')
  const all: Worn[] = [...DESIGNS, ...mine.map((own) => wornOf(own, colourOf(own.place ?? 'design', designOf(own.from) ?? INK, found)))]
  // A picture shows a design in its own colour, so that is what a press puts on.
  const designs = (name: string, place: Place, shown = all) => (
    <div className="look-designs" role="group" aria-label={name}>
      {shown.map((design) => (
        <button key={design.id} type="button" className="look-design" aria-label={design.name} title={design.own?.name} aria-pressed={choice[place] === design.id} data-testid={design.own ? 'design-own' : `design-${design.id}`}
          onClick={() => { setSaid(''); void save(() => chooseLook({ [place]: design.id, ...(design.own ? {} : { colour: 'design' }) })) }}>
          <LookPicture worn={design} />
        </button>
      ))}
    </div>
  )
  /** One that was changed to the other side stays where it was chosen. */
  const fitting = (place: 'light' | 'dark') => all.filter(({ id, ground }) => ground.light === (place === 'light') || choice[place] === id)
  const isFull = mine.length >= MOST_OWN
  return (
    <div>
      <h2>Look</h2>
      <SaveError error={error} />
      <SwitchItem title="Same as Windows" text="One design for light, one for dark." checked={choice.follow} testId="look-follow" onChange={(follow) => save(() => chooseLook({ follow }))} />
      {choice.follow
        ? <>
          <Item title="While Windows is light" testId="look-light">{designs('While Windows is light', 'light', fitting('light'))}</Item>
          <Item title="While Windows is dark" testId="look-dark">{designs('While Windows is dark', 'dark', fitting('dark'))}</Item>
        </>
        : <div className="set-item">{designs('Design', 'design')}</div>}
      <div className="look-more">
        {!worn.own && <button type="button" className="reader-control" disabled={isFull} title={isFull ? FULL : `A copy of ${worn.name} that you can change`} data-testid="make-mine" onClick={() => { setSaid(''); void save(makeMine) }}>Make it mine</button>}
        <button type="button" className="reader-control" data-testid="paste-design" onClick={() => void save(async () => setSaid(await pasteOwn()))}>Paste a design</button>
        {said && <span className="micro" role="status" data-testid="look-said">{said}</span>}
      </div>
      {worn.own && <LookOwn key={worn.id} own={worn.own} worn={worn} save={save} />}
      <LookColour look={look} hasSeries={library.series.length > 0} save={save} />
    </div>
  )
}
