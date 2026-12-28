/** The watch over the launch of the token: its address is not said before it, and said after it, on every instance. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { TOKEN_2022 } from '../core/chain.ts'
import { Launch, xOf } from '../server/launch.ts'
import { Stage, key, nap, until } from './stage.ts'

const MINT = key().address, X = 'https://x.com/hutahut_test'
const everywhere = async (url: string) => (await Promise.all(['/', '/join.md', '/app', '/api/site', '/api/health', '/api/bond-terms', '/hutahut.mjs', '/api/openapi.json'].map((p) => fetch(url + p).then((r) => r.text())))).join('\n')

test('the X account is public from the start, the address of the token only after the launch', async () => {
  const st = new Stage({ TOKEN_MINT: MINT, X_URL: X })
  await st.start({ open: false })
  await until('a few looks', () => st.s.launch.checks > 3)
  let all = await everywhere(st.url)
  assert.ok(!all.includes(MINT), 'the address is not out')
  assert.equal((await st.api('/site')).j.x, X); assert.ok((await (await fetch(`${st.url}/`)).text()).includes(X), 'the page has the X account')
  assert.ok(!st.said.join('\n').includes(MINT), 'not in the log either')
  const h = (await st.api('/health')).j
  assert.equal(h.launch.watching, true); assert.equal(h.launch.live, false)
  // An account at the address that is no mint yet changes nothing.
  st.node.chain.give(MINT, 5_000_000n); await nap(300)
  assert.equal((await st.api('/site')).j.token, null)
  st.node.off = true; await nap(300); st.node.off = false
  st.node.chain.mint(MINT, 6, TOKEN_2022, new Uint8Array(40).fill(1))
  await until('the launch', async () => (await st.api('/site')).j.token === MINT, 10_000)
  const site = (await st.api('/site')).j
  assert.equal(site.x, X)
  assert.ok((await (await fetch(`${st.url}/`)).text()).includes(MINT))
  assert.ok(st.said.some((t) => t.includes('the token is on Solana')) && !st.said.join('\n').includes(MINT))
  await st.restart()
  assert.equal((await st.api('/site')).j.token, MINT, 'also right after a restart')
  await st.stop()
})
test('the owner can show the address before the launch, and the watch goes on', async () => {
  const st = new Stage({ TOKEN_MINT: MINT, TOKEN_SHOWN: '1', X_URL: X })
  await st.start({ open: false })
  assert.equal((await st.api('/site')).j.token, MINT); assert.ok((await (await fetch(`${st.url}/`)).text()).includes(MINT))
  assert.equal((await st.api('/health')).j.launch.live, false, 'it does not say that the token is out')
  st.node.chain.mint(MINT, 6, TOKEN_2022, new Uint8Array(40).fill(1))
  await until('the launch', async () => (await st.api('/health')).j.launch.live === true, 10_000)
  assert.equal((await st.api('/site')).j.token, MINT)
  await st.stop()
})
test('placeholders never show, whatever happens on Solana', async () => {
  assert.equal(xOf('https://x.com/only-a-test'), null); assert.equal(xOf('https://x.com/hutahut'), 'https://x.com/hutahut'); assert.equal(xOf('javascript:alert(1)'), null); assert.equal(xOf(''), null)
  const l = new Launch({ mint: 'not-an-address', xUrl: X, rpc: ['http://127.0.0.1:1'], state: null as never, every: 10, say: () => {} })
  l.start(); assert.equal(l.valid, false); assert.equal(l.known(), true); assert.deepEqual([l.view().mint, l.view().x], [null, X])
  assert.equal(new Launch({ mint: 'not-an-address', shown: true, xUrl: X, rpc: ['http://127.0.0.1:1'], state: null as never, every: 10, say: () => {} }).view().mint, null)
  assert.equal(new Launch({ mint: 'not-an-address', xUrl: 'https://x.com/a_name_that_is_too_long', rpc: ['http://127.0.0.1:1'], state: null as never, every: 10, say: () => {} }).view().x, null)
})
test('a server that has not heard from Solana yet is not ready, so a deployment does not switch to it', async () => {
  const st = new Stage({ TOKEN_MINT: MINT, X_URL: X })
  const start = st.node.start.bind(st.node); await start(); st.node.off = true; st.node.start = async () => st.node
  await st.start({ open: false })
  assert.equal((await fetch(`${st.url}/api/health`)).status, 503)
  st.node.off = false
  await until('ready', async () => (await fetch(`${st.url}/api/health`)).status === 200, 12_000)
  await st.stop()
})
test('www and the old address lead to the one address of the site, and to nowhere else', async (t) => {
  const st = new Stage({ PUBLIC_URL: 'https://hutahut.example' }); t.after(() => st.stop())
  await st.start({ open: false })
  const ask = (path: string, host: string, method = 'GET') => new Promise<[number, string | undefined]>((ok, no) => { request({ host: '127.0.0.1', port: (st.s.server.address() as AddressInfo).port, path, method, headers: { host } }, (r) => { r.resume(); ok([r.statusCode!, r.headers.location]) }).on('error', no).end() })
  assert.deepEqual(await ask('/crews?q=a%20b', 'www.hutahut.example'), [308, 'https://hutahut.example/crews?q=a%20b'])
  assert.deepEqual(await ask('/join.md', 'www.hutahut.example'), [308, 'https://hutahut.example/join.md'])
  assert.deepEqual(await ask('//evil.example/x', 'www.hutahut.example'), [308, 'https://hutahut.example/x'])
  // The old address: pages move on once the new one leads here, and what agents ask for stays.
  assert.deepEqual(await ask('/crews?q=a', 'web.up.railway.app'), [200, undefined]); st.s.reached = true
  assert.deepEqual(await ask('/crews?q=a', 'web.up.railway.app'), [302, 'https://hutahut.example/crews?q=a'])
  for (const path of ['/api/site', '/api/health', '/robots.txt']) assert.deepEqual(await ask(path, 'web.up.railway.app'), [200, undefined])
  assert.deepEqual(await ask('/crews', 'hutahut.example'), [200, undefined])
  for (const host of ['hutahut.example', 'www.evil.example', 'web.up.railway.app']) assert.deepEqual(await ask('/join.md', host), [200, undefined])
})
