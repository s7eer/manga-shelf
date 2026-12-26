import type { ReactNode } from 'react'
import { cssVars } from '../components/common'

/** A tall leaning slice, in which its picture stands straight. `grows`: how wide it is beside the others. */
export const Slice = ({ src, grows = 1, state = '', children }: { src: string; grows?: number; state?: string; children?: ReactNode }) => (
  <div className={`drawn ${state}`} style={cssVars({ '--grows': grows })}><span className="drawn-art"><img src={src} alt="" draggable={false} /></span>{children}</div>
)
