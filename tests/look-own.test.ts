/** A design of a person's own: whatever is chosen in it can be read, and whatever a file or a stranger's line says is looked at. */
import { describe, expect, it } from 'vitest'
import { joinSettings } from '../src/main/backup/join-settings'
import { joinLooks, lookOf, readLook, USUAL_LOOK } from '../src/shared/look/choice'
import { contrast, leastContrast } from '../src/shared/look/colour'
import { DESIGNS, designOf, type Ground } from '../src/shared/look/designs'
import { cleanName, copyOf, freeName, fromLine, lineOf, MOST_OWN, readOwn, readOwns, type OwnDesign, type OwnPart } from '../src/shared/look/own-design'
import { along, FOR_MARKS, FOR_WORDS, groundsOf, NUMBER_ON_DARK, NUMBER_ON_LIGHT, paletteAround, paletteOf, type Palette } from '../src/shared/look/palette'
import { wornOf } from '../src/shared/look/worked-out'

const HARD = ['#ffff00', '#ffffff', '#000000', '#808080', '#5a5a5a', '#0000ff', '#00ff00', '#ff0000', '#00ffff', '#ff00ff', '#7a5c00', '#c0ffc0', '#2b0000', '#ff8800']
const own = (parts: Partial<OwnDesign> = {}): OwnDesign => ({ id: 'own-test01', name: 'Mine', from: 'ink', ground: '#08090b', ...parts })

/** Everything that stands on a ground somewhere in the app. */
function faultsOf(name: string, ground: Ground, values: Palette): string[] {
  const grounds = groundsOf(ground), least = (part: string): number => leastContrast(values[part as `--${string}`], grounds)
  const red = values['--red'], [r, g, b] = [1, 3, 5].map((at) => parseInt(red.slice(at, at + 2), 16))
  return [
    ...['--text', '--soft', '--muted', '--leaf', '--gold', '--accent-soft', '--red-soft'].filter((part) => least(part) < FOR_WORDS).map((part) => `${part} ${values[part as `--${string}`]} ${least(part).toFixed(2)}`),
    ...['--dim', '--accent'].filter((part) => least(part) < FOR_MARKS).map((part) => `${part} ${least(part).toFixed(2)}`),
    ...([['--on-light', '--text'], ['--on-light', '--text-press'], ['--on-accent', '--accent-plate'], ['--on-light', '--gold'], ['--accent-soft', '--accent-deep'], ['--red-soft', '--maroon']] as const)
      .filter(([one, other]) => contrast(values[one], values[other]) < FOR_WORDS).map(([one, other]) => `${one} on ${other} ${contrast(values[one], values[other]).toFixed(2)}`),
    ...(leastContrast(red, [ground.bg, ground.surface]) < FOR_WORDS || r < Math.max(g, b) * 1.4 ? [`red ${red}`] : [])
  ].map((fault) => `${name}: ${fault}`)
}
const check = (design: OwnDesign, colour?: string): string[] => {
  const worn = wornOf(design, colour), name = JSON.stringify({ ...design, id: undefined, name: undefined, from: undefined, colour })
  return [...faultsOf(name, worn.ground, paletteOf(worn)), ...(worn.around ? faultsOf(`${name} around`, worn.around, paletteAround(worn)) : [])]
}

describe('whatever is chosen can be read', () => {
  it('any ground, with everything else worked out', () => {
    const many = Array.from({ length: 6 ** 3 }, (_, at) => `#${[at % 6, Math.floor(at / 6) % 6, Math.floor(at / 36)].map((part) => (part * 51).toString(16).padStart(2, '0')).join('')}`)
    expect([...HARD, ...many].flatMap((ground) => check(own({ ground })))).toEqual([])
  })
  it.each(['cards', 'words', 'fresh', 'around', 'place'] as const)('any colour for %s, on any ground', (part) => {
    expect(HARD.flatMap((ground) => HARD.flatMap((colour) => (part === 'place' ? check(own({ ground }), colour) : check(own({ ground, [part]: colour })))))).toEqual([])
  })
  it('two grounds that flow into each other, at the darkest and the lightest place of them', () => {
    expect(HARD.flatMap((ground) => HARD.flatMap((second) => check(own({ ground, second, around: 'ground' }))))).toEqual([])
  })
  it('all of it by hand at once', () => {
    const faults = HARD.flatMap((ground, at) => HARD.flatMap((words, step) => check(own({ ground, words, second: HARD[(at + step) % HARD.length], cards: HARD[(at * 3 + step) % HARD.length], fresh: HARD[(step * 5 + 1) % HARD.length] }), HARD[(at + step * 7) % HARD.length])))
    expect(faults).toEqual([])
  })
  it('a number cut out of a picture stands out from every ground, wherever it lies on it', () => {
    const faults = HARD.flatMap((ground) => [undefined, ...HARD].flatMap((second) => {
      const worn = wornOf(own({ ground, second })), veil = parseInt(paletteOf(worn)['--number-veil'].slice(1, 3), 16) / 255, { light, flow, bg } = worn.ground
      const grey = Math.round((light ? NUMBER_ON_LIGHT * veil : 1 - (1 - NUMBER_ON_DARK) * (1 - veil)) * 255).toString(16).padStart(2, '0')
      const found = leastContrast(`#${grey.repeat(3)}`, flow ? along(flow) : [bg])
      return found < FOR_MARKS ? [`${ground} ${second}: ${found.toFixed(2)}`] : []
    }))
    expect(faults).toEqual([])
  })
})

