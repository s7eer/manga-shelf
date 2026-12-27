import { describe, expect, it } from 'vitest'
import { AddressGuard, isHomeName, isPrivateAddress } from '../src/main/address-guard'
import { textUpTo } from '../src/main/read-up-to'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { SourceService } from '../src/main/sources/service'
import type { SiteDefinition } from '../src/shared/sites'

const names: Record<string, string[]> = {
  'some-site.com': ['93.184.216.34', '2606:2800:220:1::1'], 'cdn.some-site.com': ['93.184.216.35'],
  '127.0.0.1.nip.io': ['127.0.0.1'], 'half.com': ['93.184.216.34', '192.168.1.1'], 'router.lan': ['192.168.1.1'], localhost: ['127.0.0.1', '::1'],
  'vpn-says.com': ['198.18.0.7'], 'vpn-says-both.com': ['198.18.0.7', 'fc00::7'], 'vpn-says-new.com': ['fc00::3f:9'], 'nas.local': ['192.168.1.9'],
  'program-on-this-pc.com': ['fdfe:dcba:9876::1']
}
const asked: string[] = []
const resolve = async (host: string): Promise<string[]> => { asked.push(host); if (!names[host]) throw new Error('ERR_NAME_NOT_RESOLVED'); return names[host] }
const guard = (allowed: string[] = []) => new AddressGuard({ resolve, allowed: () => allowed })

describe('addresses at home', () => {
  it('are known in every way of writing them', () => {
    for (const home of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.9', '169.254.169.254', '100.100.100.100', '0.0.0.0', '224.0.0.1', '255.255.255.255',
      '::', '::1', 'fd00::1', 'fc00:4000::1', 'fe80::1', 'fe80::1%12', 'ff02::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::127.0.0.1', '64:ff9b::192.168.1.1',
      '64:ff9b:1::c0a8:101', '::ffff:0:192.168.1.1', '2002:c0a8:101::1', 'nonsense']) expect(isPrivateAddress(home), home).toBe(true)
  })
  it('are never taken for a site on the internet, and the other way round', () => {
    // 198.18.x.x and fc00::x are what some VPN programs answer for every name: sites must go on working there.
    for (const open of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '198.18.0.7', 'fc00::7', '2606:4700::1', '64:ff9b::8.8.8.8', '::ffff:8.8.8.8', '2002:808:808::1']) expect(isPrivateAddress(open), open).toBe(false)
  })
  it('can be seen in a name', () => {
    expect(['192.168.1.5', '[::1]', 'nas', 'nas.local', 'router.lan', 'localhost.', 'nas.local.', 'printer.internal.'].every(isHomeName)).toBe(true)
    expect(['inkwell.example', '8.8.8.8', '127.0.0.1.nip.io'].some(isHomeName)).toBe(false)
  })
})

