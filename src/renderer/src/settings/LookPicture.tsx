/** The app in small, in the colours of one design: every colour in it is one of styles/system.css, set anew on this picture alone. */
import { memo, useMemo } from 'react'
import { paletteOf } from '../../../shared/look/palette'
import type { Worn } from '../../../shared/look/worked-out'
import { cssVars } from '../components/common'
import { widthOf } from '../home/day-page'
import '../home/letters'

/** What somebody reads looks the same in every design. */
const SKY = '#f3c98b', SUN = '#fff3d6', FAR = '#c9785a', NEAR = '#5b3a52', LOW = '#2c2238'
const COVERS = [['#7fb4c9', '#234a63'], ['#d9a0b4', '#6b2f4c'], ['#a9bf8a', '#3f5a3a']]
/** The mark of the app stands in it as in components/AppMark.tsx. What leans, at this place: the slope of the app, .169. */
const plate = (x: number, y: number, wide: number, high: number): string => `M${x + high * 0.169} ${y}h${wide}L${x + wide} ${y + high}h${-wide}Z`

/** A long name says its beginning. */
const FITS = 14
export const LookPicture = memo(function LookPicture({ worn }: { worn: Worn }) {
  const values = useMemo(() => cssVars(paletteOf(worn)), [worn])
  const letters = [...worn.name], name = letters.length > FITS ? `${letters.slice(0, FITS - 1).join('').trim()}…` : worn.name
  return (
    <span className="look-shot" data-corners={worn.corners} style={values} aria-hidden="true">
      <svg viewBox="0 0 354 200">
        <svg x="182" y="0" width="172" height="104" viewBox="0 0 172 104" preserveAspectRatio="none">
          <path d="M17.6 0H172V104H0Z" fill={SKY} /><circle cx="70" cy="38" r="19" fill={SUN} />
          <path d="M9 52L42 34L66 58L104 26L140 54L172 36V104H0Z" fill={FAR} /><path d="M5 76L38 60L74 82L118 56L172 84V104H0Z" fill={NEAR} /><path d="M2 94Q60 80 110 92T172 90V104H0Z" fill={LOW} />
        </svg>
        <g className="look-book" transform="translate(272 24) rotate(-7)">
          <path className="look-board" d="M-46 -4H48V72H-46Z" /><path className="look-paper" d="M-42 0H0V68H-42ZM2 0H44V68H2Z" />
          <path className="look-ink" d="M-38 5h34v18h-34zM-38 27h15v16h-15zM-20 27h16v16h-16zM-38 47h34v16h-34zM6 5h15v26H6zM24 5h16v26H24zM6 35h34v28H6z" />
        </g>
        <g transform="translate(33 9) scale(.28)"><g transform="translate(15.9 0) skewX(-9.6)">
          <path className="look-text" d="M3.5 13h16.3v74H3.5zM22.4 13h16.3v74H22.4zM41.3 13h16.3v74H41.3z" /><path className="look-dim" d="M72.5 13h8.2v74h-8.2z" /><path className="look-accent" d="M60.7 0h9v100h-9z" />
        </g></g>
        <path className="look-text look-plate" d={plate(27, 46, 32, 22)} /><path className="look-on" d="M38 55h12v4H38z" />
        <path className="look-soft" d="M35 84h12v3H35zM31 108h12v3H31zM27 132h12v3H27z" />
        <text className="look-name" x="74" y="58" fontSize={Math.min(36, 106 / widthOf(name))}>{name}</text>
        {Array.from({ length: 13 }, (_, at) => <path key={at} className={at < 6 ? 'look-text' : at === 6 ? 'look-accent' : 'look-dim'} d={at === 6 ? plate(76 + at * 8, 68, 5, 11) : plate(76 + at * 8, 73, 5, 6)} />)}
        <path className="look-text look-plate" d={plate(74, 87, 54, 17)} /><path className="look-on" d="M85 94h32v3H85z" />
        <path className="look-soft" d="M139 91h30v3H139z" /><path className="look-muted" d="M138 98h22v2.5H138z" />
        <text className="look-number" x="68" y="168" fontSize="50">12</text>
        <path className="look-soft" d="M70 177h40v3H70z" /><path className="look-muted" d="M70 184h26v2.5H70z" />
        {COVERS.map(([light, dark], at) => (
          <g key={dark} transform={`translate(${146 + at * 57} 118)`}>
            <path className="look-cover" d={plate(0, 0, 50, 52)} fill={light} stroke={light} /><path d={`M4 26L22 14L38 30L54 20L50 52H0Z`} fill={dark} />
            <path className="look-soft" d="M0 59h34v3H0z" /><path className="look-muted" d="M0 66h22v2.5H0z" />
          </g>
        ))}
        <path className="look-raised" d={plate(317, 118, 50, 52)} />
      </svg>
    </span>
  )
})
