/** Adding a site, giving one a new address, and the options of one that somebody added. */
import { useState, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'
import type { SiteInfo } from '../../../shared/sites'
import { AddSiteDialog } from '../components/AddSiteDialog'
import type { MenuPlace } from '../components/PopMenu'
import { SiteMenu } from '../components/SiteMenu'
import { useLibrary } from '../state/library'
import { forgetSite } from './site-pages'

export interface SiteDialogs {
  add(): void
  /** `address`: where a site that has moved leads. It is checked at once. */
  move(site: SiteInfo, address: string | null): void
  options(site: SiteInfo, at: MenuPlace): void
  dialogs: ReactNode
}

/** `onAdded`: a new site is there, or one that was moved. */
export function useSiteDialogs(onAdded: (site: SourceId, moved: boolean) => void): SiteDialogs {
  const { moveFollowedSite } = useLibrary()
  const [adding, setAdding] = useState<{ moving: SiteInfo | null; address: string | null } | null>(null)
  const [asked, setAsked] = useState<{ site: SiteInfo; at: MenuPlace } | null>(null)
  const added = (site: SiteInfo) => {
    const moved = adding?.moving
    forgetSite((moved?.id ?? site.id) as SourceId)
    if (moved) moveFollowedSite(moved.id as SourceId, site.baseUrl)
    onAdded(site.id as SourceId, !!moved)
  }
  return {
    add: () => setAdding({ moving: null, address: null }), move: (moving, address) => setAdding({ moving, address }), options: (site, at) => setAsked({ site, at }),
    dialogs: (
      <>
        <SiteMenu asked={asked} onClose={() => setAsked(null)} onMove={(site) => setAdding({ moving: site, address: null })} onRemoved={(site) => forgetSite(site.id as SourceId)} />
        <AddSiteDialog open={adding !== null} moving={adding?.moving ?? null} address={adding?.address ?? null} onClose={() => setAdding(null)} onAdded={added} />
      </>
    )
  }
}
