/** Are new works looked up online without being asked for? (Settings, Library: "Look up new series online".) On while nobody can say. */
export const looksUp = async (): Promise<boolean> =>
  (await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline !== false
