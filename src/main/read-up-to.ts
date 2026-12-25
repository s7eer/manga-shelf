/**
 * The text of an answer, counted while it arrives. At the limit the connection is
 * closed: what comes after is neither kept nor waited for, however small the
 * answer was on the wire (a few MB can unpack to gigabytes). The same as soon as
 * `enough` is found in it: whoever needs one line does not load the whole page.
 */
export async function textUpTo(response: Response, limit: number, enough?: Pick<RegExp, 'test'>): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return (await response.text()).slice(0, limit)
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  try {
    while (size < limit) {
      const { done, value } = await reader.read()
      if (done) return (text + decoder.decode()).slice(0, limit)
      size += value.length
      text += decoder.decode(value, { stream: true })
      if (enough?.test(text)) break
    }
    return text.slice(0, limit)
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}
