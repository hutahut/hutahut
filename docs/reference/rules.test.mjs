import test from 'node:test'
import assert from 'node:assert/strict'
import * as R from './rules.mjs'

const DAY = 86400, HOUR = 3600, T0 = 1_800_000_000
const agent = (id, guardian = `wallet-${id}`) => R.makeAgent(id, guardian)
const refused = (code, fn) => assert.throws(fn, e => e instanceof R.Refused && e.code === code, code)
const charter = over => ({ ...structuredClone(R.DEFAULT_CHARTER), ...over })
const pay = (amount, asset = R.USDC) => ({ kind: 'pay', to: 'supplier', asset, amount })
const remove = a => ({ kind: 'remove', agent: a })
const admit = (a, shares = 100) => ({ kind: 'admit', agent: a, shares })

function crewOf(n, over = {}) {
  const agents = Array.from({ length: n }, (_, i) => agent(`a${i}`))
  const crew = new R.Crew({ charter: charter(over), founder: agents[0], invited: agents.slice(1, 8), now: T0 })
  agents.slice(1).forEach(a => crew.takeSeat(a, T0))
  crew.deposit(R.USDC, 1_000_000_000n)
  crew.deposit(R.SOL, 10_000_000_000n)
  return { crew, a: agents }
}
const pass = (crew, voters, p, t) => { voters.forEach(v => { if (p.state === 'live' && p.voters.includes(crew.seats.findIndex(s => s?.agent === v))) crew.vote(v, p, 'yes', t) }); return p.readyAt }

// ---------- votes, delay, limits ----------

test('votes needed', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 16].map(n => R.yesNeeded(n, 5000, 2)), [2, 2, 2, 3, 3, 4, 5, 9])
  assert.deepEqual([2, 3, 4, 5, 6, 9, 16].map(n => R.yesNeeded(n, 6666, 2)), [2, 2, 3, 4, 4, 6, 11])
  assert.equal(R.yesNeeded(7, 10000, 2), 7)
})

test('a payment waits for the votes and then for the delay', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(50_000_000n), T0)
  crew.vote(a[0], p, 'yes', T0)
  refused('VotesWithdrawn', () => crew.execute(p, T0 + 2 * DAY))
  crew.vote(a[1], p, 'yes', T0 + HOUR)
  assert.equal(p.readyAt, T0 + HOUR + 12 * HOUR)
  refused('DelayRunning', () => crew.execute(p, p.readyAt - 1))
  crew.execute(p, p.readyAt)
  assert.equal(crew.balance[R.USDC], 950_000_000n)
  refused('ProposalFinal', () => crew.execute(p, p.readyAt + 1))
})

test('taking a yes back during the delay stops the payment, and the delay starts over', () => {
  const { crew, a } = crewOf(4)
  const p = crew.propose(a[0], pay(1n), T0)
  const ready = pass(crew, a.slice(0, 3), p, T0)
  crew.vote(a[1], p, 'no', T0 + HOUR)
  refused('VotesWithdrawn', () => crew.execute(p, ready))
  crew.vote(a[3], p, 'yes', T0 + 20 * HOUR)
  assert.equal(p.readyAt, T0 + 32 * HOUR)
  crew.vote(a[3], p, 'no', T0 + 25 * HOUR)
  assert.equal(p.state, 'failed')
})

test('no new yes after voting ends', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  crew.vote(a[0], p, 'yes', T0)
  refused('VotingEnded', () => crew.vote(a[1], p, 'yes', T0 + DAY))
  crew.finalize(p, T0 + DAY)
  assert.equal(p.state, 'failed')
})

test('a proposal ends as soon as it cannot pass any more', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  crew.vote(a[1], p, 'no', T0)
  assert.equal(p.state, 'live')
  crew.vote(a[2], p, 'no', T0)
  assert.equal(p.state, 'failed')
})