describe('where a request may go', () => {
  it('goes by the address behind the name', async () => {
    for (const fine of ['https://some-site.com/a.jpg', 'https://cdn.some-site.com:8443/a.jpg', 'wss://some-site.com/live', 'https://vpn-says.com/', 'https://no-such-name.com/']) expect(await guard().allows(fine), fine).toBe(true)
    for (const not of ['http://127.0.0.1.nip.io/reboot', 'https://half.com/x', 'http://localhost/x', 'http://router.lan/', 'http://192.168.1.1/', 'http://127.0.0.1:8080/x', 'http://2130706433/', 'http://[::ffff:127.0.0.1]/', 'ws://localhost:9000/', 'file:///C:/x', 'manga://app/index.html', 'nonsense']) expect(await guard().allows(not), not).toBe(false)
  })
  it('goes on behind a VPN that makes up an address for every name, but not to the VPN itself', async () => {
    for (const fine of ['https://vpn-says.com/', 'https://vpn-says-both.com/a.jpg', 'https://vpn-says-new.com/']) expect(await guard().allows(fine), fine).toBe(true)
    // Written down in a page, these are the program on this computer: a site is always called by its name.
    for (const not of ['http://198.18.0.1:9090/restart', 'http://[fc00::1]:9090/', 'http://[::ffff:198.18.0.1]/', 'https://program-on-this-pc.com/']) expect(await guard().allows(not), not).toBe(false)
  })
  it('refuses a name at home even when the resolver cannot tell', async () => {
    const lost = new AddressGuard({ resolve: async () => { throw new Error('ENOTFOUND') } })
    for (const not of ['http://nas/x.jpg', 'http://printer.local/x.jpg', 'http://router.internal/x.jpg', 'https://localhost./x.jpg', 'http://127.0.0.1./x.jpg']) expect(await lost.allows(not), not).toBe(false)
    expect(await lost.allows('https://no-such-name.example/')).toBe(true)
  })
  it('asks a name again and refuses it when it now answers at home', async () => {
    let turn = 0
    const moved = new AddressGuard({ resolve: async () => (++turn === 1 ? ['93.184.216.34'] : ['127.0.0.1']) })
    expect(await moved.allows('https://rebind.example/a.jpg')).toBe(true)
    expect(await moved.allows('https://rebind.example/b.jpg')).toBe(false)
    expect(await moved.allows('https://rebind.example/c.jpg')).toBe(false)
  })
  it('lets a site that lies at home on purpose through, and only that one', async () => {
    const home = guard(['http://192.168.1.5:4567'])
    expect(await home.allows('http://192.168.1.5:4567/cover.jpg')).toBe(true)
    expect(await home.allows('http://192.168.1.5/cover.jpg')).toBe(false)
    expect(await home.allows('http://192.168.1.1/')).toBe(false)
  })
  it('asks for a name once, not for every picture', async () => {
    const own = guard()
    asked.length = 0
    await Promise.all(Array.from({ length: 40 }, (_, page) => own.allows(`https://cdn.some-site.com/${page}.jpg`)))
    expect(asked).toEqual(['cdn.some-site.com'])
  })
})

describe('a page of a site', () => {
  const site: SiteDefinition = { id: 'custom:some-site.com', name: 'Some site', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'manga/*', list: '/?page={n}', search: null } }
  const catalog = (cover: string) => `<html><body>${Array.from({ length: 8 }, (_, index) => `<div><a href="/manga/work-${index}/"><img src="${cover}" alt="Work ${index}"></a></div>`).join('')}</body></html>`

  it.each(['http://192.168.1.1/reboot.jpg', 'http://127.0.0.1:8080/x.jpg', 'http://localhost/x.jpg', 'http://10.0.0.2/x.png', 'http://[::1]/x.png', 'http://nas.local/x.png', 'http://127.0.0.1.nip.io/x.png'])('cannot make the app ask %s for a picture', async (address) => {
    const reached: string[] = []
    const own = guard()
    const fetch = async (url: string) => {
      if (!(await own.allows(url))) throw new TypeError('net::ERR_BLOCKED_BY_CLIENT')
      reached.push(url)
      return new Response(catalog(address), { status: 200, headers: { 'content-type': 'text/html' } })
    }
    const service = new SourceService({ connectors: [new AddedSiteConnector(site, { fetch, minIntervalMs: 0, backoffMs: 0, maxRetries: 0 })] })
    const listing = await service.browse(site.id, 1)
    const covers = listing.ok ? listing.value.items.flatMap((item) => (item.thumbnail ? [item.thumbnail] : [])) : []
    expect(covers.length).toBeGreaterThan(0)
    for (const cover of new Set(covers)) await service.webImageResponse(cover).catch(() => null)
    expect(reached.filter((url) => !url.includes('some-site.com'))).toEqual([])
  })

  it('that never ends is stopped at the limit, and the connection is closed', async () => {
    const MB = 1024 * 1024
    let sent = 0
    let closed = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { sent += MB; controller.enqueue(new Uint8Array(MB).fill(97)) },
      cancel() { closed = true }
    })
    const text = await textUpTo(new Response(body), 12 * MB)
    expect(text).toHaveLength(12 * MB)
    expect(sent / MB).toBeLessThan(16)
    await new Promise((done) => setTimeout(done, 0))
    expect(closed).toBe(true)
  })
  it('is read whole when it is short, letters cut between two parts included', async () => {
    const bytes = new TextEncoder().encode('الفصل 12 — نهاية')
    const parts = new ReadableStream<Uint8Array>({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close() } })
    expect(await textUpTo(new Response(parts), 1000)).toBe('الفصل 12 — نهاية')
    expect(await textUpTo(new Response(null), 1000)).toBe('')
  })
})
