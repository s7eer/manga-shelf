import { Icon, type IconName } from './icons'
import type { RailBadge } from './rail-badges'

interface RailItemProps {
  icon: IconName
  label: string
  onClick(): void
  /** The section on screen. */
  current?: boolean
  badge?: RailBadge | null
  badgeTestId?: string
  title?: string
  testId?: string
  /** For items that open a dialog: whether it is open. */
  expanded?: boolean
}

/** One entry of the side rail: an icon over a short label, with an optional status line. */
export function RailItem({ icon, label, onClick, current, badge, badgeTestId, title, testId, expanded }: RailItemProps) {
  return (
    <button
      type="button"
      className="rail-item"
      aria-current={current ? 'page' : undefined}
      aria-haspopup={expanded === undefined ? undefined : 'dialog'}
      aria-expanded={expanded}
      title={title || undefined}
      data-testid={testId}
      onClick={onClick}
    >
      <Icon name={icon} />
      <span className="rail-label">{label}</span>
      {badge && <span className={`rail-badge is-${badge.tone}`} data-testid={badgeTestId}>{badge.text}</span>}
    </button>
  )
}
