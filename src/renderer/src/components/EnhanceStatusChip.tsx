import type { EnhanceChip } from '../reader/useEnhance'

const CHIP_TEXT: Record<EnhanceChip, string> = {
  enhancing: 'Enhancing…',
  enhanced: 'Enhanced',
  native: 'Full detail',
  original: 'Not enhanced'
}

/** The reader's "enhance" status chip, shown under the page counter. */
export function EnhanceStatusChip({ chip }: { chip: EnhanceChip }) {
  return (
    <span className="enhance-chip" id="enhance-status" data-state={chip} role="status"
      title={chip === 'native' ? 'These pages are already shown at their full detail.' : undefined}>
      {CHIP_TEXT[chip]}
    </span>
  )
}