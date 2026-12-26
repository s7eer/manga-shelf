/**
 * Files that are named after the address of a chapter. When its site gets another address (docs/site-list.md), the file keeps
 * the name it has and is still the one of that chapter.
 */
import { existsSync } from 'node:fs'

/** `files`: by the name of today, then by the ones from before. The first that is there, or else where a new one goes. */
export const fileOrEarlier = (files: string[]): string => files.find((file) => existsSync(file)) ?? files[0]