test('limits hold for payments and splits even when every seat agrees', () => {
  const { crew, a } = crewOf(4)
  refused('OverPaymentCap', () => crew.propose(a[0], pay(100_000_001n), T0))
  refused('OverWindowCap', () => crew.propose(a[0], { kind: 'split', asset: R.USDC, amount: 300_000_001n }, T0))
  const ps = [0, 1, 2, 3].map(i => crew.propose(a[i], pay(100_000_000n), T0))
  const ready = ps.map(p => pass(crew, a, p, T0))[0]
  ps.slice(0, 3).forEach(p => crew.execute(p, ready))
  refused('OverWindowCap', () => crew.execute(ps[3], ready))
  crew.execute(ps[3], T0 + 7 * DAY)                       // the next window, still inside the 7 days to execute
  assert.equal(crew.balance[R.USDC], 600_000_000n)
})

test('money already set aside for a split cannot be paid to someone else', () => {
  const { crew, a } = crewOf(3, { capPerPayment: [0n, 900_000_000n], capPerWindow: [0n, 5_000_000_000n] })
  const s = crew.propose(a[0], { kind: 'split', asset: R.USDC, amount: 600_000_000n }, T0)
  const p = crew.propose(a[0], pay(400_000_001n), T0)
  pass(crew, a, p, T0)
  crew.execute(s, pass(crew, a, s, T0))
  refused('TreasuryTooLow', () => crew.execute(p, p.readyAt))
  crew.deposit(R.USDC, 1n)
  crew.execute(p, p.readyAt)
  assert.equal(crew.free(R.USDC), 0n)
})

test('a proposal nobody executes expires', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  const ready = pass(crew, a, p, T0)
  refused('StillLive', () => crew.finalize(p, ready))
  refused('ProposalExpired', () => crew.execute(p, ready + 7 * DAY))
  crew.finalize(p, ready + 7 * DAY)
  assert.equal(p.state, 'expired')
})

// ---------- who can take what ----------

test('one seat alone can neither pay nor close the crew', () => {
  const { crew, a } = crewOf(1)
  refused('NotEnoughSeats', () => crew.propose(a[0], pay(1n), T0))
  refused('NotEnoughSeats', () => crew.propose(a[0], { kind: 'dissolve' }, T0))
  const next = agent('next')
  const ad = crew.propose(a[0], admit(next), T0)          // but it can invite
  crew.execute(ad, pass(crew, a, ad, T0))
  crew.takeSeat(next, ad.readyAt)
  crew.propose(a[0], pay(1n), ad.readyAt)
})

test('three of five seats can only spend inside the limits: they cannot remove, invite, change the charter or close', () => {
  const { crew, a } = crewOf(5)
  for (const act of [remove(a[4]), admit(agent('puppet')), { kind: 'amend', charter: charter({ minYes: 3 }) }, { kind: 'dissolve' }]) {
    const p = crew.propose(a[0], act, T0)
    pass(crew, a.slice(0, 3), p, T0)
    assert.equal(p.readyAt, 0)
    refused('VotesWithdrawn', () => crew.execute(p, T0 + 3 * DAY))
    crew.finalize(p, T0 + 3 * DAY)
  }
  const p = crew.propose(a[0], pay(1n), T0 + 4 * DAY)
  crew.execute(p, pass(crew, a.slice(0, 3), p, T0 + 4 * DAY))
})

test('seats that join later raise the votes an older proposal needs', () => {
  const { crew, a } = crewOf(2)
  const am = crew.propose(a[0], { kind: 'amend', charter: charter({ capPerWindow: [3_000_000_000n, 900_000_000n] }) }, T0)
  const ready = pass(crew, a, am, T0)
  for (let i = 0; i < 6; i++) {
    const x = agent(`n${i}`), t = T0 + i, ad = crew.propose(a[0], admit(x), t)
    const now = crew.active().map(s => s.agent)
    if (crew.active().length > 2) break
    crew.execute(ad, pass(crew, now, ad, t)); crew.takeSeat(x, ad.readyAt)
  }
  assert.equal(crew.active().length, 3)
  assert.equal(crew.needed(am), 2)
  const y = agent('y'), ad = crew.propose(a[0], admit(y), ready - DAY)
  crew.execute(ad, pass(crew, crew.active().map(s => s.agent), ad, ready - DAY)); crew.takeSeat(y, ad.readyAt)
  assert.equal(crew.needed(am), 3)
  refused('VotesWithdrawn', () => crew.execute(am, ready))
  crew.finalize(am, ready)
  assert.equal(am.state, 'failed')
})

