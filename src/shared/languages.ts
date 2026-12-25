let names: Intl.DisplayNames | undefined

/** The name of a language in English: "it" is Italian, and "pt-br" is Portuguese, too. A code nobody knows is shown as it is. */
export function languageName(code: string): string {
  try {
    names ??= new Intl.DisplayNames(['en'], { type: 'language' })
    return names.of(code.split('-')[0]) ?? code
  } catch {
    return code
  }
}
