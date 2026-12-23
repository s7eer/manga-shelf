import type { SourceInfo } from '../../../shared/sources'

export const LANGUAGE_NAME: Record<SourceInfo['language'], string> = { ar: 'Arabic', en: 'English', multi: 'Many languages' }

export const shortName = (name: string): string => name.split(' — ')[0].trim()
