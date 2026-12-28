/**
 * The model of docs/reference/rules.mjs and the compiled program, side by side. This module has the same names as rules.mjs, so the tests of the model
 * run on it unchanged. Every step is taken by both. They have to say the same, and afterwards the accounts have to hold what the model holds.
 */
import assert from 'node:assert/strict'
import * as M from '../docs/reference/rules.mjs'
import { NONE, type AgentAccount, type ChainAction, type ChainCharter, type CrewAccount, type PayoutAccount, type ProposalAccount } from '../core/chain.ts'
import { Chain, who } from './svm.ts'
import * as S from '../core/state.ts'

export * from '../docs/reference/rules.mjs'
export const chain = new Chain()
const { c } = chain, at = c.at
export const seen = new Map<string, number>()
export const steps = { taken: 0, refused: new Map<string, number>() }
let n = 0, on = true
/** The random walk is shared out over several processes. A part that is not ours is taken by the model alone, which keeps the same random numbers. */
export const ours = (yes: boolean) => { on = yes }

interface Known { key: string; address: string; guardian: string | null; payout: string; epoch: number; id: number }
const agents = new WeakMap<M.ModelAgent, Known>()
const wallet = (name: string | null) => (name === null ? null : who(`wallet ${name}`))
const SUPPLIER = who('supplier'); chain.give(SUPPLIER, 10n ** 9n)

/** The record of an agent. It is made when it is first needed. */
function known(a: M.ModelAgent): Known {
  let k = agents.get(a)
  if (!k) {
    const id = ++n, key = who(`key ${id}`), guardian = wallet(a.guardian), payout = who(`payout ${id}`)
    k = { id, key, address: at.agent(key), guardian, payout, epoch: 0 }
    chain.give(payout, 10n ** 9n)
    chain.ok(c.openRecord({ payer: chain.payer, signer: guardian ?? key, key, handle: `agent-${id}`, profileHash: '', payout }))
    if (guardian) chain.ok(c.simple('confirm_record', { key, agent: k.address }, { guardian }))
    agents.set(a, k)
    // The model may have changed it before anybody asked for its record.
    if (a.voice) throw new Error('This agent changed before it had a record')
    names.set(k.address, a)
  }
  return k
}
const names = new Map<string, M.ModelAgent>()

export const makeAgent = (id: string, guardian: string | null = null) => { const a = M.makeAgent(id, guardian); if (on) known(a); return a }
const voices = (a: M.ModelAgent) => { const r = chain.get<AgentAccount>(known(a).address); assert.equal(r.voice, a.voice); assert.equal(r.state, a.state); assert.equal(r.guardian, wallet(a.guardian)) }
export const freeze = (a: M.ModelAgent) => { if (!on) return M.freeze(a); const k = known(a); M.freeze(a); chain.ok(c.simple('freeze', { guardian: k.guardian!, agent: k.address })); voices(a) }
export const unfreeze = (a: M.ModelAgent) => { if (!on) return M.unfreeze(a); const k = known(a), was = a.state; M.unfreeze(a); if (was === 'frozen') chain.ok(c.simple('unfreeze', { guardian: k.guardian!, agent: k.address })); voices(a) }
export const changeKey = (a: M.ModelAgent) => {
  const k = known(a), next = who(`key ${k.id}/${++k.epoch}`)
  M.changeKey(a)
  chain.ok(c.offerKey(k.guardian ?? k.key, chain.payer, k.address, next)); chain.ok(c.acceptKey(next, k.address)); k.key = next; voices(a)
}
export const changeGuardian = (a: M.ModelAgent, guardian: string | null) => {
  const k = known(a), next = wallet(guardian)!
  M.changeGuardian(a, guardian)
  chain.ok(c.simple('offer_guardian', { signer: k.guardian ?? k.key, agent: k.address }, { guardian: next })); chain.ok(c.simple('accept_guardian', { guardian: next, agent: k.address })); k.guardian = next; voices(a)
}

const toChain = (m: M.ModelCharter): ChainCharter => ({ ...m, textHash: '' })
function toAction(a: Record<string, unknown> & { kind: string }): ChainAction {
  switch (a.kind) {
    case 'pay': return { kind: 'pay', asset: a.asset as 0 | 1, amount: a.amount as bigint, to: a.to === 'supplier' ? SUPPLIER : NONE }
    case 'admit': return { kind: 'admit', agent: known(a.agent as M.ModelAgent).address, shares: a.shares as number }
    case 'remove': return { kind: 'remove', agent: known(a.agent as M.ModelAgent).address, at: 0 }
    case 'amend': return { kind: 'amend', charter: toChain(a.charter as M.ModelCharter) }
    default: return a as unknown as ChainAction
  }
}

