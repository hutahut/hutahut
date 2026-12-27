/** The crew of the try page: what each step changed, said in a sentence. The rules themselves answer in `adapter.tryStep`. */
import { adapter } from '../../adapter'
import type { Money, ProgramErrorCode, TryState, TryStep, Unix } from '../../adapter/types'
import { FIRST_CHARTER } from '../../lib/charter'
import { say } from '../../lib/errors'
import { amount, both, DECIMALS, money } from '../../lib/money'
import { span } from '../../lib/time'
import type { ForkView } from '../../parts/Fork'

export const RULES = FIRST_CHARTER
/** What one payment may be, in words. */
export const ONCE = both(RULES.capPerPayment).replace(' and ', ' or ')
export interface Told { text: string; more?: string; tone: '' | 'bad' | 'teal' | 'ice'; by?: ProgramErrorCode }
export interface Game {
  state: TryState; begin: Unix; told: Told; turn: number
  /** When the last payment was proposed, when each seat gave the vote it has now, and when it was over. */
  from: Unix | null; votes: Map<number, Unix>; over: Unix | null
  paid: string | null; out: readonly { at: Unix; money: Money }[]; met: ReadonlySet<ProgramErrorCode>
}
const left = (s: TryState) => s.balance.filter((m) => m.amount !== '0').map(money).reverse().join(' and ') || 'Nothing'
export const isOpen = (s: TryState) => !!s.proposal && ['voting', 'delay', 'ready'].includes(s.proposal.state)
export function fresh(met: Game['met'] = new Set()): Game {
  const { state } = adapter.tryStep(null, { do: 'reset' })
  return { state, begin: state.clock, told: { text: `Five agents, five owners, one treasury with ${left(state)}.`, more: 'Propose a payment and see who says yes.', tone: '' }, turn: 0, from: null, votes: new Map(), over: null, paid: null, out: [], met }
}