describe('Auto', () => {
  it('a copy looks like the design it is made from, value by value', () => {
    for (const design of DESIGNS) expect(paletteOf(wornOf(copyOf(design, 'own-test01', [])))).toEqual(paletteOf(design))
  })
  it('one part by hand leaves the others as they are worked out', () => {
    const plain = wornOf(own({ ground: '#10202a' })).ground, words = wornOf(own({ ground: '#10202a', words: '#ffeecc' })).ground, cards = wornOf(own({ ground: '#10202a', cards: '#203a4a' })).ground
    expect(words).toMatchObject({ bg: plain.bg, surface: plain.surface, raised: plain.raised, text: '#ffeecc' })
    expect(cards).toMatchObject({ bg: plain.bg, surface: '#203a4a' })
    expect(paletteOf(wornOf(own({ fresh: '#00e5ff' })))['--leaf']).toBe('#00e5ff')
  })
  it('says which colours were moved, and moves none that can be read', () => {
    expect(wornOf(own({ ground: '#2a1048', second: '#06324d', words: '#ffffff', around: '#101010' })).moved).toEqual([])
    expect(wornOf(own({ ground: '#808080', words: '#000000', cards: '#777777' })).moved).toContain('ground')
    expect(wornOf(own({ ground: '#000000', words: '#111111' })).moved).toEqual(['words'])
    expect(wornOf(own({ ground: '#ffffff', around: '#808080' })).moved).toEqual(['around'])
  })
  it('corners, numbers and what lies round a page', () => {
    const plain = paletteOf(wornOf(own())), other = paletteOf(wornOf(own({ corners: 'round', numbers: 'words', around: '#ffe0cc' })))
    expect([plain['--r-press'], plain['--around'], plain['--around-flow']]).toEqual(['4px', '#000000', 'none'])
    expect([other['--r-press'], other['--around'], other['--number']]).toEqual(['12px', '#ffe0cc', other['--text']])
    expect(paletteOf(wornOf(own({ corners: 'sharp' })))['--r-hold']).toBe('0px')
    expect(paletteOf(wornOf(own({ second: '#101830', around: 'ground' })))['--around-flow']).toContain('linear-gradient')
  })
})

describe('as one line of text', () => {
  const full = own({ name: 'ليل = البحر; 5%', ground: '#2a1048', second: '#06324d', cards: '#202a57', words: '#f1f3fb', place: '#ff8a5c', fresh: '#7fd1a0', numbers: 'place', corners: 'round', around: 'ground' })
  it('says everything and is read again', () => {
    expect(lineOf(full)).not.toMatch(/[\n\r]/)
    expect(fromLine(lineOf(full), full.id)).toEqual(full)
    expect(fromLine(`  ${lineOf(own({ place: 'work' }))}\n`, 'own-test01')).toEqual(own({ place: 'work' }))
    expect(lineOf(own({ name: '😀'.repeat(24) })).length).toBeLessThan(600)
  })
  const head = 'manga-shelf-design name=A from=ink ground=000000'
  it.each([
    '', 'hello', '{}', 'manga-shelf-design', 'manga-shelf-design name=A from=ink', 'manga-shelf-design from=ink ground=000000', 'manga-shelf-design name=A from=gone ground=000000', 'manga-shelf-design name=%E0%A4%A from=ink ground=000000',
    `${head} ground=111111`, `${head} words=red`, `${head} words=url(x)`, `${head} words=12345`, `${head} evil=111111`, `${head} __proto__=111111`, `${head} constructor=111111`, `${head} id=own-abcdef`, `${head} corners=huge`,
    `${head} numbers=111111`, `${head} place=ground`, `${head} around=work`, `${head} second=000000;}body{display:none`, `${head} name=B`, `${head} words`, `${head} =1`, `x ${head}`, `${head} ${'a'.repeat(600)}`
  ])('is no design: %s', (line) => expect(fromLine(line, 'own-test01')).toBeNull())
  it('is none when it is no text at all', () => { for (const raw of [null, undefined, 5, {}, [head]]) expect(fromLine(raw, 'own-test01')).toBeNull() })
  it('brings no signs in its name that nobody sees', () => {
    expect(fromLine(`manga-shelf-design name=${encodeURIComponent('A‮​\nB\u0000<b>')} from=ink ground=000000`, 'own-test01')?.name).toBe('A B <b>')
    expect(cleanName('x'.repeat(500))).toHaveLength(24)
    expect(fromLine(`manga-shelf-design name=${encodeURIComponent('​‮')} from=ink ground=000000`, 'own-test01')).toBeNull()
  })
})

