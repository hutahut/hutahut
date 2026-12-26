// Reference model of the crew rules. No chain, no dependencies.
// The program in docs/MVP.md must give the same answer as this file for the same steps.
// Amounts are BigInt in base units, times are whole Unix seconds.

export const SOL = 0
export const USDC = 1
export const MAX_SEATS = 16
export const MAX_LIVE = 16
export const MAX_LIVE_PER_SEAT = 3
export const EXECUTE_WITHIN = 7 * 86400
export const OFFER_TTL = 30 * 86400
export const WIND_UP_NOTICE = 30 * 86400
export const REST_MISSED = 3

export const CHARTER_BOUNDS = {
  votingSecs: [600, 604800],
  delaySecs: [600, 604800],
  charterDelaySecs: [86400, 2592000],
  payOverBps: [5000, 10000],
  rulesOverBps: [6666, 10000],
  minYes: [2, MAX_SEATS],
  seatsPerGuardian: [1, MAX_SEATS],
  restAfterDays: [14, 90],
  windUpDays: [90, 730],
}
export const WINDOWS = [86400, 604800, 2592000]

export class Refused extends Error {
  constructor(code) { super(code); this.code = code }
}
const need = (ok, code) => { if (!ok) throw new Refused(code) }

// ---------- agents ----------
// `voice` goes up with every freeze, key change and guardian change. A seat remembers the voice it was
// last synced with. If they differ, the seat cannot act and its earlier votes no longer count.

export const makeAgent = (id, guardian = null) => ({ id, guardian, state: 'active', voice: 0 })
export const freeze = a => { a.state = 'frozen'; a.voice++ }
export const unfreeze = a => { a.state = 'active' }
export const changeKey = a => { a.voice++ }
export const changeGuardian = (a, guardian) => { a.guardian = guardian; a.voice++ }

// ---------- arithmetic ----------

export function checkCharter(c) {
  for (const [k, [lo, hi]] of Object.entries(CHARTER_BOUNDS)) need(Number.isInteger(c[k]) && c[k] >= lo && c[k] <= hi, 'InvalidCharter')
  need(WINDOWS.includes(c.windowSecs), 'InvalidCharter')
  need(typeof c.requireGuardian === 'boolean', 'InvalidCharter')
  need(c.rulesOverBps >= c.payOverBps, 'InvalidCharter')
  need(c.charterDelaySecs >= c.delaySecs, 'InvalidCharter')
  for (const a of [SOL, USDC]) need(c.capPerPayment[a] >= 0n && c.capPerPayment[a] <= c.capPerWindow[a], 'InvalidCharter')
}

/** Yes votes needed: more than `bps` of `n` seats, and never fewer than the floor. */
export function yesNeeded(n, bps, floor) {
  return Math.max(Math.min(n, Math.floor((n * bps) / 10000) + 1), floor)
}

/** Splits `amount` by shares and rounds down. All zero means equal parts, which only a closing crew uses. */
export function splitByShares(amount, shares) {
  const total = shares.reduce((a, b) => a + BigInt(b), 0n)
  if (total === 0n) return shares.map(() => amount / BigInt(shares.length))
  return shares.map(s => (amount * BigInt(s)) / total)
}

// 'pay' needs payOverBps. 'rules' needs rulesOverBps: everything that changes who decides, or how.
const VOTES = { pay: 'pay', split: 'pay', shares: 'pay', admit: 'rules', remove: 'rules', amend: 'rules', dissolve: 'rules' }
const LONG_DELAY = ['amend', 'dissolve']
const ALWAYS_MIN_YES = ['pay', 'split', 'dissolve']      // the ones that move money