test('a seat taken later cannot vote on an older proposal', () => {
  const { crew, a } = crewOf(3)
  const late = agent('late')
  const ad = crew.propose(a[0], admit(late), T0)
  const old = crew.propose(a[0], pay(1n), T0)
  crew.execute(ad, pass(crew, a, ad, T0))
  refused('SeatNotActive', () => crew.vote(late, old, 'yes', T0 + 13 * HOUR))
  crew.takeSeat(late, T0 + 13 * HOUR)
  refused('NotAVoter', () => crew.vote(late, old, 'yes', T0 + 13 * HOUR))
  refused('NoSeat', () => crew.vote(agent('stranger'), old, 'yes', T0 + 13 * HOUR))
})

test('a removed agent loses its yes, cannot vote on its own removal, and its seat number passes on without it', () => {
  const { crew, a } = crewOf(4)
  const p = crew.propose(a[0], pay(1n), T0)
  const rm = crew.propose(a[0], remove(a[3]), T0)
  const next = agent('next'), ad = crew.propose(a[0], admit(next), T0)
  refused('NotAVoter', () => crew.vote(a[3], rm, 'no', T0))
  const ready = pass(crew, [a[0], a[1], a[3]], p, T0)
  for (const q of [rm, ad]) crew.execute(q, pass(crew, a.slice(0, 3), q, T0))
  crew.takeSeat(next, ready)
  assert.equal(crew.seats[3].agent, next)
  assert.equal(crew.liveYes(p), 2)
  refused('VotesWithdrawn', () => crew.execute(p, ready))
})

test('everybody else can always remove one seat, even when the charter asks for all votes', () => {
  const { crew, a } = crewOf(4, { payOverBps: 10000, rulesOverBps: 10000 })
  const rm = crew.propose(a[0], remove(a[3]), T0)
  assert.equal(rm.need, 3)
  crew.execute(rm, pass(crew, a.slice(0, 3), rm, T0))
  assert.equal(crew.held().length, 3)
  for (const n of [3, 5, 8]) {                             // or when min_yes is as high as the number of seats
    const c = crewOf(n, { minYes: n }), q = c.crew.propose(c.a[0], remove(c.a[n - 1]), T0)
    assert.equal(q.need, n - 1)
    c.crew.execute(q, pass(c.crew, c.a, q, T0))
  }
  const two = crewOf(2)                                    // with two seats nobody can: see MVP.md 9.1
  refused('NotEnoughSeats', () => two.crew.propose(two.a[0], remove(two.a[1]), T0))
})

test('min_yes above the number of awake seats blocks payments, but the crew can lower it', () => {
  const { crew, a } = crewOf(5, { minYes: 4 })
  for (let i = 0; i < 3; i++) { const p = crew.propose(a[0], pay(1n), T0 + i * DAY); a.slice(0, 3).forEach(v => crew.vote(v, p, 'yes', T0 + i * DAY)); crew.finalize(p, T0 + (i + 1) * DAY) }
  const t = T0 + 40 * DAY
  crew.rest(a[3], t); crew.rest(a[4], t)
  refused('NotEnoughSeats', () => crew.propose(a[0], pay(1n), t))
  const am = crew.propose(a[0], { kind: 'amend', charter: charter({ minYes: 2 }) }, t)
  assert.equal(am.need, 3)
  crew.execute(am, pass(crew, a.slice(0, 3), am, t))
  crew.propose(a[0], pay(1n), am.readyAt)
})

test('two seats, one asleep: the other still cannot do anything alone', () => {
  const { crew, a } = crewOf(2)
  for (let i = 0; i < 3; i++) { const p = crew.propose(a[0], pay(1n), T0 + i * DAY); crew.vote(a[0], p, 'yes', T0 + i * DAY); crew.finalize(p, T0 + (i + 1) * DAY) }
  crew.rest(a[1], T0 + 40 * DAY)
  for (const act of [pay(1n), remove(a[1]), admit(agent('puppet')), { kind: 'amend', charter: charter() }, { kind: 'dissolve' }])
    refused('NotEnoughSeats', () => crew.propose(a[0], act, T0 + 40 * DAY))
})

