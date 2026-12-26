import type { FoundWork } from '../state/all-sites-merge'
import type { ListedWork } from '../state/nav'

/** What a search knows of a work, for the work's own page: that one stands before its site has answered. */
export const listedOf = ({ title, thumbnail, novel }: FoundWork): ListedWork => ({ title, thumbnail, ...(novel ? { kind: 'novel' } : {}) })
