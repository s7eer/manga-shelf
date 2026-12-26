/** Leaning strips, cut-out numbers, the red line and the chapter ruler in their states, with made-up works. Drawn by tests/e2e/strips.mjs. */
import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/renderer/src/styles/fonts'
import '../../../src/renderer/src/styles/system.css'
import '../../../src/renderer/src/styles/prototype.css'
import '../../../src/renderer/src/styles/parts.css'
import '../../../src/renderer/src/styles/app.css'
import '../../../src/renderer/src/styles/lean-strip.css'
import '../../../src/renderer/src/styles/chapter-ruler.css'
import '../../../src/renderer/src/styles/light.css'
import { ChapterRuler } from '../../../src/renderer/src/strips/ChapterRuler'
import { chaptersOf, hereWords, missingWords, placeAt } from '../../../src/renderer/src/strips/chapter-ruler'
import { CutNumber } from '../../../src/renderer/src/strips/CutNumber'
import { LeanStrip } from '../../../src/renderer/src/strips/LeanStrip'
import { RedLine } from '../../../src/renderer/src/strips/RedLine'
import { boneRows, wallRows } from '../../../src/renderer/src/strips/strip-rows'
import { useRoom } from '../../../src/renderer/src/strips/useRoom'

const NAMES = ['Silver Alley', 'The Clockmaker Who Never Slept Again After the Long Winter', 'Harbour', 'حارس المنارة', 'Ninth Bell', 'A Map of Quiet Rivers', 'Otter and Ash', 'سيدة البحار السبعة الأخيرة']
const PICTURES = 12
const at = (name) => new URL(`pictures/${name}.png`, location.href).href
const cover = (i) => at(`cover-${i % PICTURES}`)
const work = (key, i, more = {}) => ({ key, name: NAMES[i % NAMES.length], cover: cover(i), art: i % 3 ? null : at(`wide-${i % 2}`), number: ['7', '31.5', '143', '1290'][i % 4], lines: [{ text: 'Paper Moon' }], ...more })
const works = (name, count, from = 0, more) => Array.from({ length: count }, (_, i) => work(`${name}-${i}`, i + from, more))

const FIRST = [
  { kind: 'work', key: 'a', weight: 2.1, work: work('first-0', 0, { number: '291', lines: [{ text: '2 new, you are at 289', mark: 'new' }, { text: '2 days, Paper Moon' }] }) },
  { kind: 'work', key: 'b', weight: 1.5, work: work('first-1', 3, { number: '898', lines: [{ text: '3 new, you are at 86', mark: 'new' }, { text: '50 min, Paper Moon' }] }) },
  { kind: 'line', key: 'here', words: 'You were here', when: 'Sunday, 21:40' },
  ...[4, 5, 6, 7].map((i) => ({ kind: 'work', key: `c${i}`, work: work(`first-${i}`, i, { lines: [{ text: `Page ${i} of 19`, mark: 'here' }, { text: 'Paper Moon' }] }) }))
]
const GROUPS = [
  { key: 'today', name: 'Today', known: works('today', 14), rest: works('today-few', 20, 5), count: 44 },
  { key: 'yesterday', name: 'Yesterday', known: [...works('yesterday', 9, 3), work('no-cover', 2, { cover: null, art: null }), work('lost-cover', 4, { cover: at('lost') }), work('away', 6, { away: true })], rest: works('yesterday-few', 9, 1) },
  { key: 'before', known: works('before', 200, 2, { seen: true }), line: {} }
]