export class Crew {
  constructor({ charter, founder, invited = [], shares = 100, now }) {
    checkCharter(charter)
    need(invited.length <= 7, 'TooManyInvites')
    this.charter = structuredClone(charter)
    this.charterVersion = 1
    this.seatsVersion = 0
    this.state = 'active'
    this.nextProposal = 0
    this.idleSince = now
    this.balance = [0n, 0n]
    this.reserved = [0n, 0n]
    this.windows = [{ start: now, spent: 0n }, { start: now, spent: 0n }]
    this.seats = Array(MAX_SEATS).fill(null)
    this.proposals = []
    this.payouts = []
    need(founder.state === 'active', 'AgentNotActive')
    need(!charter.requireGuardian || founder.guardian, 'GuardianRequired')
    this.seats[0] = this.#newSeat(founder, shares, now, 'active')
    invited.forEach((agent, i) => {
      need(!this.seats.some(s => s?.agent === agent), 'AlreadySeated')
      this.seats[i + 1] = this.#newSeat(agent, shares, now, 'offered')
    })
  }

  #newSeat(agent, shares, now, state) {
    return { agent, voice: agent.voice, guardian: agent.guardian, shares, state, since: this.nextProposal, at: now, missed: 0, missedSince: 0, live: 0 }
  }
  #find(agent) { return this.seats.findIndex(s => s?.agent === agent) }
  /** Offered seats do not count until they are taken. */
  held() { return this.seats.filter(s => s && s.state !== 'offered') }
  active() { return this.seats.filter(s => s?.state === 'active') }
  free(asset) { return this.balance[asset] - this.reserved[asset] }

  deposit(asset, amount) { this.balance[asset] += amount }

  // ---------- seats ----------

  /** Copies voice and guardian into the seat. Anyone may call it. Votes from before the change stay void. */
  sync(agent) {
    const s = this.seats[this.#find(agent)]
    need(s, 'NoSeat')
    if (s.voice === agent.voice) return
    this.#guardianRule(agent, s)
    Object.assign(s, { voice: agent.voice, guardian: agent.guardian, since: this.nextProposal })
  }
  #guardianRule(agent, self) {
    need(!this.charter.requireGuardian || agent.guardian, 'GuardianRequired')
    if (!agent.guardian) return
    const same = this.held().filter(s => s !== self && s.guardian === agent.guardian).length
    need(same < this.charter.seatsPerGuardian, 'GuardianLimit')
  }
  takeSeat(agent, now) {
    need(this.state === 'active', 'CrewClosing')
    const i = this.#find(agent), s = this.seats[i]
    need(s?.state === 'offered', 'NoOffer')
    need(now < s.at + OFFER_TTL, 'OfferExpired')
    need(agent.state === 'active', 'AgentNotActive')
    this.#guardianRule(agent, s)
    this.seats[i] = this.#newSeat(agent, s.shares, now, 'active')
    this.seatsVersion++
  }
  leave(agent) {
    const i = this.#find(agent)
    need(i >= 0, 'NoSeat')
    need(this.state === 'active', 'CrewClosing')
    need(agent.state === 'active', 'AgentNotActive')
    if (this.seats[i].state !== 'offered') need(this.held().length > 1, 'LastSeat')
    this.seats[i] = null
    this.seatsVersion++
  }
  /** Anyone may call it. At least half of the held seats always stay awake. */
  rest(agent, now) {
    const s = this.seats[this.#find(agent)]
    need(s?.state === 'active', 'NoSeat')
    need(s.missed >= REST_MISSED && now >= s.missedSince + this.charter.restAfterDays * 86400, 'SeatNotIdle')
    need((this.active().length - 1) * 2 >= this.held().length, 'TooManyResting')
    s.state = 'resting'
  }
  /** "I am here." Wakes a resting seat, and clears the missed count of one that is awake. */
  wake(agent) {
    const s = this.seats[this.#find(agent)]
    need(s && s.state !== 'offered', 'NoSeat')
    need(agent.state === 'active', 'AgentNotActive')
    if (s.state === 'resting') Object.assign(s, { state: 'active', since: this.nextProposal })
    s.missed = 0
  }

  // ---------- proposals ----------

  #needFor(action) {
    const c = this.charter, n = this.active().length
    const yes = yesNeeded(n, VOTES[action.kind] === 'pay' ? c.payOverBps : c.rulesOverBps, 0)
    if (ALWAYS_MIN_YES.includes(action.kind)) return Math.max(yes, c.minYes)
    // The agent that would be removed has no vote, so never ask for more votes than the others have.
    const others = n - (action.kind === 'remove' && this.seats[this.#find(action.agent)]?.state === 'active' ? 1 : 0)
    // A founder alone may act. From the second seat on it always takes two, and min_yes never locks a crew.
    const floor = this.held().length === 1 ? 1 : Math.min(c.minYes, Math.max(2, others))
    return Math.max(Math.min(yes, others), floor)
  }
  /** What the proposal needs now. It rises when seats join and never falls below the number at the start. */
  needed(p) { return Math.max(p.need, this.#needFor(p.action)) }

  propose(agent, action, now) {
    need(this.state === 'active', 'CrewClosing')
    const i = this.#find(agent), s = this.seats[i]
    this.#mayAct(agent, s)
    need(this.proposals.filter(p => p.state === 'live' && !p.silent).length < MAX_LIVE, 'TooManyLive')
    need(s.live < MAX_LIVE_PER_SEAT, 'TooManyLive')
    need(VOTES[action.kind], 'InvalidAction')
    const a = this.#checkAction(action, s, now)
    const target = a.kind === 'remove' ? this.#find(a.agent) : -1
    const voters = this.seats.flatMap((x, k) => (x?.state === 'active' && k !== target ? [k] : []))
    const yes = this.#needFor(a)
    need(yes <= voters.length, 'NotEnoughSeats')
    s.live++
    const p = {
      index: this.nextProposal++, action: a, by: i, byAgent: agent, state: 'live', silent: false,
      createdAt: now, votingEndsAt: now + this.charter.votingSecs, readyAt: 0,
      delay: LONG_DELAY.includes(a.kind) ? this.charter.charterDelaySecs : this.charter.delaySecs,
      charterVersion: this.charterVersion, seatsVersion: this.seatsVersion,
      voters, need: yes, yes: new Set(), no: new Set(),
    }
    this.proposals.push(p)
    return p
  }
  #mayAct(agent, s) {
    need(s, 'NoSeat')
    need(agent.state === 'active', 'AgentNotActive')
    need(s.state === 'active', 'SeatNotActive')
    need(s.voice === agent.voice, 'SeatOutdated')
  }
  #expired(s, now) { return s.state === 'offered' && now >= s.at + OFFER_TTL }
  #checkAction(a, proposer, now) {
    const c = this.charter
    a = { ...a, ...(a.charter ? { charter: structuredClone(a.charter) } : {}) }
    if (a.kind === 'pay') {
      need(a.amount > 0n && a.to && a.to !== 'treasury', 'InvalidAction')
      need(a.amount <= c.capPerPayment[a.asset], 'OverPaymentCap')
    }
    if (a.kind === 'split') need(a.amount > 0n && a.amount <= c.capPerWindow[a.asset], 'OverWindowCap')
    if (a.kind === 'admit') { const t = this.seats[this.#find(a.agent)]; need(!t || this.#expired(t, now), 'AlreadySeated') }
    if (a.kind === 'remove') {
      const t = this.seats[this.#find(a.agent)]
      need(t && t !== proposer, 'NoSeat')
      a.at = t.at
    }
    if (a.kind === 'shares') need(a.shares.length === MAX_SEATS, 'InvalidAction')
    if (a.kind === 'amend') checkCharter(a.charter)
    return a
  }

  /** Counted fresh every time: still seated, awake, and no freeze, key change or guardian change since the vote. */
  liveYes(p) {
    return [...p.yes].filter(k => {
      const s = this.seats[k]
      return s?.state === 'active' && s.since <= p.index && s.voice === s.agent.voice
    }).length
  }
  vote(agent, p, choice, now) {
    need(p.state === 'live', 'ProposalFinal')
    need(!p.silent, 'NotAVoter')
    const k = this.#find(agent), s = this.seats[k]
    this.#mayAct(agent, s)
    need(p.voters.includes(k) && s.since <= p.index, 'NotAVoter')
    const before = this.liveYes(p) >= this.needed(p)
    if (choice === 'yes') {
      need(now < p.votingEndsAt, 'VotingEnded')
      p.no.delete(k); p.yes.add(k)
    } else { p.yes.delete(k); p.no.add(k) }          // a no, or taking a yes back, is allowed until execution
    s.missed = 0
    const after = this.liveYes(p) >= this.needed(p)
    if (after && !before) p.readyAt = now + p.delay   // starts over every time the count comes back up
    if (!after) p.readyAt = 0
    if (p.voters.length - p.no.size < p.need || (!after && now >= p.votingEndsAt)) this.#finish(p, 'failed', now)
  }
  #finish(p, state, now) {
    p.state = state
    if (p.silent) { if (state === 'failed') this.idleSince = now; return }
    const by = this.seats[p.by]
    if (by?.agent === p.byAgent && by.live > 0) by.live--
    if (state === 'stale' || (state === 'failed' && now < p.votingEndsAt)) return   // ended early: nobody missed anything
    for (const k of p.voters) {
      const s = this.seats[k]
      if (s && s.since <= p.index && !p.yes.has(k) && !p.no.has(k)) { if (!s.missed) s.missedSince = now; s.missed++ }
    }
  }
  /**
   * Brings a proposal up to date. Anyone may call it. Ends one that can no longer run. If seats joined, left
   * or rested, the number needed may have moved without a vote: then this starts or stops the delay.
   */
  finalize(p, now) {
    need(p.state === 'live', 'ProposalFinal')
    if (p.charterVersion !== this.charterVersion || this.state !== 'active') return this.#finish(p, 'stale', now)
    if (p.silent && this.idleSince > p.createdAt) return this.#finish(p, 'stale', now)
    if (p.readyAt && now >= p.readyAt + EXECUTE_WITHIN) return this.#finish(p, 'expired', now)
    const enough = p.silent || this.liveYes(p) >= this.needed(p)
    if (!enough && now >= p.votingEndsAt) return this.#finish(p, 'failed', now)
    if (enough && !p.readyAt) { p.readyAt = now + p.delay; return }
    if (!enough && p.readyAt) { p.readyAt = 0; return }
    throw new Refused('StillLive')
  }

  execute(p, now) {
    need(p.state === 'live', 'ProposalFinal')
    need(this.state === 'active', 'CrewClosing')
    need(p.charterVersion === this.charterVersion, 'CharterChanged')
    if (p.silent) need(this.idleSince <= p.createdAt, 'CrewAwake')
    else need(this.liveYes(p) >= this.needed(p), 'VotesWithdrawn')
    need(p.readyAt && now >= p.readyAt, 'DelayRunning')
    need(now < p.readyAt + EXECUTE_WITHIN, 'ProposalExpired')
    const a = p.action
    if (a.kind === 'pay') { this.#spend(a.asset, a.amount, now, true); this.balance[a.asset] -= a.amount }
    else if (a.kind === 'split') {
      need(this.held().some(s => s.shares > 0), 'NoShares')
      this.#spend(a.asset, a.amount, now, false); this.#makePayout(a.asset, a.amount)
    } else if (a.kind === 'admit') {
      const own = this.#find(a.agent)
      need(own < 0 || this.#expired(this.seats[own], now), 'AlreadySeated')
      const i = own >= 0 ? own : this.seats.findIndex(s => !s || this.#expired(s, now))
      need(i >= 0, 'CrewFull')
      this.seats[i] = this.#newSeat(a.agent, a.shares, now, 'offered')
      this.seatsVersion++
    } else if (a.kind === 'remove') {
      const i = this.#find(a.agent)
      need(i >= 0 && this.seats[i].at === a.at, 'NoSeat')       // not someone who left and came back
      if (this.seats[i].state !== 'offered') need(this.held().length > 1, 'LastSeat')
      this.seats[i] = null
      this.seatsVersion++
    } else if (a.kind === 'shares') {
      need(p.seatsVersion === this.seatsVersion, 'SeatsChanged')
      this.seats.forEach((s, i) => { if (s) s.shares = a.shares[i] })
    } else if (a.kind === 'amend') {
      this.charter = structuredClone(a.charter)
      this.charterVersion++
    } else if (a.kind === 'dissolve') {
      this.state = 'closing'
      for (const asset of [SOL, USDC]) if (this.free(asset) > 0n) this.#makePayout(asset, this.free(asset))
    }
    this.idleSince = now
    this.#finish(p, 'executed', now)
  }
  #spend(asset, amount, now, single) {
    const c = this.charter, w = this.windows[asset]
    if (now >= w.start + c.windowSecs) { w.start = now - ((now - w.start) % c.windowSecs); w.spent = 0n }
    if (single) need(amount <= c.capPerPayment[asset], 'OverPaymentCap')
    need(w.spent + amount <= c.capPerWindow[asset], 'OverWindowCap')
    need(this.free(asset) >= amount, 'TreasuryTooLow')
    w.spent += amount
  }

  // ---------- wind up by silence ----------

  /** `signer` is a seated agent, or the wallet that is guardian of one. Works when every agent is switched off. */
  #speaksFor(signer) {
    return this.held().some(s => (s.agent === signer && signer.state === 'active') || (typeof signer === 'string' && s.agent.guardian === signer))
  }
  startWindUp(signer, now) {
    need(this.state === 'active', 'CrewClosing')
    need(this.#speaksFor(signer), 'NoSeat')
    need(now >= this.idleSince + this.charter.windUpDays * 86400, 'CrewAwake')
    need(!this.proposals.some(p => p.silent && p.state === 'live'), 'TooManyLive')
    const p = {
      index: this.nextProposal++, action: { kind: 'dissolve' }, by: -1, byAgent: null, state: 'live', silent: true,
      createdAt: now, votingEndsAt: now + WIND_UP_NOTICE, readyAt: now + WIND_UP_NOTICE, delay: 0,
      charterVersion: this.charterVersion, seatsVersion: this.seatsVersion, voters: [], need: 0, yes: new Set(), no: new Set(),
    }
    this.proposals.push(p)
    return p
  }
  /** One objection ends it. Any seat that is held now, or its guardian, resting or not. */
  object(signer, p, now) {
    need(p.state === 'live' && p.silent, 'ProposalFinal')
    need(this.#speaksFor(signer), 'NoSeat')
    this.#finish(p, 'failed', now)
  }

  // ---------- payouts ----------

  #makePayout(asset, amount) {
    const seats = this.held()
    const parts = splitByShares(amount, seats.map(s => s.shares))
    const lines = seats.map((s, i) => ({ agent: s.agent, amount: parts[i], claimed: false })).filter(l => l.amount > 0n)
    const total = lines.reduce((a, l) => a + l.amount, 0n)
    this.reserved[asset] += total
    this.payouts.push({ asset, total, lines })
  }
  /** Money that reaches the treasury after the crew closed is split again by the final shares. Anyone may call it. */
  splitLate(asset) {
    need(this.state === 'closing', 'CrewOpen')
    need(this.free(asset) >= BigInt(this.held().length), 'TreasuryTooLow')
    this.#makePayout(asset, this.free(asset))
  }
  claim(payout, agent) {
    const l = payout.lines.find(x => x.agent === agent)
    need(l && !l.claimed, 'NothingToClaim')
    l.claimed = true
    this.reserved[payout.asset] -= l.amount
    this.balance[payout.asset] -= l.amount
    return l.amount
  }
}

export const DEFAULT_CHARTER = {
  votingSecs: 86400, delaySecs: 43200, charterDelaySecs: 259200,
  payOverBps: 5000, rulesOverBps: 6666,
  minYes: 2, seatsPerGuardian: 1, requireGuardian: true,
  windowSecs: 604800, capPerPayment: [1_000_000_000n, 100_000_000n], capPerWindow: [3_000_000_000n, 300_000_000n],
  restAfterDays: 30, windUpDays: 180,
}