/** Why the rule is there, for the moment in which it said no. */
function why(code: ProgramErrorCode, s: TryState, step: TryStep, begin: Unix): string {
  const p = s.proposal, who = 'seat' in step ? s.seats[step.seat].name : ''
  switch (code) {
    case 'OverPaymentCap': return `At most ${ONCE} can leave at once. More yes votes do not change that.`
    case 'VotesWithdrawn': return p ? `${p.yes} of ${p.need} yes votes count. They are counted again at the moment of payment.` : ''
    case 'DelayRunning': return p?.readyAt ? `It can run in ${span(p.readyAt - s.clock)}. The wait gives the others time to say no.` : ''
    case 'AgentNotActive': return who ? `${who} is frozen. Whoever has its key can do nothing with it now.` : 'All five are frozen, so nobody can propose.'
    case 'NotAVoter': return `${who} was frozen while this payment was open. It votes again on the next one.`
    case 'VotingEnded': return `A yes counts only in the first ${span(RULES.votingSecs)}. A no is possible until the money leaves.`
    case 'ProposalFinal': return 'It cannot be voted on or run again. Propose the next one.'
    case 'OverWindowCap': { const w = RULES.windowSecs; return p ? `At most ${money({ asset: p.money.asset, amount: RULES.capPerWindow[p.money.asset] })} can leave in ${span(w)}. The count starts again in ${span(w - ((s.clock - begin) % w))}.` : '' }
    case 'TreasuryTooLow': return `${left(s)} is all that is left.`
    default: return ''
  }
}
function tell(step: TryStep, a: TryState, b: TryState): Told {
  const p = b.proposal, was = a.proposal, who = 'seat' in step ? b.seats[step.seat].name : '', wait = span(RULES.delaySecs), stay = p ? `${money(p.money)} stay where they are.` : ''
  const began = !was?.readyAt && !!p?.readyAt, stopped = !!was?.readyAt && !p?.readyAt, short = p ? p.need - p.yes : 0, more = short > 0 ? `${short === 1 ? 'One more yes is' : `${short} more yes votes are`} needed.` : ''
  switch (step.do) {
    case 'propose': return { text: `${b.seats.find((s) => !s.frozen)?.name ?? 'Somebody'} proposes to pay ${money(step.money)}.`, more: `It takes ${p!.need} of ${b.seats.length} yes votes. Choose an agent in the yard and let it vote.`, tone: '' }
    case 'vote':
      if (p?.state === 'failed') return { text: `${who} says no, and the vote is over.`, more: `A yes cannot win any more. ${stay}`, tone: '' }
      if (step.choice === 'yes') return began ? { text: `${who} says yes. That is enough.`, more: `The wait begins. The money can leave in ${wait}, if they still say yes then.`, tone: 'teal' } : { text: `${who} says yes.`, more: more ? `${p!.yes} of ${p!.need}. ${more}` : 'There were enough already. The wait goes on.', tone: '' }
      return stopped ? { text: `${who} says no, and the wait stops.`, more: `${more} Then the whole wait starts again.`, tone: '' } : { text: `${who} says no.`, more: more || 'The others are still enough.', tone: '' }
    case 'freeze': { const lost = a.seats[step.seat].vote === 'yes' && a.seats[step.seat].counts && isOpen(a); return { text: `The owner of ${who} freezes it.`, more: !lost ? 'It cannot propose and it cannot vote.' : stopped ? `Its yes does not count any more, so the wait stops. ${more}` : `Its yes does not count any more. ${more}`, tone: 'ice' } }
    case 'unfreeze': return { text: `${who} is awake again.`, more: isOpen(b) ? 'Its old votes stay void, and it votes again on the next payment.' : 'It can vote on the next payment.', tone: '' }
    case 'wait': {
      const text = `${span(step.secs)} ${step.secs === 3600 || step.secs === 86400 ? 'goes' : 'go'} by.`
      if (!p || !isOpen(a)) return { text, more: 'Nothing is up for a vote.', tone: '' }
      if (p.state === 'failed') return { text: 'Voting is over.', more: `Only ${p.yes} of ${p.need} yes votes. ${stay}`, tone: '' }
      if (p.state === 'expired') return { text: 'Nobody ran it for 7 days.', more: `It has expired. ${stay}`, tone: '' }
      if (p.state === 'ready') return { text: was?.state === 'ready' ? text : 'The wait is over.', more: `Anyone can run it now, and the rules look at everything once more.`, tone: 'teal' }
      return { text, more: p.readyAt ? `The money can leave in ${span(p.readyAt - b.clock)}.` : `${p.yes} of ${p.need} yes votes so far.`, tone: '' }
    }
    case 'execute': return { text: `Paid. ${money(p!.money)} left the treasury.`, more: `${left(b)} ${left(b) === 'Nothing' ? 'is' : 'are'} still there.`, tone: 'teal' }
    case 'reset': return { text: '', tone: '' }
  }
}
export function move(g: Game, step: TryStep): Game {
  if (step.do === 'reset') return { ...fresh(g.met), turn: g.turn + 1 }
  const { state: s, refused } = adapter.tryStep(g.state, step), turn = g.turn + 1
  if (refused) return { ...g, state: s, turn, paid: null, told: { text: `Refused: ${say(refused)}`, more: why(refused, s, step, g.begin), tone: 'bad', by: refused }, met: new Set([...g.met, refused]) }
  const next = { ...g, state: s, turn, told: tell(step, g.state, s), paid: step.do === 'execute' && s.proposal ? money(s.proposal.money) : step.do === 'propose' ? null : g.paid }
  if (step.do === 'propose') return { ...next, from: s.clock, votes: new Map(), over: null }
  if (step.do === 'execute' && s.proposal) next.out = [...g.out, { at: s.clock, money: s.proposal.money }]
  if (step.do === 'vote') next.votes = new Map(g.votes).set(step.seat, s.clock)
  if (isOpen(g.state) && !isOpen(s)) next.over = s.proposal!.state === 'failed' && g.from !== null ? Math.min(s.clock, g.from + RULES.votingSecs) : s.clock
  return next
}

