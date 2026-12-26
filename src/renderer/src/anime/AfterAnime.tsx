/** "After the anime, chapter 182", for whoever has seen it and has not read so far. A quiet plate: the white one is the next step of a reader. */
import { useLayoutEffect, useRef, useState } from 'react'
import { FlagSign } from './AnimeFlag'

/** The plates beside it no longer stand in one row. */
const isBroken = (row: HTMLElement): boolean => { const [first, ...others] = [...row.children] as HTMLElement[]; return others.some((one) => one.offsetTop >= first.offsetTop + first.offsetHeight) }

/** All of it in one row with the others; less of it there; or all of it, and only the white plate beside it. */
const WHOLE = 0, SHORT = 1, FIRST_ROW = 2

/** `where`: "chapter 182". `wide`: how wide the page is. It says as much as fits beside the others. Where nothing does, they stand under it. */
export function AfterAnime({ where, wide, onGo }: { where: string; wide: number; onGo(): void }) {
  const plate = useRef<HTMLButtonElement>(null), [fits, setFits] = useState({ wide, as: WHOLE }), as = fits.wide === wide ? fits.as : WHOLE
  // Every time it is drawn: the others can say more than before, too.
  useLayoutEffect(() => { if (as < FIRST_ROW && isBroken(plate.current!.parentElement!)) setFits({ wide, as: as + 1 }) })
  return (
    <>
      <button ref={plate} type="button" className="reader-control after-anime" data-testid="after-anime" data-focus-key="after-anime" aria-label={`After the anime, ${where}`} title={as === SHORT ? `After the anime, ${where}` : undefined} onClick={onGo}>
        <FlagSign /><span>After the anime{as !== SHORT && `, ${where}`}</span>
      </button>
      {as === FIRST_ROW && <i className="row-end" aria-hidden="true" />}
    </>
  )
}
