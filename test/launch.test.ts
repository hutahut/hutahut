/** The watch over the launch of the token: nothing is said before it, everything after it, on every instance. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TOKEN_2022 } from '../core/chain.ts'
import { Launch, xOf } from '../server/launch.ts'
import { Stage, key, nap, until } from './stage.ts'

const MINT = key().address, X = 'https://x.com/hutahut_test'
const everywhere = async (url: string) => (await Promise.all(['/', '/join.md', '/app', '/api/site', '/api/health', '/api/bond-terms', '/hutahut.mjs', '/api/openapi.json'].map((p) => fetch(url + p).then((r) => r.text())))).join('\n')

test('before the launch neither the address nor the X account leaves the server, after it both are public', async () => {
  const st = new Stage({ TOKEN_MINT: MINT, X_URL: X })
  await st.start({ open: false })
  await until('a few looks', () => st.s.launch.checks > 3)
  let all = await everywhere(st.url)
  assert.ok(!all.includes(MINT) && !all.includes('hutahut_test'), 'nothing is out')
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
test('placeholders never show, whatever happens on Solana', async () => {
  assert.equal(xOf('https://x.com/only-a-test'), null); assert.equal(xOf('https://x.com/hutahut'), 'https://x.com/hutahut'); assert.equal(xOf('javascript:alert(1)'), null); assert.equal(xOf(''), null)
  const l = new Launch({ mint: 'not-an-address', xUrl: X, rpc: ['http://127.0.0.1:1'], state: null as never, every: 10, say: () => {} })
  l.start(); assert.equal(l.valid, false); assert.equal(l.known(), true); assert.deepEqual([l.view().mint, l.view().x], [null, null])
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
