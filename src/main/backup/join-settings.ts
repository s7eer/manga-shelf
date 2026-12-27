/**
 * The settings of a backup together with those that are here. What somebody chose here stays; what still is as it was at
 * the first start comes from the backup. Folders come under the name they have on this PC. Never the account of AniList
 * (its sign-in is not in a backup), the place of the window, nor the number of a drive, which is looked at anew at every start.
 */
import { chosenIn } from '../../shared/chosen'
import { normalizeDownloadFolders, REMOVED_WORK, workKey } from '../../shared/download-folders'
import { DEFAULT_TRANSLATE_PREFS, defaultTranslatePrefs } from '../../shared/translate-prefs'
import { joinLooks } from '../../shared/look/choice'
import type { AppSettings } from '../../shared/types'

export interface JoinSettingsOptions {
  /** Under which id each work of the backup stands in the library now. */
  ids: ReadonlyMap<string, string>
  /** Where each folder of the backup's settings is on this PC. One that is not in it was not found. */
  here: ReadonlyMap<string, string | null>
  /** Folders of the settings here that are not on this PC, and that the backup finds in another place: they came with it before they were copied. */
  away?: ReadonlySet<string>
  /** An app without a single work: what cannot be found now is kept all the same, it may lie on a drive that comes back. */
  isFresh: boolean
  /** Names and ids of the works that came with the backup. */
  names: readonly (readonly [name: string, id: string])[]
}

/** The folders the settings in a backup speak of, whatever else stands there. */
export function foldersIn(settings: object | null): string[] {
  const raw = (settings ?? {}) as Record<keyof AppSettings, unknown>
  const listed = Array.isArray(raw.downloadFolders) ? raw.downloadFolders.map((folder: { path?: unknown } | null) => folder?.path) : []
  return [...new Set([raw.autoImportFolder, raw.webDownloadFolder, raw.upscaleOutputFolder, raw.weeklyBackupFolder, ...listed])].filter((path): path is string => typeof path === 'string' && !!path.trim())
}

export function joinSettings(chosen: AppSettings, theirs: AppSettings, { ids, here, away = new Set(), isFresh, names }: JoinSettingsOptions): AppSettings {
  const { autoImportFolder, autoImportKnown, ...rest } = chosen
  const own: AppSettings = {
    ...rest, ...(autoImportFolder && !away.has(autoImportFolder) ? { autoImportFolder, ...(autoImportKnown ? { autoImportKnown } : {}) } : {}),
    ...(chosen.downloadFolders ? { downloadFolders: chosen.downloadFolders.filter(({ path }) => !away.has(path)) } : {})
  }
  const { anilistUserName: _name, anilistUserId: _id, window: _window, webDownloadDrive: _drive, ...others } = theirs
  const place = (path: string | undefined): string | undefined => (path && here.get(path)) || undefined
  const next: AppSettings = { ...others, ...own }
  // Choices without a "not chosen yet": one that differs from the first start was made by somebody.
  next.gpuAcceleration = own.gpuAcceleration || theirs.gpuAcceleration
  next.autoLookupOnline = own.autoLookupOnline && theirs.autoLookupOnline
  next.autoUpdate = own.autoUpdate && theirs.autoUpdate
  if (own.look && theirs.look) next.look = joinLooks(own.look, theirs.look)
  // In a new app nobody has chosen the language of translations. A backup that names none is of somebody who reads in Arabic.
  if (isFresh) { if (theirs.translateInto) next.translateInto = theirs.translateInto; else delete next.translateInto }
  else if (own.translateInto) next.translateInto = own.translateInto
  else delete next.translateInto
  if (own.translate && theirs.translate) next.translate = { ...theirs.translate, ...chosenIn(own.translate, DEFAULT_TRANSLATE_PREFS) }
  if (own.translateEn && theirs.translateEn) next.translateEn = { ...theirs.translateEn, ...chosenIn(own.translateEn, defaultTranslatePrefs('en')) }

  // Without its folder each of these would only fail. The app asks for one when it is needed, or has one of its own.
  for (const name of ['webDownloadFolder', 'upscaleOutputFolder', 'weeklyBackupFolder'] as const) {
    const folder = own[name] ?? place(theirs[name])
    if (folder) next[name] = folder
    else delete next[name]
  }
  if (!own.autoImportFolder) {
    delete next.autoImportFolder
    delete next.autoImportKnown
    const folder = place(theirs.autoImportFolder) ?? (isFresh ? theirs.autoImportFolder : undefined)
    if (folder) Object.assign(next, { autoImportFolder: folder }, theirs.autoImportKnown ? { autoImportKnown: theirs.autoImportKnown } : {})
  }
  const downloads = normalizeDownloadFolders([
    ...(own.downloadFolders ?? []),
    ...(theirs.downloadFolders ?? []).flatMap(({ path, layout }) => { const folder = place(path) ?? (isFresh ? path : undefined); return folder ? [{ path: folder, layout }] : [] })
  ])
  if (downloads.length) next.downloadFolders = downloads
  else delete next.downloadFolders

  const mappings: Record<string, string> = {}
  for (const [name, id] of Object.entries(theirs.downloadMappings ?? {})) {
    const known = id.startsWith(REMOVED_WORK) ? (isFresh ? id : undefined) : ids.get(id)
    if (known) mappings[name] = known
  }
  Object.assign(mappings, own.downloadMappings)
  // It was removed here once, and somebody wants it back: its next downloads belong to it again.
  for (const [name, id] of names) if (mappings[workKey(name)]?.startsWith(REMOVED_WORK)) mappings[workKey(name)] = id
  if (Object.keys(mappings).length) next.downloadMappings = mappings
  else delete next.downloadMappings
  return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as unknown as AppSettings
}
