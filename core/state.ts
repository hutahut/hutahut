/** What the accounts of a crew mean at a moment: the counting of docs/MVP.md, section 5.3 and 5.4, on what was read from the chain. Checked beside the model in test/beside.ts. */
import { DAY, EXECUTE_WITHIN, OFFER_TTL, type ChainAction, type CrewAccount, type Kind, type ProposalAccount, type SeatData } from './chain.ts'
import type { ProgramError } from './errors.ts'

export const yesNeeded = (n: number, bps: number, floor: number) => Math.max(Math.min(n, Math.floor((n * bps) / 10000) + 1), floor)
export const awake = (c: CrewAccount) => c.seats.filter((s) => s.state === 'active').length
export const held = (c: CrewAccount) => c.seats.filter((s) => s.state !== 'offered')
export const seatOf = (c: CrewAccount, agent: string) => c.seats.find((s) => s.agent === agent) ?? null
export const offerIsOver = (s: SeatData, now: number) => s.state === 'offered' && now >= s.at + OFFER_TTL
const PAYS: Kind[] = ['pay', 'split', 'shares'], MOVES: Kind[] = ['pay', 'split', 'dissolve']

export function needFor(c: CrewAccount, kind: Kind, target: string | null): number {
  const n = awake(c), yes = yesNeeded(n, PAYS.includes(kind) ? c.charter.payOverBps : c.charter.rulesOverBps, 0)
  if (MOVES.includes(kind)) return Math.max(yes, c.charter.minYes)
  const others = Math.max(0, n - (kind === 'remove' && target && seatOf(c, target)?.state === 'active' ? 1 : 0)), floor = held(c).length === 1 ? 1 : Math.min(c.charter.minYes, Math.max(2, others))
  return Math.max(Math.min(yes, others), floor)
}
const targetOf = (a: ChainAction) => (a.kind === 'remove' ? a.agent : null)
export const needed = (c: CrewAccount, p: ProposalAccount) => Math.max(p.need, needFor(c, p.action.kind, targetOf(p.action)))

/** The `voice` that an agent's record holds now, or null when it is not known. */
export type VoiceOf = (agent: string) => number | null
/** Seat numbers whose yes counts right now. */
export const liveYes = (c: CrewAccount, p: ProposalAccount, voice: VoiceOf) => c.seats.filter((s) => p.yes.includes(s.number) && s.state === 'active' && s.since <= p.index && voice(s.agent) === s.voice).map((s) => s.number)

export type State = 'voting' | 'delay' | 'ready' | 'executed' | 'failed' | 'stale' | 'expired'
/** `voting`, `delay` and `ready` can still run. A proposal whose account still says live can be over already, until somebody calls `finalize`. */
export function stateOf(c: CrewAccount, p: ProposalAccount, voice: VoiceOf, now: number): State {
  if (p.state !== 'live') return p.state
  if (p.charterVersion !== c.charterVersion || c.state !== 'active' || (p.silent && c.idleSince > p.createdAt)) return 'stale'
  if (p.readyAt && now >= p.readyAt + EXECUTE_WITHIN) return 'expired'
  if (!p.silent && now >= p.votingEndsAt && liveYes(c, p, voice).length < needed(c, p)) return 'failed'
  return !p.readyAt ? 'voting' : now >= p.readyAt ? 'ready' : 'delay'
}
export const isOver = (s: State) => s !== 'voting' && s !== 'delay' && s !== 'ready'
/** Would `finalize` do anything now? */
export function wantsFinalize(c: CrewAccount, p: ProposalAccount, voice: VoiceOf, now: number): boolean {
  if (p.state !== 'live') return false
  if (isOver(stateOf(c, p, voice, now))) return true
  return !p.silent && liveYes(c, p, voice).length >= needed(c, p) !== !!p.readyAt
}

export interface Window { spent: bigint; left: bigint; endsAt: number }
export function windowOf(c: CrewAccount, asset: 0 | 1, now: number): Window {
  const w = c.window[asset], size = c.charter.windowSecs, over = now >= w.start + size, start = over ? now - ((now - w.start) % size) : w.start, spent = over ? 0n : w.spent, most = c.charter.capPerWindow[asset]
  return { spent, left: most > spent ? most - spent : 0n, endsAt: start + size }
}
/** Why running it would be refused now, in the order in which the program asks. `free` is what the treasury holds and has not set aside. Null: it runs. */
export function blockedBy(c: CrewAccount, p: ProposalAccount, voice: VoiceOf, free: [bigint, bigint], now: number): ProgramError | null {
  const a = p.action
  if (p.state !== 'live') return 'ProposalFinal'
  if (c.state !== 'active') return 'CrewClosing'
  if (p.charterVersion !== c.charterVersion) return 'CharterChanged'
  if (p.silent ? c.idleSince > p.createdAt : liveYes(c, p, voice).length < needed(c, p)) return p.silent ? 'CrewAwake' : 'VotesWithdrawn'
  if (!p.readyAt || now < p.readyAt) return 'DelayRunning'
  if (now >= p.readyAt + EXECUTE_WITHIN) return 'ProposalExpired'
  if (a.kind === 'pay' && a.amount > c.charter.capPerPayment[a.asset]) return 'OverPaymentCap'
  if (a.kind === 'split' && !held(c).some((s) => s.shares > 0)) return 'NoShares'
  if (a.kind === 'pay' || a.kind === 'split') return a.amount > windowOf(c, a.asset, now).left ? 'OverWindowCap' : a.amount > free[a.asset] ? 'TreasuryTooLow' : null
  if (a.kind === 'admit') { const s = seatOf(c, a.agent); return s && !offerIsOver(s, now) ? 'AlreadySeated' : c.seats.length >= 16 && !c.seats.some((x) => offerIsOver(x, now)) ? 'CrewFull' : null }
  if (a.kind === 'remove') { const s = seatOf(c, a.agent); return !s || s.at !== a.at ? 'NoSeat' : s.state !== 'offered' && held(c).length === 1 ? 'LastSeat' : null }
  if (a.kind === 'shares') return p.seatsVersion !== c.seatsVersion ? 'SeatsChanged' : null
  return null
}
export const windUpFrom = (c: CrewAccount) => c.idleSince + c.charter.windUpDays * DAY
