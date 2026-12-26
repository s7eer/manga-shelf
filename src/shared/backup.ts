/** The backup: one file that holds everything a person would miss on a new PC. Shapes shared with the window; docs/backup.md tells the rest. */

/** Its ending is its own: called .zip, the covers in it would be read as a comic in a folder that is watched. */
export const BACKUP_ENDING = '.mangashelf'
export const isBackupName = (path: string): boolean => path.toLowerCase().endsWith(BACKUP_ENDING)

const two = (value: number): string => String(value).padStart(2, '0')
/** "Manga Shelf 2026-12-24.mangashelf", by the day here. */
export const backupName = (at: Date): string => `Manga Shelf ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}${BACKUP_ENDING}`

/** What the window keeps by itself, by the name it has there (state/window-choices.ts). */
export type WindowChoices = Record<string, string>

/** What is in a backup, counted. */
export interface BackupHolds {
  works: number
  chapters: number
  followed: number
  bookmarks: number
  covers: number
  sites: number
  reminders: number
}

/** A backup that was opened, before anything of it is brought back. */
export interface BackupSummary {
  /** When it was made (ms). Null when nothing says so. */
  savedAt: number | null
  /** The version that made it. Null for the data folder of one that made no backups. */
  version: string | null
  holds: BackupHolds
  /** Made by a newer version than this one: it may hold things that are not known here. */
  newer: boolean
  /** Covers the library in it speaks of and that are not whole in the file. */
  missingCovers: number
  /** The end of the file is gone. */
  cut: boolean
  /** Nobody has a work in this app yet. */
  isFresh: boolean
}

/** Works that lie side by side on the PC a backup is from, and where they are on this one. */
export interface BackupFolder {
  /** What the folder was called there. */
  path: string
  works: string[]
  /** Where it is here; null when it was not found. */
  here: string | null
}

/** What came of looking for its works on this PC. */
export interface BackupPlaces {
  /** Only folders that lie elsewhere now, or were not found. */
  folders: BackupFolder[]
  /** Works of it that are in the library here already. */
  known: number
}

export interface SavedBackup {
  path: string
  bytes: number
  /** Covers that could not be read and are not in it. */
  left: number
}

export interface WeeklyBackup {
  /** Null = none is made by itself. */
  folder: string | null
  /** The last one that is whole. */
  last: { at: number; bytes: number } | null
  /** Why the one that is due could not be made. */
  problem: string | null
}

/** How far a backup has come, in bytes. */
export interface BackupProgress { done: number; total: number }

export interface BackupApi {
  /** Writes everything into one file where the person wants it; null when they changed their mind. */
  saveBackup(choices: WindowChoices): Promise<SavedBackup | null>
  /** Lets the person choose a backup; null when they changed their mind. */
  pickBackup(): Promise<string | null>
  /** Looks what is in a backup. Nothing is changed. */
  openBackup(path: string): Promise<BackupSummary>
  /** Looks for the folders of its works on this PC, and in `search` when somebody has shown one. */
  findBackupFolders(search?: string): Promise<BackupPlaces>
  /** Brings back the backup that is open. The window has to load everything again afterwards; the answer is what belongs into its own storage. */
  bringBackup(): Promise<WindowChoices>
  /** The one that is open is not wanted. */
  closeBackup(): void
  getWeeklyBackup(): Promise<WeeklyBackup>
  /** From now on once a week in this folder; the first one is written before this answers. */
  startWeeklyBackup(folder: string, choices: WindowChoices): Promise<WeeklyBackup>
  stopWeeklyBackup(): Promise<WeeklyBackup>
  /** Writes the weekly backup when it is due. Answers with a sentence when somebody should hear that none could be made for long. */
  weeklyBackupDue(choices: WindowChoices): Promise<string | null>
  onBackupProgress(listener: (progress: BackupProgress) => void): () => void
}