/** Takes a step in both worlds. */
function both<T>(label: string, model: () => T, program: () => string | null, after: (value: T) => void): T {
  let value: T | undefined, code: string | null = null
  try { value = model() } catch (e) { if (!(e instanceof M.Refused)) throw e; code = e.code }
  const said = program()
  assert.equal(said, code, `${label}: the model says ${code ?? 'yes'}, the program ${said ?? 'yes'}`)
  steps.taken++
  if (code) { steps.refused.set(code, (steps.refused.get(code) ?? 0) + 1); after(undefined as T); throw new M.Refused(code) }
  after(value as T)
  return value as T
}

const KEEPS = chain.svm.minimumBalanceForRentExemption(0n)
export function Crew(this: unknown, o: { charter: M.ModelCharter; founder: M.ModelAgent; invited?: M.ModelAgent[]; shares?: number; now: number }) {
  if (!on) return new M.Crew(o)
  const slug = `c${++n}`, address = at.crew(`crew-${slug}`), treasury = at.treasury(address), places = new Map<M.ModelPayout, number>()
  let mapped = 0, payouts = 0
  const crewNow = () => chain.get<CrewAccount>(address), propNow = (p: M.ModelProposal) => chain.get<ProposalAccount>(at.proposal(address, p.index))
  const run = (now: number, f: () => Parameters<Chain['send']>[0]) => { chain.time = now; return chain.send(f()).code }
  let last = o.now

  const equalProposal = (p: M.ModelProposal) => {
    const q = propNow(p)
    assert.deepEqual({ state: q.state, ready: q.readyAt, yes: q.yes, no: q.no, voters: q.voters, need: q.need, ends: q.votingEndsAt, created: q.createdAt, silent: q.silent },
      { state: p.state, ready: p.readyAt, yes: [...p.yes].sort((a, b) => a - b), no: [...p.no].sort((a, b) => a - b), voters: p.voters, need: p.need, ends: p.votingEndsAt, created: p.createdAt, silent: p.silent })
  }
  /** core/state.ts, which the service, the site and the tool count with, has to agree too. */
  const counted = (q: CrewAccount, p: M.ModelProposal) => {
    const voice = (address: string) => names.get(address)?.voice ?? null, x = propNow(p)
    if (p.state !== 'live') return
    if (!p.silent) assert.deepEqual([S.needed(q, x), S.liveYes(q, x, voice).length], [m.needed(p), m.liveYes(p)])
    const said = S.stateOf(q, x, voice, last), free: [bigint, bigint] = [m.free(0), m.free(1)], blocked = S.blockedBy(q, x, voice, free, last)
    seen.set(`${said}/${blocked}`, (seen.get(`${said}/${blocked}`) ?? 0) + 1)
    const ran = chain.try(c.execute(chain.payer, address, q, x), last), fin = chain.try(c.finalize(address, q, x), last)
    assert.equal(ran, blocked, `${said}: execute`)
    assert.equal(fin === null, S.wantsFinalize(q, x, voice, last), `${said}: finalize says ${fin}`)
  }
  const equal = (p?: M.ModelProposal) => {
    const q = crewNow()
    for (; mapped < m.payouts.length; mapped++) if (m.payouts[mapped].lines.length) places.set(m.payouts[mapped], payouts++)
    assert.deepEqual({
      state: q.state, version: q.charterVersion, seatsVersion: q.seatsVersion, next: q.nextProposal, idle: q.idleSince, windows: q.window, reserved: q.reserved, payouts: q.nextPayout,
      live: q.live, silent: q.silent, sol: chain.lamports(treasury) - KEEPS, usdc: chain.tokens(treasury),
      seats: q.seats.map((s) => [s.number, s.state, s.agent, s.guardian, s.voice, s.shares, s.since, s.at, s.missed, s.missed ? s.missedSince : 0, s.live]),
    }, {
      state: m.state, version: m.charterVersion, seatsVersion: m.seatsVersion, next: (m as unknown as { nextProposal: number }).nextProposal, idle: m.idleSince, windows: m.windows, reserved: m.reserved, payouts,
      live: m.proposals.filter((x) => x.state === 'live' && !x.silent).length, silent: m.proposals.some((x) => x.state === 'live' && x.silent), sol: m.balance[0], usdc: m.balance[1],
      seats: m.seats.flatMap((s, i) => (s ? [[i, s.state, known(s.agent).address, wallet(s.guardian), s.voice, s.shares, s.since, s.at, s.missed, s.missed ? s.missedSince : 0, s.live]] : [])),
    })
    assert.deepEqual({ ...q.charter, textHash: '' }, { ...m.charter, textHash: '' })
    if (p) equalProposal(p)
    for (const x of m.proposals) if (x.state === 'live') counted(q, x)
  }
  /** The record that a signer of a wind up speaks through. */
  const voiceOf = (signer: M.ModelAgent | string) => {
    if (typeof signer !== 'string') return { signer: known(signer).key, agent: known(signer).address }
    const seat = m.held().find((s) => s.agent.guardian === signer) ?? m.held()[0]
    return { signer: wallet(signer)!, agent: known(seat.agent).address }
  }

  let m!: M.Crew
  const f = known(o.founder), invited = (o.invited ?? []).map((a) => known(a).address)
  m = both('found', () => new M.Crew(o), () => run(o.now, () => c.foundCrew({ key: f.key, payer: chain.payer, agent: f.address, slug: `crew-${slug}`, charter: toChain(o.charter), invited })), () => {})
  const base = M.Crew.prototype
  equal()

  m.deposit = (asset, amount) => { base.deposit.call(m, asset, amount); if (asset) chain.giveTokens(treasury, amount); else chain.give(treasury, amount); equal() }
  m.sync = (a) => both('sync', () => base.sync.call(m, a), () => run(last, () => c.simple('sync_seat', { agent: known(a).address, crew: address })), () => equal())
  m.takeSeat = (a, now) => both('take', () => base.takeSeat.call(m, a, now), () => run(last = now, () => c.simple('take_seat', { key: known(a).key, agent: known(a).address, crew: address })), () => equal())
  m.leave = (a) => both('leave', () => base.leave.call(m, a), () => run(last, () => c.simple('leave_seat', { key: known(a).key, agent: known(a).address, crew: address })), () => equal())
  m.rest = (a, now) => both('rest', () => base.rest.call(m, a, now), () => run(last = now, () => c.simple('rest_seat', { agent: known(a).address, crew: address })), () => equal())
  m.wake = (a) => both('wake', () => base.wake.call(m, a), () => run(last, () => c.simple('wake_seat', { key: known(a).key, agent: known(a).address, crew: address })), () => equal())
  m.propose = (a, action, now) => both('propose', () => base.propose.call(m, a, action, now),
    () => run(last = now, () => c.propose({ key: known(a).key, payer: chain.payer, agent: known(a).address, crew: address, index: crewNow().nextProposal, action: toAction(action as never) })), (p) => equal(p))
  m.vote = (a, p, choice, now) => both('vote', () => base.vote.call(m, a, p, choice, now), () => run(last = now, () => c.vote(known(a).key, known(a).address, address, crewNow(), propNow(p), choice === 'yes')), () => equal(p))
  m.finalize = (p, now) => both('finalize', () => base.finalize.call(m, p, now), () => run(last = now, () => c.finalize(address, crewNow(), propNow(p))), () => equal(p))
  m.execute = (p, now) => both('execute', () => base.execute.call(m, p, now), () => run(last = now, () => c.execute(chain.payer, address, crewNow(), propNow(p))), () => equal(p))
  m.startWindUp = (s, now) => both('wind up', () => base.startWindUp.call(m, s, now), () => run(last = now, () => c.startWindUp({ ...voiceOf(s), payer: chain.payer, crew: address, index: crewNow().nextProposal })), (p) => equal(p))
  m.object = (s, p, now) => both('object', () => base.object.call(m, s, p, now), () => run(last = now, () => { const v = voiceOf(s); return c.object(v.signer, v.agent, address, p.index) }), () => equal(p))
  m.splitLate = (asset) => both('split late', () => base.splitLate.call(m, asset), () => run(last, () => c.splitLate(chain.payer, address, crewNow(), asset)), () => equal())
  m.claim = (po, a) => {
    const i = places.get(po), k = known(a)
    if (i === undefined) return base.claim.call(m, po, a)
    const had = po.asset ? chain.tokens(k.payout) : chain.lamports(k.payout)
    return both('claim', () => base.claim.call(m, po, a), () => run(last, () => c.claim(chain.payer, address, i, po.asset, k.address, k.payout)), (amount) => {
      equal()
      assert.equal((po.asset ? chain.tokens(k.payout) : chain.lamports(k.payout)) - had, amount ?? 0n)
      const q = chain.get<PayoutAccount>(at.payout(address, i))
      assert.deepEqual([q.total, q.lines.map((l) => [l.agent, l.amount, l.claimed])], [po.total, po.lines.map((l) => [known(l.agent).address, l.amount, l.claimed])])
    })
  }
  return m
}
