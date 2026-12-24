/** A site that asks "prove you are human" is named honestly and left alone, never worked around. */
import { LookupError } from '../lookup'
import { textUpTo } from '../read-up-to'
import type { SourceFetcher } from './base'
import { isHumanCheck } from './structure'

/** A page that asks is small. */
const MOST = 1024 * 1024

/** Cloudflare names its own challenge page in a header; other checks are known by their page. */
export const refusingHumanChecks = (fetch: SourceFetcher): SourceFetcher => async (url, init) => {
  const response = await fetch(url, init)
  if (response.headers.get('cf-mitigated') === 'challenge') throw new LookupError('human-check')
  if ((response.status === 403 || response.status === 503) && /html/i.test(response.headers.get('content-type') ?? '')) {
    if (isHumanCheck(await textUpTo(response.clone(), MOST))) throw new LookupError('human-check')
  }
  return response
}
