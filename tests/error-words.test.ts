import { describe, expect, it } from 'vitest'
import { describeError } from '../src/shared/errors'

describe('what is said about a PDF that cannot be opened', () => {
  it.each(['Invalid PDF structure.', 'Bad (uncompressed) XRef entry: 8R', 'Invalid XRef stream', 'Invalid Root reference.', 'Catalog object is not a dictionary.', 'Page dictionary kids object is not an array.', 'Pages tree contains circular reference.', 'The PDF file is empty, i.e. its size is zero bytes.'])('%s', (words) => {
    expect(describeError(new Error(words))).toBe('This PDF is damaged and can’t be opened.')
  })
  it('a password is something else', () => {
    expect(describeError(Object.assign(new Error('No password given'), { name: 'PasswordException' }))).toMatch(/password-protected/)
  })
})