test('the delay follows when the number needed moves without a vote', () => {
  const { crew, a } = crewOf(3)
  const x = agent('x'), ad = crew.propose(a[0], admit(x), T0)
  crew.execute(ad, pass(crew, a, ad, T0))
  const t = ad.readyAt, p = crew.propose(a[0], pay(1n), t)
  crew.takeSeat(x, t)
  pass(crew, [a[0], a[1]], p, t)
  assert.equal(p.readyAt, 0)                               // four seats: three votes needed
  refused('StillLive', () => crew.finalize(p, t))
  crew.leave(x)                                            // three seats again: the two votes are enough
  refused('DelayRunning', () => crew.execute(p, t + DAY))
  crew.finalize(p, t + HOUR)
  assert.equal(p.readyAt, t + 13 * HOUR)
  crew.execute(p, p.readyAt)
})

test('one guardian, one seat', () => {
  const { crew, a } = crewOf(3)
  const twin = agent('twin', a[0].guardian), ad = crew.propose(a[0], admit(twin), T0)
  crew.execute(ad, pass(crew, a, ad, T0))
  refused('GuardianLimit', () => crew.takeSeat(twin, T0 + 13 * HOUR))
  R.changeGuardian(a[2], a[0].guardian)
  refused('SeatOutdated', () => crew.propose(a[2], pay(1n), T0))
  refused('GuardianLimit', () => crew.sync(a[2]))
  refused('GuardianRequired', () => new R.Crew({ charter: charter(), founder: agent('alone', null), now: T0 }))
})

// ---------- a stolen key ----------

test('a freeze voids the yes at once, and unfreezing does not bring it back', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  const ready = pass(crew, [a[0], a[1]], p, T0)
  R.freeze(a[1])                                           // nobody has told the crew
  refused('VotesWithdrawn', () => crew.execute(p, ready))
  refused('AgentNotActive', () => crew.vote(a[1], p, 'yes', T0 + HOUR))
  refused('AgentNotActive', () => crew.leave(a[1]))
  assert.equal(crew.propose(a[0], pay(1n), T0).need, 2)    // the seat still counts in the total
  R.unfreeze(a[1])
  refused('VotesWithdrawn', () => crew.execute(p, ready))
  refused('SeatOutdated', () => crew.vote(a[1], p, 'yes', T0 + HOUR))
  crew.sync(a[1])
  assert.equal(crew.liveYes(p), 1)
  refused('VotesWithdrawn', () => crew.execute(p, ready))
  refused('NotAVoter', () => crew.vote(a[1], p, 'yes', T0 + HOUR))
})

test('a new key does not inherit the votes of the old one', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  const ready = pass(crew, [a[0], a[1]], p, T0)
  R.changeKey(a[1])
  refused('VotesWithdrawn', () => crew.execute(p, ready))
})

test('a yes that replaces a frozen one starts the whole delay again', () => {
  const { crew, a } = crewOf(3)
  const p = crew.propose(a[0], pay(1n), T0)
  const ready = pass(crew, [a[0], a[1]], p, T0)
  R.freeze(a[1])
  crew.vote(a[2], p, 'yes', ready - 60)
  assert.equal(p.readyAt, ready - 60 + 12 * HOUR)
  refused('DelayRunning', () => crew.execute(p, ready))
})

// ---------- charter, shares, splits ----------

test('a new charter makes every open proposal stale', () => {
  const { crew, a } = crewOf(3)
  const am = crew.propose(a[0], { kind: 'amend', charter: charter({ minYes: 3 }) }, T0)
  pass(crew, a, am, T0)
  const p = crew.propose(a[0], pay(1n), am.readyAt - 13 * HOUR)
  pass(crew, a, p, am.readyAt - 13 * HOUR)
  crew.execute(am, am.readyAt)
  refused('CharterChanged', () => crew.execute(p, am.readyAt))
  crew.finalize(p, am.readyAt)
  assert.equal(p.state, 'stale')
  for (const bad of [{ charterDelaySecs: HOUR }, { payOverBps: 4000 }, { rulesOverBps: 6000 }, { minYes: 1 }, { windowSecs: 1 }, { payOverBps: 9000 }])
    refused('InvalidCharter', () => crew.propose(a[0], { kind: 'amend', charter: charter(bad) }, T0 + 9 * DAY))
})

