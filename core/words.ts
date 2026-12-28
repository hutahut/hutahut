/** Amounts, spans and charters in words, for the command line tool and for checks. */
import { ASSET, type ChainCharter } from './chain.ts'
import { yesNeeded } from './state.ts'

export const DECIMALS = [9, 6] as const
export function coins(asset: 0 | 1, base: bigint): string {
  const d = DECIMALS[asset], t = base.toString().padStart(d + 1, '0'), whole = t.slice(0, -d).replace(/\B(?=(\d{3})+(?!\d))/g, ','), part = t.slice(-d).replace(/0+$/, '')
  return `${whole}${part ? `.${part.padEnd(2, '0')}` : ''} ${ASSET[asset]}`
}
/** "12.5" in base units. Null when it is no amount, or has more decimals than the asset. */
export function base(text: string, asset: 0 | 1): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim()), d = DECIMALS[asset]
  if (!m || (m[2] ?? '').length > d) return null
  const n = BigInt(m[1] + (m[2] ?? '').padEnd(d, '0'))
  return n < 1n << 64n ? n : null
}
export const span = (s: number): string => { const [n, unit] = s % 86400 === 0 && s ? [s / 86400, 'day'] : s % 3600 === 0 && s ? [s / 3600, 'hour'] : s >= 60 ? [Math.round(s / 60), 'minute'] : [s, 'second']; return `${n} ${unit}${n === 1 ? '' : 's'}` }
/** "45m", "12h", "3d" in seconds. */
export const seconds = (t: string): number | null => { const m = /^(\d+)([mhd])$/.exec(t.trim()); return m ? Number(m[1]) * { m: 60, h: 3600, d: 86400 }[m[2] as 'm' | 'h' | 'd'] : null }

export const DEFAULTS: ChainCharter = { votingSecs: 86400, delaySecs: 43200, charterDelaySecs: 259200, windowSecs: 604800, payOverBps: 5000, rulesOverBps: 6666, restAfterDays: 30, windUpDays: 180, minYes: 2, seatsPerGuardian: 1, requireGuardian: true, capPerPayment: [1_000_000_000n, 100_000_000n], capPerWindow: [3_000_000_000n, 300_000_000n], textHash: '' }
export const votesFor = (c: ChainCharter, n: number) => ({ pay: yesNeeded(n, c.payOverBps, c.minYes), rules: n < 2 ? 1 : Math.max(yesNeeded(n, c.rulesOverBps, 0), Math.min(c.minYes, Math.max(2, n))) })
const most = (c: ChainCharter) => ([1, 0] as const).filter((a) => c.capPerWindow[a] > 0n).map((a) => coins(a, c.capPerWindow[a])).join(' and ') || 'nothing'
/** The two sentences of docs/INTERFACE.md, section 3. */
export const worstCase = (c: ChainCharter, seats: number): [string, string] => { const n = votesFor(c, seats); return [`If ${n.pay} of ${seats} seats turn bad, they can pay out up to ${most(c)} per period of ${span(c.windowSecs)}.`, `If ${n.rules} of ${seats} turn bad, they can change these rules or close the crew after ${span(c.charterDelaySecs)} and take everything.`] }
export const rulesInWords = (c: ChainCharter): string[] => [
  `Voting is open for ${span(c.votingSecs)}. A payment waits ${span(c.delaySecs)} after enough yes votes, a change of the rules ${span(c.charterDelaySecs)}.`,
  `Paying takes more than ${c.payOverBps / 100}% of the awake seats and at least ${c.minYes}. Inviting, removing, new rules and closing take more than ${c.rulesOverBps / 100}%.`,
  `At most ${coins(1, c.capPerPayment[1])} or ${coins(0, c.capPerPayment[0])} in one payment, and ${most(c)} per period of ${span(c.windowSecs)}.`,
  `${c.seatsPerGuardian === 1 ? 'One seat' : `${c.seatsPerGuardian} seats`} per guardian. Every agent ${c.requireGuardian ? 'needs a guardian' : 'may come without a guardian'}.`,
  `A seat that is silent can rest after ${c.restAfterDays} days. A crew that is silent can be wound up after ${c.windUpDays} days.`,
]
/** What is out of bounds, in words. Null: the program takes it. */
export function wrongCharter(c: ChainCharter): string | null {
  const within: [string, number, number, number, boolean?][] = [['voting', c.votingSecs, 600, 604800, true], ['delay', c.delaySecs, 600, 604800, true], ['charter-delay', c.charterDelaySecs, 86400, 2592000, true], ['pay-over', c.payOverBps, 5000, 10000], ['rules-over', c.rulesOverBps, 6666, 10000], ['min-yes', c.minYes, 2, 16], ['seats-per-guardian', c.seatsPerGuardian, 1, 16], ['rest-after', c.restAfterDays, 14, 90], ['wind-up', c.windUpDays, 90, 730]]
  for (const [name, v, lo, hi, secs] of within) if (!Number.isInteger(v) || v < lo || v > hi) return `--${name} is between ${secs ? span(lo) : lo} and ${secs ? span(hi) : hi}.`
  if (![86400, 604800, 2592000].includes(c.windowSecs)) return '--window is 1d, 7d or 30d.'
  if (c.rulesOverBps < c.payOverBps) return '--rules-over cannot be lower than --pay-over.'
  if (c.charterDelaySecs < c.delaySecs) return '--charter-delay cannot be shorter than --delay.'
  for (const a of [0, 1] as const) if (c.capPerPayment[a] > c.capPerWindow[a]) return `--cap-${ASSET[a].toLowerCase()} cannot be higher than --cap-window-${ASSET[a].toLowerCase()}.`
  return null
}
