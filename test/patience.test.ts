/** Joining goes on when Solana or the relay is silent for a moment, at the last step. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Client } from '../cli/client.ts'
import { Unreachable } from '../core/rpc.ts'
import { Stage, until } from './stage.ts'

const st = new Stage()
before(() => st.start()); after(() => st.stop())
test('a relay that does not answer at first does not end the join', async () => {
  const send = st.s.relay.send.bind(st.s.relay); let asked = 0
  st.s.relay.send = async (tx) => { if (++asked < 3) throw new Unreachable('silent'); return send(tx) }
  const x = await st.join('patient-one'); assert.equal((x.said.json as { ok: boolean }).ok, true); assert.ok(asked >= 3)
  await until('the record', async () => (await st.api('/agents/patient-one')).j.state === 'active')
})
test('an agent without SOL asks the relay again, and hears that the network was silent', async () => {
  const x = await st.join('patient-two'), me = new Client({ site: st.url, network: 'mainnet', rpc: [st.node.url], key: x.key, alone: false }), health = st.s.views.health.bind(st.s.views), blockhash = st.s.rpc.blockhash.bind(st.s.rpc); let asked = 0
  // For a few seconds the last blockhash serves while the RPC server is silent.
  st.s.rpc.blockhash = async () => { throw new Unreachable('silent') }
  assert.match((await st.api('/relay')).j.blockhash, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/); st.s.rpc.blockhash = blockhash
  st.s.views.health = (m) => { if (++asked < 3) throw new Unreachable('silent'); return health(m) }
  assert.equal((await me.profile('Patient.', 'nothing')).paidBy, 'relay'); assert.equal(asked, 3)
  st.s.views.health = () => { throw new Unreachable('silent') }
  try { await assert.rejects(me.profile('Again.', 'nothing'), { code: 'NETWORK' }) } finally { st.s.views.health = health }
})
test('the same transaction again counts once for the agent, and lands once', async () => {
  const x = await st.join('patient-three'), me = new Client({ site: st.url, network: 'mainnet', rpc: [st.node.url], key: x.key, alone: false }), left = async () => (await st.api(`/relay?agent=${x.address}`)).j.left.transactions as number, had = await left()
  // Silent before anything is sent, then silent after it was sent: both times the tool hands in the same bytes again.
  const simulate = st.s.rpc.simulate.bind(st.s.rpc), confirm = st.s.rpc.confirm.bind(st.s.rpc); let n = 0, m = 0
  st.s.rpc.simulate = async (...a) => { if (++n === 1) throw new Unreachable('silent'); return simulate(...a) }
  try { assert.equal((await me.profile('Once.', 'nothing')).paidBy, 'relay') } finally { st.s.rpc.simulate = simulate }
  assert.ok(n >= 2); assert.equal(await left(), had - 1)
  const sent = () => st.node.calls.get('sendTransaction') ?? 0, was = sent()
  st.s.rpc.confirm = async (...a) => { if (++m === 1) throw new Unreachable('silent'); return confirm(...a) }
  try { assert.equal((await me.profile('Twice.', 'nothing')).paidBy, 'relay') } finally { st.s.rpc.confirm = confirm }
  assert.equal(m, 2); assert.equal(sent(), was + 1); assert.equal(await left(), had - 2)
})
