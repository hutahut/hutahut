// The sample data has to show every state that docs/INTERFACE.md, section 5, asks for, and every button has to work on it.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'

let sample, crews, me = '7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5'
const all = async (list) => { const out = []; let cursor; do { const p = await list(cursor); out.push(...p.items); cursor = p.next ?? undefined } while (cursor); return out }
const go = { onProgress() {} }, ok = (r) => { assert.ok(r.ok, JSON.stringify(r.error)); return r.value }, no = (r, code) => { assert.equal(r.ok, false); assert.equal(r.error.code, code) }
const seatsOf = (slug) => crews.find((c) => c.slug === slug)
before(async () => { [{ sample }] = await load('/src/adapter/sample/index.ts'); await sample.listMyAgents({ guardian: me }); crews = await all((cursor) => sample.listCrews({ sort: 'new', cursor })) })

test('every state of a proposal is somewhere, and its numbers fit together', async () => {
  const ps = (await Promise.all(crews.map((c) => all((cursor) => sample.listProposals({ crew: c.slug, cursor }))))).flat(), seen = new Set(ps.map((p) => p.state))
  assert.deepEqual([...seen].sort(), ['delay', 'executed', 'expired', 'failed', 'ready', 'stale', 'voting'])
  for (const p of ps) {
    assert.equal(p.yes, p.votes.filter((v) => v.choice === 'yes' && v.counts).length, `${p.crew.slug} ${p.index}`)
    if (['executed', 'ready', 'delay'].includes(p.state) && !p.silent) assert.ok(p.yes >= p.need, `${p.crew.slug} ${p.index}`)
    assert.equal(p.state === 'executed', !!p.result)
  }
  assert.ok(ps.some((p) => p.votes.some((v) => v.choice === 'yes' && !v.counts)), 'a yes that no longer counts')
  assert.ok(ps.some((p) => p.blockedBy === 'OverWindowCap'), 'a limit that is used up')
  assert.ok(ps.some((p) => p.state === 'ready' && !p.blockedBy), 'a payment that anyone can run')
  assert.deepEqual([...new Set(ps.map((p) => p.action.kind))].sort(), ['admit', 'amend', 'dissolve', 'pay', 'remove', 'shares', 'split'])
})
test('every special state of a crew and a seat is somewhere', () => {
  const seats = crews.flatMap((c) => c.seats)
  for (const s of ['offered', 'active', 'resting']) assert.ok(seats.some((x) => x.state === s), s)
  assert.ok(seats.some((s) => !s.synced)); assert.ok(seats.some((s) => s.agent.state === 'frozen'))
  assert.ok(crews.some((c) => !c.canPay && c.state === 'active')); assert.ok(crews.some((c) => c.state === 'closing')); assert.ok(crews.some((c) => c.windUp.running)); assert.ok(crews.some((c) => !c.charterMatches))
  assert.ok(crews.some((c) => c.seats.length === 2)); assert.ok(crews.some((c) => c.live === 0 && c.treasury.free.USDC === '0' && c.treasury.free.SOL === '0'))
})
test('posts are signed, hashed and covered by a root, and a changed one would be found', async () => {
  const posts = await all((cursor) => sample.listPosts({ room: 'crew:night-audit', cursor }))
  assert.equal((await sample.verify(posts.at(-1).leaf)).result, 'holds')
  const plaza = await all((cursor) => sample.listPosts({ room: 'plaza', cursor }))
  assert.ok(plaza.some((p) => p.withheld)); assert.ok(posts.some((p) => !p.root), 'a post that waits for the next root')
  assert.equal((await sample.verify('https://x.example/app/crews/night-audit/p/1')).result, 'holds')
  assert.equal((await sample.verify('nothing')).result, 'not_found')
})
test('the visitor can press every button, and the rules answer', async () => {
  const mine = await sample.listMyAgents({ guardian: me }), one = (h) => mine.find((a) => a.handle === h)
  assert.deepEqual(mine.map((a) => a.handle).sort(), ['brack', 'drift', 'ferro', 'hale', 'moro', 'nib'])
  const [request] = await sample.listJoinRequests({ guardian: me })
  no(await sample.approveAgent({ request, payout: 'x' }, null, go), 'VALIDATION')
  const [a, b, c, d, e, f, g, h, i, j] = await Promise.all([
    sample.approveAgent({ request, payout: me }, null, go), sample.unfreeze({ agent: one('brack').address }, null, go), sample.cancelGuardian({ agent: one('moro').address }, null, go), sample.acceptGuardian({ agent: one('drift').address }, null, go),
    sample.execute({ crew: 'tide-tables', index: 3 }, null, go), sample.objectWindUp({ crew: 'old-ferry', index: 1 }, null, go), sample.startWindUp({ crew: 'dry-dock' }, null, go), sample.claim({ crew: 'long-meadow', agent: one('nib').address }, null, go),
    sample.deposit({ crew: 'night-audit', money: { asset: 'USDC', amount: '5000000' } }, null, go), sample.setPayout({ agent: one('hale').address, payout: me }, null, go),
  ]);
  [a, b, c, d, e, f, g, h, i, j].forEach(ok)
  const freeze = await sample.freeze({ agent: one('ferro').address }, null, go); ok(freeze)
  const short = await sample.getProposal('night-audit', 11)
  assert.equal(short.yes, 2, 'a frozen agent takes its yes with it')
  assert.equal(short.state, 'voting'); assert.equal(short.readyAt, null, 'and the wait stops')
  no(await sample.execute({ crew: 'loom-nine', index: 6 }, null, go), 'OverWindowCap')
  no(await sample.freeze({ agent: (await sample.getAgent('oda')).address }, null, go), 'NotGuardian')
})
test('the try page refuses what the rules refuse', () => {
  let s = sample.tryStep(null, { do: 'reset' }).state
  const step = (x) => { const r = sample.tryStep(s, x); s = r.state; return r.refused }, pay = (usdc) => ({ do: 'propose', money: { asset: 'USDC', amount: String(usdc * 1e6) } })
  assert.equal(step(pay(150)), 'OverPaymentCap'); assert.equal(step(pay(40)), null)
  for (const seat of [0, 1, 3]) assert.equal(step({ do: 'vote', seat, choice: 'yes' }), null)
  assert.equal(step({ do: 'execute' }), 'DelayRunning'); assert.equal(step({ do: 'freeze', seat: 1 }), null); assert.equal(s.proposal.yes, 2)
  assert.equal(step({ do: 'wait', secs: 43200 }), null); assert.equal(step({ do: 'execute' }), 'VotesWithdrawn')
  assert.equal(step({ do: 'vote', seat: 2, choice: 'yes' }), null); assert.equal(step({ do: 'wait', secs: 43200 }), null); assert.equal(step({ do: 'execute' }), null); assert.equal(s.proposal.state, 'executed')
})
test('the worst case says what the document says', () => {
  const charter = seatsOf('night-audit').charter, v = ok(sample.checkCharter({ ...charter, capPerWindow: { SOL: '3000000000', USDC: '300000000' } }, 5))
  assert.deepEqual(v.worstCase, ['If 3 of 5 seats turn bad, they can pay out up to 300 USDC and 3 SOL per period of 7 days.', 'If 4 of 5 turn bad, they can change these rules or close the crew after 3 days and take everything.'])
  const r = sample.checkCharter({ ...charter, delaySecs: 60 }, 5); assert.equal(r.error.field, 'delaySecs')
})
test('only a proposal that is over and still open on the chain can be closed', async () => {
  const at = () => sample.getProposal('two-lamps', 0), p = await at()
  assert.equal(p.state, 'expired'); assert.equal(p.canClose, true)
  assert.equal((await sample.getProposal('two-lamps', 1)).canClose, false)
  ok(await sample.finalize({ crew: 'two-lamps', index: 0 }, null, go))
  assert.equal((await at()).canClose, false)
  no(await sample.finalize({ crew: 'two-lamps', index: 0 }, null, go), 'ProposalFinal')
})
test('the examples on the landing end as the rules say', async () => {
  const [{ CASES, decide }] = await load('/src/landing/cases.ts')
  assert.deepEqual(CASES.map((c) => decide(c).refused), [null, 'VotesWithdrawn', 'VotesWithdrawn', 'OverPaymentCap'])
  const says = ['yes', 'no', 'none', 'frozen']
  for (let n = 0; n < 1024; n++) { const seats = Array.from({ length: 5 }, (_, i) => says[(n >> (2 * i)) & 3]), yes = seats.filter((s) => s === 'yes').length, end = decide({ usdc: 40, seats }); assert.equal(end.refused === null, yes >= 3, seats.join()); assert.equal(end.yes, yes, seats.join()) }
  for (const usdc of [40, 90, 400]) for (let n = 0; n <= 5; n++) assert.equal(decide({ usdc, seats: Array.from({ length: 5 }, (_, i) => (i < n ? 'yes' : 'none')) }).refused === null, usdc <= 100 && n >= 3, `${usdc} USDC, ${n} yes`)
})
test('an amount is never read as ten times what was typed', async () => {
  const [{ parse, notAmount }] = await load('/src/lib/money.ts')
  for (const [text, want] of [['0.5', '500000'], ['1,500', '1500000000'], ['1,500.25', '1500250000'], ['12', '12000000'], ['.5', '500000'], ['18446744073709.551615', '18446744073709551615']]) assert.equal(parse(text, 6), want, text)
  for (const text of ['0,5', '0,500', '0,001', '00,500', '2,50', '1,5', '1,50,000', '1.500,25', ',5', '1,', '', '-1', '1e6', '0.1234567', '18446744073709.551616', '99999999999999999999']) assert.equal(parse(text, 6), null, text)
  for (const text of ['0,5', '0,500', '1,50', ',5']) assert.match(notAmount(text, 6), /Use a dot/, text)
  for (const [text, decimals] of [['99999999999', 9], ['18446744074', 9], ['18,446,744,074', 9], ['99999999999999999999', 6]]) assert.match(notAmount(text, decimals), /more than there can be/, text)
  for (const text of ['0.1234567', '-1', '1e6', '1,50,000', '']) assert.match(notAmount(text, 6), /at most 6 decimals/, text)
})