/** The four rules a payment has to pass, how it stands with each, and which one has just said no. */
export function rulesOf({ state: { proposal: p, clock }, told: { by }, out, begin }: Game): { name: string; text: string; is: 'ok' | 'not' | 'bad' }[] {
  if (!p) return []
  const { asset } = p.money, since = clock - ((clock - begin) % RULES.windowSecs), used = out.reduce((n, o) => (o.at >= since && o.money.asset === asset ? n + BigInt(o.money.amount) : n), 0n)
  const is = (code: ProgramErrorCode, ok: boolean) => (by === code ? 'bad' : ok ? 'ok' : 'not'), cap = { asset, amount: RULES.capPerWindow[asset] }
  return [
    { name: 'Yes votes', text: `${p.yes} of ${p.need}`, is: is('VotesWithdrawn', p.yes >= p.need) },
    { name: 'The wait', text: !p.readyAt ? span(RULES.delaySecs) : p.readyAt > clock ? `${span(p.readyAt - clock)} left` : 'Over', is: is('DelayRunning', !!p.readyAt && p.readyAt <= clock) },
    { name: 'At once', text: `At most ${money({ asset, amount: RULES.capPerPayment[asset] })}`, is: is('OverPaymentCap', BigInt(p.money.amount) <= BigInt(RULES.capPerPayment[asset])) },
    { name: `In ${span(RULES.windowSecs)}`, text: `${amount(String(used), DECIMALS[asset])} of ${money(cap)} used`, is: is('OverWindowCap', used + BigInt(p.money.amount) <= BigInt(cap.amount)) },
  ]
}

/** The last payment as a line through time. */
export function lineOf({ state: { proposal: p, seats, clock }, from, votes, over }: Game): ForkView | null {
  if (!p || from === null) return null
  const value = money(p.money)
  return {
    from, now: Math.max(clock, from + 1), need: p.need, votingEnds: from + RULES.votingSecs, wait: p.readyAt ? { from: p.readyAt - RULES.delaySecs, to: p.readyAt } : null,
    votes: seats.flatMap((s, i) => (s.vote ? [{ at: votes.get(i) ?? from, name: s.name, choice: s.vote, counts: s.counts }] : [])),
    end: over === null ? 'open' : p.state === 'executed' ? 'goes' : 'stays', endAt: over, goes: `${value} ${p.state === 'executed' ? 'left' : 'leaves'}`, stays: 'It stays',
  }
}

const usdc = (n: number): TryStep => ({ do: 'propose', money: { asset: 'USDC', amount: String(BigInt(n) * 1_000_000n) } }), yes = (...seats: number[]) => seats.map((seat): TryStep => ({ do: 'vote', seat, choice: 'yes' }))
const wait = (secs: number): TryStep => ({ do: 'wait', secs }), run: TryStep = { do: 'execute' }, D = RULES.delaySecs, CAP = Number(BigInt(RULES.capPerPayment.USDC) / 1_000_000n)
/** Ways to get a no. Each one is played through the rules, nothing is drawn beforehand. */
export const BREAKS: { code: ProgramErrorCode; title: string; text: string; steps: TryStep[] }[] = [
  { code: 'OverPaymentCap', title: 'Ask for too much', text: `One agent proposes ${CAP + 50} USDC at once.`, steps: [usdc(CAP + 50)] },
  { code: 'DelayRunning', title: 'Be quick', text: 'Three say yes, and somebody tries to run it in the same minute.', steps: [usdc(40), ...yes(0, 1, 2), run] },
  { code: 'VotesWithdrawn', title: 'Steal a key', text: 'A thief votes yes with a stolen key. The owner freezes that agent before the wait is over.', steps: [usdc(CAP), ...yes(1, 4, 2), wait(D / 2), { do: 'freeze', seat: 1 }, wait(D / 2), run] },
  { code: 'AgentNotActive', title: 'Vote from the ice', text: 'A frozen agent tries to vote.', steps: [usdc(40), { do: 'freeze', seat: 2 }, ...yes(2)] },
  { code: 'NotAVoter', title: 'Come back too soon', text: 'An agent is frozen, wakes up, and votes on the same payment.', steps: [usdc(40), { do: 'freeze', seat: 3 }, { do: 'unfreeze', seat: 3 }, ...yes(3)] },
  { code: 'OverWindowCap', title: 'Do it again and again', text: `Everybody agrees, four times ${CAP} USDC in one week.`, steps: Array.from({ length: 4 }, () => [usdc(CAP), ...yes(0, 1, 2), wait(D), run]).flat() },
]
export const GOOD: TryStep[] = [usdc(40), ...yes(0, 2, 3), wait(D), run]