describe('in the settings', () => {
  it('only what is known is taken over, part by part', () => {
    expect(readOwn({ ...own(), words: 'red', cards: '#FFFFFF', place: 'design', numbers: 5, corners: 'round', around: '#101010', onclick: 'x' })).toEqual(own({ corners: 'round', around: '#101010' }))
    expect(readOwn({ id: 'own-abcd', from: 'gone', name: '  ' })).toEqual({ id: 'own-abcd', from: 'ink', name: 'My Ink', ground: '#08090b' })
    for (const raw of [null, 5, 'own-abcd', [], {}, { id: 'ink' }, { id: 'own-../..' }, { id: '__proto__' }]) expect(readOwn(raw)).toBeNull()
  })
  it('twelve at most, and none twice', () => {
    const many = Array.from({ length: 30 }, (_, at) => own({ id: `own-many${at}` }))
    expect(readOwns([many[0], ...many])).toHaveLength(MOST_OWN)
    expect(readOwns([many[0], ...many]).map(({ id }) => id)).toEqual(many.slice(0, 12).map(({ id }) => id))
    expect(readOwns('own')).toEqual([])
  })
  it('one that is on and gone gives way to the standard one', () => {
    expect(readLook({ ...USUAL_LOOK, design: 'own-test01' }).design).toBe('ink')
    expect(readLook({ ...USUAL_LOOK, design: 'own-test01', light: 'own-test01', mine: [own()] })).toMatchObject({ design: 'own-test01', light: 'own-test01' })
  })
  it('takes its colour from Windows, from the work, or as it was made', () => {
    const on = (place?: OwnDesign['place']) => lookOf({ ...USUAL_LOOK, design: 'own-test01', colour: '#123456', mine: [own({ from: 'night', place })] }, true, { windows: '#0078d4', work: null }).colour
    expect([on(), on('windows'), on('work'), on('#abcdef')]).toEqual([designOf('night')!.colour, '#0078d4', designOf('night')!.colour, '#abcdef'])
  })
  it('follows Windows', () => {
    const choice = { ...USUAL_LOOK, follow: true, light: 'own-lights', dark: 'own-darker', mine: [own({ id: 'own-lights', ground: '#ffe6d9' }), own({ id: 'own-darker', ground: '#2a1048' })] }
    expect([true, false].map((dark) => lookOf(choice, dark, { windows: null, work: null }).id)).toEqual(['own-darker', 'own-lights'])
  })
  it('names are free of each other', () => {
    expect(freeName('My Ink', [])).toBe('My Ink')
    expect(freeName('My Ink', [own({ name: 'my ink' }), own({ name: 'My Ink 2' })])).toBe('My Ink 3')
    expect(freeName('White', [])).toBe('White 2')
    expect([...freeName('x'.repeat(24), [own({ name: 'x'.repeat(24) })])]).toHaveLength(24)
  })
})

describe('out of a backup', () => {
  const here = readLook({ ...USUAL_LOOK, design: 'paper', mine: [own({ id: 'own-here01' })] }), theirs = readLook({ ...USUAL_LOOK, design: 'own-there1', mine: [own({ id: 'own-there1' }), own({ id: 'own-here01', name: 'Older' })] })
  it('come the designs that are not here, and what is on here stays', () => {
    const joined = joinLooks(here, theirs)
    expect(joined.design).toBe('paper')
    expect(joined.mine!.map(({ id, name }) => `${id} ${name}`)).toEqual(['own-here01 Mine', 'own-there1 Mine'])
  })
  it('and all of it where nothing was chosen here', () => {
    const base = { gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true }, options = { ids: new Map<string, string>(), here: new Map<string, string | null>(), isFresh: true, names: [] }
    expect(joinSettings(base, { ...base, look: theirs }, options).look).toEqual(theirs)
    expect(joinSettings({ ...base, look: here }, { ...base, look: theirs }, options).look).toEqual(joinLooks(here, theirs))
  })
})

it('no part is forgotten in the text of a design', () => {
  const parts: Record<OwnPart, true> = { ground: true, second: true, cards: true, words: true, place: true, fresh: true, numbers: true, corners: true, around: true }
  const all = own({ second: '#111111', cards: '#222222', words: '#eeeeee', place: 'work', fresh: '#00ff00', numbers: 'words', corners: 'sharp', around: 'ground' })
  for (const part of Object.keys(parts)) expect(lineOf(all)).toContain(` ${part}=`)
})
