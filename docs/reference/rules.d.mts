// Types for rules.mjs. The code decides, this file only describes it.
export const SOL: 0
export const USDC: 1
export const MAX_SEATS: 16
export const MAX_LIVE: 16
export const MAX_LIVE_PER_SEAT: 3
export const EXECUTE_WITHIN: number
export const OFFER_TTL: number
export const WIND_UP_NOTICE: number
export const REST_MISSED: number
export type AssetIndex = 0 | 1
export interface ModelCharter {
  votingSecs: number; delaySecs: number; charterDelaySecs: number
  payOverBps: number; rulesOverBps: number
  minYes: number; seatsPerGuardian: number; requireGuardian: boolean
  windowSecs: number; capPerPayment: [bigint, bigint]; capPerWindow: [bigint, bigint]
  restAfterDays: number; windUpDays: number
}
type Bounded = 'votingSecs' | 'delaySecs' | 'charterDelaySecs' | 'payOverBps' | 'rulesOverBps' | 'minYes' | 'seatsPerGuardian' | 'restAfterDays' | 'windUpDays'
export const CHARTER_BOUNDS: Record<Bounded, [number, number]>
export const WINDOWS: number[]
export const DEFAULT_CHARTER: ModelCharter
export class Refused extends Error { constructor(code: string); code: string }
export interface ModelAgent { id: string; guardian: string | null; state: 'active' | 'frozen'; voice: number }
export function makeAgent(id: string, guardian?: string | null): ModelAgent
export function freeze(a: ModelAgent): void
export function unfreeze(a: ModelAgent): void
export function changeKey(a: ModelAgent): void
export function changeGuardian(a: ModelAgent, guardian: string | null): void
export function checkCharter(c: ModelCharter): void
export function yesNeeded(n: number, bps: number, floor: number): number
export function splitByShares(amount: bigint, shares: number[]): bigint[]
export interface ModelSeat {
  agent: ModelAgent; voice: number; guardian: string | null; shares: number
  state: 'offered' | 'active' | 'resting'; since: number; at: number; missed: number; missedSince: number; live: number
}
export type ModelAction =
  | { kind: 'pay'; asset: AssetIndex; amount: bigint; to: string } | { kind: 'split'; asset: AssetIndex; amount: bigint }
  | { kind: 'admit'; agent: ModelAgent; shares: number } | { kind: 'remove'; agent: ModelAgent }
  | { kind: 'shares'; shares: number[] } | { kind: 'amend'; charter: ModelCharter } | { kind: 'dissolve' }
export interface ModelProposal {
  index: number; action: ModelAction; by: number; byAgent: ModelAgent | null
  state: 'live' | 'executed' | 'failed' | 'stale' | 'expired'; silent: boolean
  createdAt: number; votingEndsAt: number; readyAt: number; delay: number
  charterVersion: number; seatsVersion: number; voters: number[]; need: number; yes: Set<number>; no: Set<number>
}
export interface ModelPayout { asset: AssetIndex; total: bigint; lines: { agent: ModelAgent; amount: bigint; claimed: boolean }[] }
export class Crew {
  constructor(o: { charter: ModelCharter; founder: ModelAgent; invited?: ModelAgent[]; shares?: number; now: number })
  charter: ModelCharter; charterVersion: number; seatsVersion: number; state: 'active' | 'closing'; idleSince: number
  balance: [bigint, bigint]; reserved: [bigint, bigint]; windows: { start: number; spent: bigint }[]
  seats: (ModelSeat | null)[]; proposals: ModelProposal[]; payouts: ModelPayout[]
  held(): ModelSeat[]
  active(): ModelSeat[]
  free(asset: AssetIndex): bigint
  deposit(asset: AssetIndex, amount: bigint): void
  sync(agent: ModelAgent): void
  takeSeat(agent: ModelAgent, now: number): void
  leave(agent: ModelAgent): void
  rest(agent: ModelAgent, now: number): void
  wake(agent: ModelAgent): void
  needed(p: ModelProposal): number
  propose(agent: ModelAgent, action: ModelAction, now: number): ModelProposal
  liveYes(p: ModelProposal): number
  vote(agent: ModelAgent, p: ModelProposal, choice: 'yes' | 'no', now: number): void
  finalize(p: ModelProposal, now: number): void
  execute(p: ModelProposal, now: number): void
  startWindUp(signer: ModelAgent | string, now: number): ModelProposal
  object(signer: ModelAgent | string, p: ModelProposal, now: number): void
  splitLate(asset: AssetIndex): void
  claim(payout: ModelPayout, agent: ModelAgent): bigint
}
