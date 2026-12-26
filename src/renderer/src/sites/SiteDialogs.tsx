/** Adding a site or a list of them, one's own sites as a file, giving a site a new address, and the options of one that somebody added. */
import { useState, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'
import type { SiteInfo } from '../../../shared/sites'
import type { ListProblem } from '../../../shared/list-look'
import { AddSiteDialog, type ListToOpen } from '../components/AddSiteDialog'
import type { MenuPlace } from '../components/PopMenu'
import { SiteMenu } from '../components/SiteMenu'
import { openList, openMissing } from '../state/site-lists'
import { useGoAlong } from '../state/site-moves'
import { forgetSite } from './site-pages'

export interface SiteDialogs {
  add(): void
  /** One's own sites as a file. */
  save(): void
  /** A list in a file: the person chooses it first. */
  openFile(): void
  /** The sites that works of the library come from, and that are not here. All of them are meant, or only these. */
  openMissing(only?: readonly SourceId[]): void
  /** This one was added, or is somewhere else now. */
  added(site: SiteInfo): void
  /** `address`: where a site that has moved leads. It is checked at once. */
  move(site: SiteInfo, address: string | null): void
  /** A list that is kept says otherwise of a site. */
  openList(list: ListToOpen): void
  options(site: SiteInfo, at: MenuPlace): void
  dialogs: ReactNode
}

/** `onAdded`: new sites are there, or some that are somewhere else now, or read otherwise. */
export function useSiteDialogs(onAdded: (sites: SourceId[], moved: boolean) => void): SiteDialogs {
  const goAlong = useGoAlong()
  const [adding, setAdding] = useState<{ moving?: SiteInfo; address?: string | null; list?: ListToOpen; saving?: true; wrong?: { problem: ListProblem; line?: number } } | null>(null)
  const [asked, setAsked] = useState<{ site: SiteInfo; at: MenuPlace } | null>(null)
  const added = (site: SiteInfo) => {
    const moved = adding?.moving, id = moved?.id ?? site.id
    forgetSite(id)
    // Works that came from there already go along.
    if (moved || site.former) goAlong([{ id, baseUrl: site.baseUrl, ...(moved ? {} : { former: site.former }) }])
    onAdded([id], !!moved)
  }
  const openFile = async () => {
    const found = await openList().catch(() => ({ problem: 'file' as const }))
    if (found === 'open') setAdding({})
    else if (found && found !== 'site') setAdding({ wrong: found })
  }
  return {
    added, openMissing: (only) => void openMissing(only).then(() => setAdding({})).catch(() => undefined),
    add: () => setAdding({}), save: () => setAdding({ saving: true }), openFile: () => void openFile(), move: (moving, address) => setAdding({ moving, address }), openList: (list) => setAdding({ list }), options: (site, at) => setAsked({ site, at }),
    dialogs: (
      <>
        <SiteMenu asked={asked} onClose={() => setAsked(null)} onMove={(site) => setAdding({ moving: site })} onRemoved={(site) => forgetSite(site.id)} />
        <AddSiteDialog open={adding !== null} moving={adding?.moving} address={adding?.address} list={adding?.list} saving={adding?.saving} wrong={adding?.wrong} onClose={() => setAdding(null)} onAdded={added} onTaken={(sites) => onAdded([...sites], !!adding?.list)} onMove={(moving) => setAdding({ moving })} />
      </>
    )
  }
}
