/**
 * Turns raw Electron/Node/pdf.js failures into one short sentence a
 * non-technical reader can act on. Shared by the main process (so IPC never
 * ships "Error invoking remote method ..." to the window) and the renderer.
 */
export interface ErrorPresentation {
  /** One short, human sentence. */
  message: string
  /** The original text, only for logs/diagnostics. */
  detail?: string
}

const remoteWrapper = /^Error invoking remote method '[^']+':\s*/i
const errorPrefix = /^Error:\s*/i

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

const hasPath = (text: string): boolean => /[A-Za-z]:[\\/]|\\\\[^\\]/.test(text)

function short(text: string): boolean {
  return text.length > 0 && text.length <= 180 && !text.includes('\n') && !hasPath(text) && !text.includes('manga://')
}

export function presentError(error: unknown): ErrorPresentation {
  const raw = rawMessage(error).trim()
  const text = raw.replace(remoteWrapper, '').replace(errorPrefix, '').trim()
  const all = `${raw}\n${text}`

  let message: string
  if (/passwordexception|no password given|password[- ]protected/i.test(all)) {
    message = 'This PDF is password-protected and can’t be opened.'
  } else if (/invalidpdf|invalid pdf|pdf structure|pdf header|pdf file is empty|bad xref|xref (?:entry|stream|table|range|subsection)|root reference|catalog object|page(?:s)? (?:dictionary|tree)|kids (?:object|must)/i.test(all)) {
    message = 'This PDF is damaged and can’t be opened.'
  } else if (/enospc|no space left|disk is full|not enough space/i.test(all)) {
    message = 'The disk is full. Free some space and try again.'
  } else if (/eacces|eperm|permission denied|access is denied/i.test(all)) {
    message = 'Windows denied access to that file or folder. Check its permissions.'
  } else if (/ebusy|resource busy|being used by another process/i.test(all)) {
    message = 'That file is in use by another program. Close it and try again.'
  } else if (/eio|i\/o error|device not ready|drive is not ready/i.test(all)) {
    message = 'The drive stopped responding. Check that it is connected and try again.'
  } else if (/enoent|enotdir|no such file|not found|404(?! [KMG]B)|could not read manga:|file became unavailable/i.test(all)) {
    message = 'That file or folder can’t be found. Check that the drive is connected.'
  } else if (/econnrefused|econnreset|fetch failed|failed to fetch|networkerror|net::/i.test(all)) {
    message = 'The file could not be read. Check that the drive is connected and try again.'
  } else if (/worker was destroyed|transport destroyed|loading task destroyed|display task destroyed/i.test(all)) {
    message = 'Reading stopped because the file became unavailable. Check the drive and try again.'
  } else if (/rendering cancelled|rendering canceled|rendering cancelledexception/i.test(all)) {
    message = 'This page could not be shown. Try again.'
  } else if (short(text)) {
    message = text
  } else {
    message = 'Something went wrong. Try again.'
  }

  return { message, detail: raw && raw !== message ? raw : undefined }
}

/** The one-line message; use presentError() when the technical detail is needed. */
export const describeError = (error: unknown): string => presentError(error).message