function Page() {
  const [ref, room] = useRoom()
  const [pressed, setPressed] = useState(''), [open, setOpen] = useState(null), [picked, setPicked] = useState(''), [volume, setVolume] = useState('3'), [last, setLast] = useState(5)
  const rows = useMemo(() => wallRows(GROUPS, room, { more: true }), [room]), bones = useMemo(() => boneRows(room, 1, { name: 'On its way' }), [room])
  const few = GROUPS.find(({ key }) => `${key} rest` === open)
  const chapters = useMemo(() => ({
    late: chaptersOf([[127, 291]]), halves: chaptersOf([[1, 9], 10.5, [11, 24]]), five: chaptersOf([1, 2, 4, 5]), begun: chaptersOf([[1, 4]], { last }), many: chaptersOf([[1, 2600], [2602, 5000]]),
    silent: chaptersOf([[1, 120]]).map((chapter) => ({ ...chapter, waits: chapter.number < 40 || chapter.number > 60 })), shelf: chaptersOf([[1, 60]])
  }), [last])
  const volumes = useMemo(() => Array.from({ length: 12 }, (_, i) => ({ name: String(i + 1), from: i * 5, to: i * 5 + 4 })), [])
  const rulers = [
    ['late', { picture: at('wide-0'), place: placeAt(chapters.late, 240), note: <>Chapters 1 to 126 are not here<small>In English they are on Paper Moon</small></> }], ['halves', { place: { index: 9, inside: 0.4 } }],
    ['five', { picture: at('wide-1') }], ['begun', { picture: at('wide-0'), place: { index: 1, inside: 0.4 } }], ['many', { place: placeAt(chapters.many, 1200) }], ['silent', { picture: at('wide-1') }]
  ]
  return (
    <div className="shell" style={{ '--in': '24px', overflowX: 'clip' }}>
      <div ref={ref} style={{ marginInlineEnd: 'calc(clamp(20px, 3vw, 44px) * -1)' }}>
        <LeanStrip slots={FIRST} room={room} size="tall" label="Yours" onOpen={({ key }) => setPressed(key)} />
        <div style={{ height: 48 }} />
        <section id="wall">
          {rows.map(({ key, slots }) => (
            <div key={key} style={{ marginBlockEnd: slots.at(-1).kind === 'rest' ? 48 : 24 }}>
              <LeanStrip slots={slots} room={room} openRest={open} onOpen={({ key: one }) => setPressed(one)} onMenu={({ key: one }) => setPressed(`menu ${one}`)} onRest={(one) => setOpen(open === one ? null : one)} />
              {few && slots.some(({ key: one }) => one === open) && wallRows([{ key: 'few', known: few.rest, leads: false }], room, { size: 'few' }).map((row) => <LeanStrip key={row.key} slots={row.slots} room={room} size="few" onOpen={({ key: one }) => setPressed(one)} />)}
            </div>
          ))}
        </section>
        <section id="bones">{bones.map(({ key, slots }) => <LeanStrip key={key} slots={slots} room={room} onOpen={() => {}} />)}</section>
      </div>
      <section id="alone" style={{ display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'end', marginBlock: 48 }}>
        <CutNumber text="24" size={96} src={cover(1)} /><CutNumber text="24" size={96} src={at('dark')} /><CutNumber text="24" size={96} src={null} />
        <span style={{ display: 'flex', gap: 12, alignItems: 'end' }}><img src={cover(2)} alt="" height={160} /><RedLine high={200} /><img src={cover(3)} alt="" height={200} /></span>
        <ol style={{ flex: 1, padding: 0 }}><RedLine across="li" words="You are at 289" /></ol>
      </section>
      {rulers.map(([name, more]) => <section key={name} id={name} style={{ marginBlockEnd: 48 }}><ChapterRuler chapters={chapters[name]} label={name} onPick={(i) => setPicked(chapters[name][i].name)} {...more} /></section>)}
      <section id="shelf"><ChapterRuler look="bar" chapters={chapters.shelf} volumes={volumes} place={{ index: 11 }} chosen={volume} end="60, in July" label="shelf" onPick={(i) => setVolume(volumes.find(({ to }) => i <= to).name)} /></section>
      <section id="few" style={{ marginBlockStart: 48 }}><ChapterRuler look="bar" chapters={chapters.five} place={{ index: 1, inside: 0.5 }} label="few" onPick={() => {}} /></section>
      <section id="lines" style={{ width: 460, marginBlockStart: 48 }}>
        {[[[1, 291]], [[127, 291]], [242], [[1, 15], [17, 291]]].map((has, i) => { const own = chaptersOf(has, { last: 291 }); return <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 16, alignItems: 'center', height: 44 }}><ChapterRuler look="line" chapters={own} place={placeAt(own, 289)} label={`Site ${i + 1}`} /><small>{hereWords(own)}, {missingWords(own) ?? 'no gaps'}</small></div> })}
        {[[[1, 5]], [[1, 2], 4]].map((has, i) => { const own = chaptersOf(has, { last: 5 }); return <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 16, alignItems: 'center', height: 44 }}><ChapterRuler look="line" chapters={own} place={placeAt(own, 4, 0.5)} label={`Site ${i + 1} of five`} /><small>{hereWords(own)}, {missingWords(own) ?? 'no gaps'}</small></div> })}
      </section>
      <button type="button" id="more" onClick={() => setLast(8)}>More chapters</button>
      <output id="pressed">{pressed}</output> <output id="picked">{picked}</output> <output id="volume">{volume}</output>
    </div>
  )
}
createRoot(document.getElementById('root')).render(<Page />)