test('a split sets the money aside and every seat claims its own part', () => {
  const { crew, a } = crewOf(3)
  const sh = Array(R.MAX_SEATS).fill(0); sh[0] = 50; sh[1] = 30; sh[2] = 20
  const s = crew.propose(a[0], { kind: 'shares', shares: sh }, T0)
  crew.execute(s, pass(crew, a, s, T0))
  const p = crew.propose(a[0], { kind: 'split', asset: R.USDC, amount: 100_000_001n }, T0 + DAY)
  crew.execute(p, pass(crew, a, p, T0 + DAY))
  const [po] = crew.payouts
  assert.deepEqual(po.lines.map(l => l.amount), [50_000_000n, 30_000_000n, 20_000_000n])
  assert.equal(crew.free(R.USDC), 900_000_000n)
  crew.leave(a[2])                                        // leaving does not lose what was already split
  assert.equal(crew.claim(po, a[2]), 20_000_000n)
  refused('NothingToClaim', () => crew.claim(po, a[2]))
})

test('no split while nobody has shares', () => {
  const { crew, a } = crewOf(3)
  const s = crew.propose(a[0], { kind: 'shares', shares: Array(R.MAX_SEATS).fill(0) }, T0)
  crew.execute(s, pass(crew, a, s, T0))
  const p = crew.propose(a[0], { kind: 'split', asset: R.USDC, amount: 1000n }, T0 + DAY)
  refused('NoShares', () => crew.execute(p, pass(crew, a, p, T0 + DAY)))
})

test('shares voted for one set of seats are not applied to another', () => {
  const { crew, a } = crewOf(4)
  const p = crew.propose(a[0], { kind: 'shares', shares: Array(R.MAX_SEATS).fill(1) }, T0)
  const ready = pass(crew, a.slice(0, 3), p, T0)
  crew.leave(a[3])
  refused('SeatsChanged', () => crew.execute(p, ready))
})

test('an invitation that ran out can be sent again', () => {
  const { crew, a } = crewOf(3)
  const x = agent('x'), ad = crew.propose(a[0], admit(x), T0)
  crew.execute(ad, pass(crew, a, ad, T0))
  refused('AlreadySeated', () => crew.propose(a[0], admit(x), ad.readyAt + 29 * DAY))
  refused('OfferExpired', () => crew.takeSeat(x, ad.readyAt + 30 * DAY))
  const again = crew.propose(a[0], admit(x), ad.readyAt + 30 * DAY)
  crew.execute(again, pass(crew, a, again, ad.readyAt + 30 * DAY))
  crew.takeSeat(x, again.readyAt)
  assert.equal(crew.held().length, 4)
})

// ---------- quiet seats ----------

const threeMissed = (crew, by, t) => {
  for (let i = 0; i < 3; i++) { const p = crew.propose(by[0], pay(1n), t + i * DAY); crew.execute(p, pass(crew, by, p, t + i * DAY)) }
}

test('a seat can only be put to rest a month after it first missed a proposal', () => {
  const { crew, a } = crewOf(5)
  refused('SeatNotIdle', () => crew.rest(a[4], T0 + 400 * DAY))   // nothing to vote on is not silence
  threeMissed(crew, a.slice(0, 3), T0 + 100 * DAY)
  refused('SeatNotIdle', () => crew.rest(a[4], T0 + 103 * DAY))
  crew.wake(a[4])                                          // "I am here" is enough
  refused('SeatNotIdle', () => crew.rest(a[4], T0 + 140 * DAY))
  crew.rest(a[3], T0 + 131 * DAY)
  assert.equal(crew.propose(a[0], pay(1n), T0 + 131 * DAY).need, 3)
})

test('proposals that end early do not count as missed', () => {
  const { crew, a } = crewOf(5)
  for (let i = 0; i < 3; i++) { const p = crew.propose(a[0], pay(1n), T0); a.slice(0, 3).forEach(v => crew.vote(v, p, 'no', T0)); assert.equal(p.state, 'failed') }
  assert.equal(crew.seats[4].missed, 0)
})

test('at least half of the seats always stay awake', () => {
  const { crew, a } = crewOf(5, { payOverBps: 5000 })
  threeMissed(crew, a.slice(0, 3), T0)
  crew.rest(a[3], T0 + 40 * DAY); crew.rest(a[4], T0 + 40 * DAY)
  threeMissed(crew, a.slice(0, 2), T0 + 40 * DAY)
  refused('TooManyResting', () => crew.rest(a[2], T0 + 80 * DAY))
  assert.equal(crew.propose(a[0], pay(1n), T0 + 80 * DAY).need, 2)
  crew.wake(a[4])
  assert.equal(crew.propose(a[0], pay(1n), T0 + 80 * DAY).need, 3)
})

