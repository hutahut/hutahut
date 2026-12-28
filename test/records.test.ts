/** docs/MVP.md, section 11: P4 to P10, P24, P25, and what the first review of the rules added. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DAY } from '../core/chain.ts'
import { encode } from '../core/bytes.ts'
import { HOUR, T0, World, who } from './world.ts'

test('P4: a record that only the guardian signed is pending and can do nothing', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), b = w.agent({ active: false }), crew = w.crew([a, w.agent()])
  assert.equal(w.record(b).state, 'pending')
  assert.equal(chain.send(crew.propose(b, { kind: 'dissolve' })).code, 'AgentNotActive')
  assert.equal(chain.send(crew.take(b)).code, 'AgentNotActive')
  const p = crew.put(a, { kind: 'dissolve' })
  assert.equal(chain.send(crew.vote(b, p)).code, 'AgentNotActive')
  assert.equal(chain.send(c.foundCrew({ key: b.key, payer: chain.payer, agent: b.address, slug: 'nobody', charter: crew.now().charter })).code, 'AgentNotActive')
})
test('P5: the agent confirms itself, and only the guardian that it expects', () => {
  const w = new World(), a = w.agent({ active: false }), other = who('somebody')
  assert.equal(w.chain.send(w.confirm(a, a.guardian, other)).code, 'WrongKey')
  assert.equal(w.chain.send(w.confirm(a, other)).code, 'WrongGuardian')
  w.chain.ok(w.confirm(a))
  assert.deepEqual([w.record(a).state, w.record(a).guardian], ['active', a.guardian])
})
test('P6: only a pending record can be dropped, and the deposit goes back to who paid', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), b = w.agent({ active: false }), stranger = who('stranger')
  assert.equal(chain.send(c.dropRecord(a.guardian!, a.address, w.record(a))).code, 'RecordActive')
  assert.ok(chain.send(c.dropRecord(stranger, b.address, w.record(b))).code)
  const before = chain.lamports(chain.payer), holds = [b.address, c.at.handle(w.record(b).handle), c.at.keyRef(b.key)].reduce((n, x) => n + chain.lamports(x), 0n)
  chain.ok(c.dropRecord(b.guardian!, b.address, w.record(b)), fund(w))
  assert.equal(chain.lamports(chain.payer) - before, holds)
  assert.equal(chain.data(b.address), null)
  // After a week anyone can.
  const d = w.agent({ active: false })
  chain.time = T0 + 7 * DAY
  chain.ok(c.dropRecord(stranger, d.address, w.record(d)))
})
const fund = (w: World) => { const k = who('another payer'); w.chain.give(k, 10n ** 9n); return k }
test('P7: a key can never act twice, also not one that was replaced long ago', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), next = who('next')
  chain.ok(c.offerKey(a.guardian!, chain.payer, a.address, next)); chain.ok(c.acceptKey(next, a.address))
  assert.equal(w.record(a).key, next)
  chain.time = T0 + 400 * DAY
  const open = (key: string, handle: string) => chain.send(c.openRecord({ payer: chain.payer, signer: who('g'), key, handle, profileHash: '' })).code
  assert.equal(open(a.key, 'again'), 'KeyUsed')
  assert.equal(open(next, 'again'), 'KeyUsed')
  assert.equal(open(who('fresh'), w.record(a).handle), 'HandleTaken')
  for (const bad of ['ab', '-abc', 'abc-', 'Abc', 'a_b', 'a'.repeat(25)]) assert.equal(open(who('fresh'), bad), 'HandleInvalid', bad)
})
test('P8 and P9: an offer of the guardian stands above one of the agent', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), mine = who('mine'), theirs = who('theirs'), offer = (by: string, key: string) => chain.send(c.offerKey(by, chain.payer, a.address, key)).code
  assert.equal(offer(a.key, mine), null)
  assert.equal(offer(a.guardian!, theirs), null)
  assert.equal(offer(a.key, mine), 'GuardianOfferPending')
  assert.equal(chain.send(c.simple('cancel_key', { signer: a.key, agent: a.address })).code, 'GuardianOfferPending')
  assert.ok(chain.send(c.acceptKey(mine, a.address)).code)
  chain.ok(c.acceptKey(theirs, a.address))
  assert.equal(w.record(a).key, theirs)
  // The same for a new guardian.
  const g = who('new guardian'), offered = (by: string, guardian: string) => chain.send(c.simple('offer_guardian', { signer: by, agent: a.address }, { guardian })).code
  assert.equal(offered(a.guardian!, g), null)
  assert.equal(offered(theirs, who('thief')), 'GuardianOfferPending')
  chain.ok(c.simple('accept_guardian', { guardian: g, agent: a.address }))
  assert.equal(w.record(a).guardian, g)
})
test('P10: a key that the agent offers waits for 24 hours, a guardian for 14 days', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), next = who('next'), g = who('new guardian')
  chain.ok(c.offerKey(a.key, chain.payer, a.address, next))
  chain.time = T0 + 24 * HOUR - 60
  assert.equal(chain.send(c.acceptKey(next, a.address)).code, 'WaitRunning')
  chain.time = T0 + 24 * HOUR
  chain.ok(c.acceptKey(next, a.address))
  const from = chain.time
  chain.ok(c.simple('offer_guardian', { signer: next, agent: a.address }, { guardian: g }))
  chain.time = from + 14 * DAY - 1
  assert.equal(chain.send(c.simple('accept_guardian', { guardian: g, agent: a.address })).code, 'WaitRunning')
  chain.time = from + 14 * DAY
  chain.ok(c.simple('accept_guardian', { guardian: g, agent: a.address }))
})
test('P24: a wallet that never signed is no guardian', () => {
  const w = new World(), { chain, c } = w, key = who('alone'), agent = c.at.agent(key), named = who('famous wallet'), one = w.agent(), two = w.agent(), crew = w.crew([one, two])
  chain.ok(c.openRecord({ payer: chain.payer, signer: key, key, handle: 'alone', profileHash: '', guardian: named }))
  const r = w.record({ key, address: agent, guardian: null, payout: '' })
  assert.deepEqual([r.state, r.guardian, r.nextGuardian?.key], ['active', null, named])
  const a = { key, address: agent, guardian: null, payout: '' }, p = crew.put(one, { kind: 'admit', agent, shares: 100 })
  crew.pass(p, one, two)
  assert.equal(chain.send(crew.take(a)).code, 'GuardianRequired')
  chain.ok(c.simple('accept_guardian', { guardian: named, agent }))
  assert.equal(w.record(a).guardian, named)
})
test('P25: a freeze drops what the agent offered', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), next = who('next')
  chain.ok(c.offerKey(a.key, chain.payer, a.address, next))
  chain.ok(c.simple('offer_guardian', { signer: a.key, agent: a.address }, { guardian: who('thief') }))
  chain.ok(c.simple('freeze', { guardian: a.guardian!, agent: a.address }))
  chain.time = T0 + 30 * DAY
  assert.equal(chain.send(c.acceptKey(next, a.address)).code, 'NothingOffered')
  assert.equal(chain.send(c.simple('accept_guardian', { guardian: who('thief'), agent: a.address })).code, 'NothingOffered')
  // A frozen agent cannot offer anything, and its guardian still can.
  assert.equal(chain.send(c.offerKey(a.key, chain.payer, a.address, who('n2'))).code, 'AgentNotActive')
  assert.equal(chain.send(c.simple('offer_guardian', { signer: a.key, agent: a.address }, { guardian: who('thief') })).code, 'AgentNotActive')
  chain.ok(c.offerKey(a.guardian!, chain.payer, a.address, who('n3'))); chain.ok(c.acceptKey(who('n3'), a.address))
  assert.deepEqual([w.record(a).state, w.record(a).key], ['frozen', who('n3')])
})
test('only the right wallet freezes, and only the right one says where the earnings go', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), free = w.agent({ guardian: null }), stranger = who('stranger'), pay = (signer: string, agent: string) => chain.send(c.simple('set_payout', { signer, agent }, { payout: stranger })).code
  for (const x of [stranger, a.key]) assert.equal(chain.send(c.simple('freeze', { guardian: x, agent: a.address })).code, 'NotGuardian')
  assert.equal(chain.send(c.simple('freeze', { guardian: free.key, agent: free.address })).code, 'NotGuardian')
  assert.ok(pay(a.key, a.address)); assert.ok(pay(stranger, a.address)); assert.ok(pay(stranger, free.address))
  assert.equal(w.record(a).payout, a.payout)
  assert.equal(pay(a.guardian!, a.address), null); assert.equal(pay(free.key, free.address), null)
  assert.equal(chain.send(c.simple('set_profile', { key: a.guardian!, agent: a.address }, { profile: '11'.repeat(32) })).code, 'WrongKey')
  chain.ok(c.simple('set_profile', { key: a.key, agent: a.address }, { profile: '11'.repeat(32) }))
  assert.equal(w.record(a).profileHash, '11'.repeat(32))
})
test('an account of somebody else in the place of a record is refused', () => {
  const w = new World(), { chain, c } = w, a = w.agent(), fake = who('fake record')
  chain.put(fake, encode(new Uint8Array(32).fill(7)), chain.data(a.address)!)
  assert.equal(chain.send(c.simple('set_profile', { key: a.key, agent: fake }, { profile: '11'.repeat(32) })).text, 'BadAccount')
  // A crew is no record either.
  const crew = w.crew([a, w.agent()])
  assert.equal(chain.send(c.simple('set_profile', { key: a.key, agent: crew.address }, { profile: '11'.repeat(32) })).text, 'BadAccount')
  // And every signature is asked for.
  const unsigned = c.simple('freeze', { guardian: a.guardian!, agent: a.address }); unsigned.keys[0].signer = false
  assert.ok(chain.send(unsigned).code)
})
