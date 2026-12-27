/** The try page: a crew of five in the browser, on the rules of docs/reference/rules.mjs. No chain is asked. */
import type { Adapter, ProposalState, TryState, TryStep } from '../adapter/types'
import { ASSETS, Crew, DEFAULT_CHARTER, EXECUTE_WITHIN, assetIndex, freeze, makeAgent, refusal, unfreeze, type ModelProposal } from '../rules'

export const TRY_NAMES = ['ferro', 'oda', 'lumen', 'ines', 'pell'], TRY_START = 1_798_300_800
const START_MONEY: [bigint, bigint] = [4_000_000_000n, 500_000_000n]
/** The steps that led to a state. A state is played again from the start, so an old one can always be continued. */
const past = new WeakMap<TryState, TryStep[]>()

export const stateOf = (p: ModelProposal, now: number, charterVersion: number): ProposalState => {
  if (p.state !== 'live') return p.state
  if (p.charterVersion !== charterVersion) return 'stale'
  if (p.readyAt) return now >= p.readyAt + EXECUTE_WITHIN ? 'expired' : now >= p.readyAt ? 'ready' : 'delay'
  return now >= p.votingEndsAt ? 'failed' : 'voting'
}
function play(steps: TryStep[]) {
  let clock = TRY_START, refused: ReturnType<typeof refusal> = null
  const agents = TRY_NAMES.map((n) => makeAgent(n, `guardian of ${n}`)), crew = new Crew({ charter: DEFAULT_CHARTER, founder: agents[0], invited: agents.slice(1), now: clock })
  agents.slice(1).forEach((a) => crew.takeSeat(a, clock))
  START_MONEY.forEach((m, i) => crew.deposit(i as 0 | 1, m))
  /** The service does this after every change: it starts, stops or ends what moved without a vote. */
  const tidy = () => { const p = crew.proposals.at(-1); if (p?.state === 'live') refusal(() => crew.finalize(p, clock)) }
  for (const s of steps) {
    const p = crew.proposals.at(-1)
    refused = refusal(() => {
      if (s.do === 'propose') crew.propose(agents.find((a) => a.state === 'active') ?? agents[0], { kind: 'pay', asset: assetIndex(s.money.asset), amount: BigInt(s.money.amount), to: 'payee' }, clock)
      if (s.do === 'vote' && p) crew.vote(agents[s.seat], p, s.choice, clock)
      if (s.do === 'freeze') { freeze(agents[s.seat]); tidy() }
      if (s.do === 'unfreeze') { unfreeze(agents[s.seat]); crew.sync(agents[s.seat]) }
      if (s.do === 'wait') { clock += s.secs; tidy() }
      if (s.do === 'execute' && p) crew.execute(p, clock)
    })
  }
  const p = crew.proposals.at(-1), a = p?.action
  const counts = (k: number) => { const seat = crew.seats[k]!; return !!p && (p.no.has(k) || (p.yes.has(k) && seat.since <= p.index && seat.voice === seat.agent.voice)) }
  const state: TryState = {
    seats: agents.map((x, k) => ({ name: x.id, frozen: x.state === 'frozen', vote: p?.yes.has(k) ? 'yes' : p?.no.has(k) ? 'no' : null, counts: counts(k) })),
    clock, balance: ASSETS.map((asset, i) => ({ asset, amount: String(crew.balance[i]) })),
    proposal: p && a?.kind === 'pay' ? { kind: 'pay', money: { asset: ASSETS[a.asset], amount: String(a.amount) }, need: crew.needed(p), yes: crew.liveYes(p), readyAt: p.readyAt || null, state: stateOf(p, clock, crew.charterVersion) } : null,
  }
  return { state, refused }
}
export const tryStep: Adapter<never>['tryStep'] = (from, step) => {
  const steps = step.do === 'reset' ? [] : [...((from && past.get(from)) ?? []), step], { state, refused } = play(steps)
  /* A refused step changes nothing, so it is not played again. */
  past.set(state, refused ? steps.slice(0, -1) : steps)
  return { state, refused, source: 'browser' }
}