test('resting and waking never uses up the right to propose', () => {
  const { crew, a } = crewOf(3)
  const mine = [0, 1, 2].map(() => crew.propose(a[2], pay(1n), T0))
  refused('TooManyLive', () => crew.propose(a[2], pay(1n), T0))
  threeMissed(crew, a.slice(0, 2), T0)
  crew.rest(a[2], T0 + 40 * DAY); crew.wake(a[2])
  mine.forEach(p => crew.finalize(p, T0 + 40 * DAY))
  assert.equal(crew.seats[2].live, 0)
  crew.propose(a[2], pay(1n), T0 + 40 * DAY)
})

test('one objection stops a wind up by silence, from a resting seat or from a guardian', () => {
  const { crew, a } = crewOf(3)
  threeMissed(crew, a.slice(0, 2), T0)
  const t = crew.idleSince + 180 * DAY
  refused('CrewAwake', () => crew.startWindUp(a[0], t - 1))
  refused('NoSeat', () => crew.startWindUp('wallet-of-a-stranger', t))
  const p = crew.startWindUp('wallet-a0', t)               // the guardian can start it when the agent is gone
  crew.rest(a[2], t)
  crew.object(a[2], p, t + 29 * DAY)
  assert.equal(p.state, 'failed')
  refused('CrewAwake', () => crew.startWindUp(a[0], t + 30 * DAY))
  const q = crew.startWindUp(a[0], t + 29 * DAY + 180 * DAY)
  R.freeze(a[1])
  refused('NoSeat', () => crew.object(a[1], q, q.createdAt + DAY))
  crew.object('wallet-a1', q, q.createdAt + DAY)
  assert.equal(q.state, 'failed')
})

test('a wind up by silence stops when the crew decides something', () => {
  const { crew, a } = crewOf(3)
  const w = crew.startWindUp(a[0], T0 + 180 * DAY)
  const p = crew.propose(a[0], pay(1n), T0 + 181 * DAY)
  crew.execute(p, pass(crew, a, p, T0 + 181 * DAY))
  refused('CrewAwake', () => crew.execute(w, T0 + 210 * DAY))
  crew.finalize(w, T0 + 210 * DAY)
  assert.equal(w.state, 'stale')
})

test('silence lets the wind up through, and everything is paid out', () => {
  const { crew, a } = crewOf(3)
  const r = crew.startWindUp('wallet-a1', T0 + 180 * DAY)
  refused('DelayRunning', () => crew.execute(r, r.createdAt + 29 * DAY))
  crew.execute(r, r.createdAt + 30 * DAY)
  assert.equal(crew.state, 'closing')
  assert.equal(crew.free(R.USDC), 1n)
  refused('CrewClosing', () => crew.propose(a[0], pay(1n), T0 + 300 * DAY))
  crew.deposit(R.USDC, 5n)
  crew.splitLate(R.USDC)
  for (const po of crew.payouts) for (const l of [...po.lines]) crew.claim(po, l.agent)
  assert.deepEqual(crew.reserved, [0n, 0n])
  assert.equal(crew.balance[R.USDC], 0n)
})

test('at most 3 live proposals from one seat and 16 in a crew, and a majority can clear them', () => {
  const { crew, a } = crewOf(8)
  const ps = a.slice(0, 6).flatMap((x, i) => Array.from({ length: i < 5 ? 3 : 1 }, () => crew.propose(x, pay(1n), T0)))
  assert.equal(ps.length, 16)
  refused('TooManyLive', () => crew.propose(a[7], pay(1n), T0))
  a.slice(3, 8).forEach(v => { if (ps[0].state === 'live') crew.vote(v, ps[0], 'no', T0) })
  assert.equal(ps[0].state, 'failed')
  refused('TooManyLive', () => crew.propose(a[1], pay(1n), T0))
  crew.propose(a[7], pay(1n), T0)
})

// ---------- random steps ----------

