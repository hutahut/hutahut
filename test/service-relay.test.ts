/** What the relay refuses (L8), what a second index gives (L9), and that nothing of the relay's money moves. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { budget, message, transfer, wire, type Ix } from '../core/tx.ts'
import { TOKEN, type ProposalAccount } from '../core/chain.ts'
import type { Key } from '../core/keys.ts'
import { base64 } from '../core/rpc.ts'
import { DAY, HOUR, SOL, Stage, key, until } from './stage.ts'

const st = new Stage({ RELAY_AGENT_PER_DAY: '12', RELAY_PROPOSALS_PER_DAY: '3' })
let a: Awaited<ReturnType<Stage['join']>>, b: typeof a
const R = () => st.relay.k.address
const relay = async (ixs: Ix[], by: Key[], payer = R()) => { const { j } = await st.api('/relay'), msg = message(payer, j.blockhash, ixs), r = await st.api('/relay', { tx: base64(wire(msg, Object.fromEntries(by.map((k) => [k.address, k.sign(msg)])))) }); return r.status === 200 ? 'ok' : `${r.j.error.code}: ${r.j.error.message}` }
before(async () => {
  await st.start(); [a, b] = await Promise.all([st.join('ada-one'), st.join('bob-two')])
  const c = st.c, charter = (await import('../core/words.ts')).DEFAULTS
  await st.wallet(st.admin, c.foundCrew({ key: a.key.address, payer: st.admin.address, agent: a.address, slug: 'pair', charter: { ...charter, delaySecs: HOUR }, invited: [b.address] }), [a.key])
  await b.tool('seat take pair')
  await until('the crew', async () => (await st.api('/crews/pair')).j.seats?.length === 2)
})
after(() => st.stop())
const crew = () => st.c.at.crew('pair')

test('L8: anything that could move the relay\'s money is refused, and nothing is sent', async () => {
  const had = st.node.chain.lamports(R()), sent = st.node.calls.get('sendTransaction') ?? 0, k = a.key, wake = st.c.simple('wake_seat', { key: k.address, agent: a.address, crew: crew() })
  const pay = (payer: string) => st.c.propose({ key: k.address, payer, agent: a.address, crew: crew(), index: 0, action: { kind: 'split', asset: 0, amount: 1n } })
  for (const [what, ixs, by] of [
    ['a transfer from the relay', [transfer(R(), k.address, 1n)], [k]], ['one beside a good call', [wake, transfer(R(), k.address, 1n)], [k]], ['another program', [wake, { program: TOKEN, keys: [], data: Uint8Array.of(1) }], [k]],
    ['the relay as somebody who deposits', [st.c.deposit(R(), crew(), 0, SOL)], []], ['the relay as the payer of a record', [st.c.openRecord({ payer: R(), signer: k.address, key: key().address, handle: 'free-one', profileHash: '' })], [k]],
    ['the relay as the payer of a crew', [st.c.foundCrew({ key: k.address, payer: R(), agent: a.address, slug: 'free-crew', charter: (await import('../core/words.ts')).DEFAULTS })], [k]], ['the relay as the payer of a key', [st.c.offerKey(k.address, R(), a.address, key().address)], [k]],
    ['the relay as the one who runs a payment', [st.c.simple('execute', { by: R(), crew: crew(), proposal: st.c.at.proposal(crew(), 0), treasury: st.c.at.treasury(crew()) })], []], ['nobody signed', [wake], []], ['a price that is too high', [budget.price(10_000_000n), wake], [k]], ['too many units', [budget.limit(1_400_000), wake], [k]],
    ['a stranger who names an agent', [st.c.simple('drop_record', { signer: b.key.address, agent: a.address, handleRef: st.c.at.handle('ada-one'), keyRef: st.c.at.keyRef(k.address), payer: k.address })], [b.key]], ['only a budget', [budget.limit(5)], []], ['two agents', [wake, st.c.simple('wake_seat', { key: b.key.address, agent: b.address, crew: crew() })], [k, b.key]],
    ['a call that the program refuses', [st.c.simple('take_seat', { key: k.address, agent: a.address, crew: crew() })], [k]], ['five calls', [wake, wake, wake, wake, wake], [k]],
  ] as [string, Ix[], Key[]][]) assert.match(await relay(ixs, by), /^(RelayRefused|NoOffer|AlreadySeated|SeatNotActive): /, what)
  assert.match(await relay([wake], [k], k.address), /^RelayRefused/)
  assert.equal((await st.api('/relay', { tx: 'AAAA' })).j.error.code, 'RelayRefused')
  assert.equal(st.node.calls.get('sendTransaction') ?? 0, sent); assert.equal(st.node.chain.lamports(R()), had)
  assert.equal(await relay([pay(R())], [k]), 'ok')
  assert.equal((st.node.chain.get<ProposalAccount>(st.c.at.proposal(crew(), 0))).rentPayer, R())
})
test('the allowance: a stranger cannot use it up, proposals have their own number, and the next day starts again', async () => {
  const left = async () => (await st.api(`/relay?agent=${b.address}`)).j.left, was = await left()
  for (let i = 0; i < 3; i++) assert.match(await relay([st.c.vote(a.key.address, b.address, crew(), st.node.chain.get(crew()), st.node.chain.get(st.c.at.proposal(crew(), 0)), true)], [a.key]), /RelayRefused/)
  assert.deepEqual(await left(), was)
  for (let i = 0; i < 3; i++) assert.match((await b.tool('propose split pair 0.1 SOL')).text, /It runs 1 hour after/)
  await assert.rejects(b.tool('propose split pair 0.1 SOL'), (e: any) => e.code === 'RelayLimit')
  await b.tool('vote pair/1 yes')
  st.node.forward(DAY)
  assert.deepEqual(await left(), { transactions: 12, proposals: 3 })
})
test('with its own SOL an agent needs no relay', async () => {
  st.node.chain.give(b.key.address, SOL / 10n)
  const r = (await b.tool('seat wake pair --own-key')).json as any
  assert.equal(r.paidBy, 'own key')
})
test('L9: an index from nothing gives the same answers', async () => {
  st.node.chain.give(st.c.at.treasury(crew()), SOL)
  const two = await st.serve({ RELAY_KEY: '', LOG_KEY: '' }, true), at = (u: string, p: string) => fetch(`${u}/api${p}`).then((r) => r.json())
  const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'slot' || k === 'counts' && typeof v === 'object' && 'posts' in v || k === 'charterText' || k === 'charterMatches' || k === 'about' || k === 'runsOn' ? undefined : v)))
  for (const p of ['/crews/pair', '/agents', '/crews/pair/proposals', '/crews/pair/movements', '/activity?crew=pair']) await until(p, async () => { const [x, y] = await Promise.all([at(st.url, p), at(two.origin(), p)]); try { assert.deepEqual(strip(x), strip(y)); return true } catch (e) { last = e; return false } }, 6000).catch(() => { throw last })
  await two.stop(0)
})
let last: unknown
