/** What went wrong when a site was checked, in words a person can act on. Used on the first-site page and in the Add window. */
import type { SiteProblem } from '../../../shared/sites'

export const SITE_PROBLEM_WORDS: Record<SiteProblem, string> = {
  'bad-address': 'That doesn’t look like a site address. Paste it from your browser, like https://example.com.',
  'already-added': 'You already have this site.',
  unreachable: 'The site didn’t answer. Check the address, or try again later.',
  certificate: 'This site cannot prove that it is the real one (its certificate is not valid), so the app does not open it.',
  'human-check': 'This site only lets people in after a “prove you are human” check, so Manga Shelf can’t read it.',
  refused: 'This site does not allow apps like Manga Shelf.',
  'explicit-site': 'This site is mostly adult series, so it can’t be added.',
  'no-works': 'Manga Shelf couldn’t find any series on this site.',
  'no-chapters': 'Manga Shelf found the series but not their chapters.',
  'no-pages': 'Manga Shelf couldn’t get the pages or the text of a chapter. They may be locked.'
}
