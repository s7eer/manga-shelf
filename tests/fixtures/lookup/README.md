Offline answers for the online lookup (src/main/lookup-fixtures.ts), used by tests/lookup.test.ts
and by tests/e2e/smart-add.mjs through MANGA_SHELF_LOOKUP_FIXTURES.

- `wikipedia-search.json`: a real MediaWiki search response (2026-11-22) for "List of Tokyo Ghoul re chapters".
- `wikipedia-pages.json`: page title → wikitext file served by action=parse.
- `comicvine-*.json`: responses in ComicVine's documented format (status_code, results, image URLs)
  for a search and one volume's issues. Image URLs point at `images/`, small generated PNGs.
  The issue list is out of order and includes a fractional issue (1.5) and a duplicate issue 1, as real lists do.
  `comicvine-issues-89123.json` is the same volume as `103466` under the original (Shueisha) edition's
  id, so the automatic lookup can download covers for the edition it prefers; `tests/e2e/automation.mjs`
  uses it.