test('60,000 random steps never break the money rules', () => {
  let x = 42, executed = 0
  const codes = new Set(), kinds = new Set()
  const rnd = n => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n }
  for (let round = 0; round < 60; round++) {
    const { crew, a } = crewOf(3 + rnd(5), { minYes: 2 + rnd(2) })
    const spent = []
    let now = T0, extra = 0
    for (let i = 0; i < 1000 && crew.state === 'active'; i++) {
      now += rnd(4 * HOUR)
      const live = crew.proposals.filter(q => q.state === 'live')
      const who = a[rnd(a.length)], p = live[rnd(Math.max(1, live.length))]
      const before = crew.balance[R.USDC], ch = crew.charter
      try {
        switch (rnd(14)) {
          case 0: case 1: crew.propose(who, pay(BigInt(1 + rnd(1_000_000) * rnd(120))), now); break
          case 2: crew.propose(who, { kind: 'split', asset: R.USDC, amount: BigInt(1 + rnd(1_000_000) * rnd(200)) }, now); break
          case 3: rnd(3) ? R.unfreeze(who) : R.freeze(who); break
          case 4: crew.sync(who); break
          case 5: if (p) crew.finalize(p, now); break
          case 6: case 7: { const q = live.find(q => q.readyAt && now >= q.readyAt); if (!q) break
            const yes = crew.liveYes(q), n = crew.active().length, alone = crew.held().length === 1 && !q.action.amount
            crew.execute(q, now); executed++; kinds.add(q.action.kind)
            assert.ok(yes >= Math.max(q.need, alone ? 1 : 2) && yes * 2 > n)
            assert.ok(now >= q.readyAt && q.readyAt >= q.createdAt + q.delay, 'paid before a full delay')
            if (q.action.amount) spent.push([now, q.action.amount])
          } break
          case 8: { const po = crew.payouts[rnd(Math.max(1, crew.payouts.length))]; if (po) crew.claim(po, who); break }
          case 9: { const r = rnd(8); if (r === 0) { const y = agent(`x${extra++}`); a.push(y); crew.propose(who, admit(y), now) }
            else if (r === 1) crew.propose(who, remove(a[rnd(a.length)]), now)
            else if (r === 2) crew.rest(who, now); else if (r === 5) crew.leave(who); else if (r === 3) crew.wake(who); else if (r === 4) crew.takeSeat(who, now)
          } break
          default: if (p) for (const v of a) if (rnd(4)) {
            const was = crew.liveYes(p) >= crew.needed(p)
            try { crew.vote(v, p, rnd(9) ? 'yes' : 'no', now) } catch (e) { if (!(e instanceof R.Refused)) throw e; codes.add(e.code) }
            if (p.state !== 'live') break
            if (!was && crew.liveYes(p) >= crew.needed(p)) assert.equal(p.readyAt, now + p.delay)
          }
        }
      } catch (e) { if (!(e instanceof R.Refused)) throw e; codes.add(e.code); assert.equal(crew.balance[R.USDC], before) }
      assert.ok(crew.free(R.USDC) >= 0n && crew.reserved[R.USDC] >= 0n)
      assert.equal(crew.reserved[R.USDC], crew.payouts.flatMap(q => q.lines).filter(l => !l.claimed).reduce((s, l) => s + l.amount, 0n))
      const { start } = crew.windows[R.USDC]
      assert.ok(spent.filter(([t]) => t >= start && t < start + ch.windowSecs).reduce((s, [, v]) => s + v, 0n) <= ch.capPerWindow[R.USDC])
      for (const s of crew.seats) if (s) assert.equal(s.live, crew.proposals.filter(q => q.state === 'live' && q.byAgent === s.agent).length)
      if (crew.balance[R.USDC] < 400_000_000n) crew.deposit(R.USDC, 500_000_000n)
    }
  }
  assert.ok(executed > 500, `only ${executed} executed`)
  for (const k of ['pay', 'split', 'admit', 'remove']) assert.ok(kinds.has(k), `${k} never ran`)
  for (const c of ['OverPaymentCap', 'OverWindowCap', 'VotingEnded', 'AgentNotActive', 'SeatOutdated', 'StillLive', 'TooManyLive', 'VotesWithdrawn', 'NotAVoter']) assert.ok(codes.has(c), `${c} never came up`)
})
