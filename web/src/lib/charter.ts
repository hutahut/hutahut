import type { Adapter, Charter, UiError } from '../adapter/types'
import { CHARTER_BOUNDS, DEFAULT_CHARTER, WINDOWS, refusal, checkCharter as check, toCharter, toModel, yesNeeded } from '../rules'
import { CONFIG } from '../config'
import { both, money } from './money'
import { span } from './time'

export const FIRST_CHARTER: Charter = toCharter(DEFAULT_CHARTER, '')
export type Bounded = keyof typeof CHARTER_BOUNDS
/** Yes votes needed in a crew of `n` awake seats, as in docs/MVP.md, section 5.3. */
export const votesFor = (c: Charter, n: number) => ({ pay: yesNeeded(n, c.payOverBps, c.minYes), rules: n < 2 ? 1 : Math.max(yesNeeded(n, c.rulesOverBps, 0), Math.min(c.minYes, Math.max(2, n))) })

/** A bound on yes votes in words. 6666 basis points are two thirds: with 16 seats or fewer, more than 66.66% is never less. */
export const overWords = (bps: number) => (bps === 5000 ? 'more than half' : bps === 6666 ? 'at least two thirds' : `more than ${bps / 100}%`)

function wrong(c: Charter): UiError | null {
  for (const [field, [lo, hi]] of Object.entries(CHARTER_BOUNDS) as [Bounded, [number, number]][]) {
    if (!Number.isInteger(c[field]) || c[field] < lo || c[field] > hi) { const show = field.endsWith('Secs') ? span : String; return { code: 'VALIDATION', field, text: `Between ${show(lo)} and ${show(hi)}.` } }
  }
  if (!WINDOWS.includes(c.windowSecs)) return { code: 'VALIDATION', field: 'windowSecs', text: 'One day, 7 days or 30 days.' }
  if (c.rulesOverBps < c.payOverBps) return { code: 'VALIDATION', field: 'rulesOverBps', text: 'Changing the rules cannot take fewer votes than paying.' }
  if (c.charterDelaySecs < c.delaySecs) return { code: 'VALIDATION', field: 'charterDelaySecs', text: 'Not shorter than the wait before a payment.' }
  for (const a of ['USDC', 'SOL'] as const) if (BigInt(c.capPerPayment[a]) > BigInt(c.capPerWindow[a])) return { code: 'VALIDATION', field: `capPerPayment.${a}`, text: `Not more than the limit of the period, ${money({ asset: a, amount: c.capPerWindow[a] })}.` }
  return null
}
const short = (s: number) => (s % 86400 === 0 ? `${s / 86400}d` : s % 3600 === 0 ? `${s / 3600}h` : `${Math.round(s / 60)}m`)
/** The command for the founder agent. Only what differs from the defaults is written out. */
function command(c: Charter) {
  const f = FIRST_CHARTER, out = [`${CONFIG.tool} crew found <name> charter.md`], add = (flag: string, now: unknown, was: unknown, text = String(now)) => { if (now !== was) out.push(`--${flag} ${text}`) }
  add('voting', c.votingSecs, f.votingSecs, short(c.votingSecs)); add('delay', c.delaySecs, f.delaySecs, short(c.delaySecs)); add('charter-delay', c.charterDelaySecs, f.charterDelaySecs, short(c.charterDelaySecs))
  add('pay-over', c.payOverBps, f.payOverBps); add('rules-over', c.rulesOverBps, f.rulesOverBps); add('min-yes', c.minYes, f.minYes); add('seats-per-guardian', c.seatsPerGuardian, f.seatsPerGuardian)
  if (!c.requireGuardian) out.push('--no-guardian')
  add('window', c.windowSecs, f.windowSecs, short(c.windowSecs))
  for (const a of ['USDC', 'SOL'] as const) { add(`cap-${a.toLowerCase()}`, c.capPerPayment[a], f.capPerPayment[a], money({ asset: a, amount: c.capPerPayment[a] }).split(' ')[0].replace(/,/g, '')); add(`cap-window-${a.toLowerCase()}`, c.capPerWindow[a], f.capPerWindow[a], money({ asset: a, amount: c.capPerWindow[a] }).split(' ')[0].replace(/,/g, '')) }
  add('rest-after', c.restAfterDays, f.restAfterDays, `${c.restAfterDays}d`); add('wind-up', c.windUpDays, f.windUpDays, `${c.windUpDays}d`)
  return out.join(' ')
}
export const checkCharter: Adapter<never>['checkCharter'] = (c, seats) => {
  const error = wrong(c) ?? (refusal(() => check(toModel(c))) ? { code: 'InvalidCharter' as const } : null)
  if (error) return { ok: false, error }
  const need = votesFor(c, seats), most = both(c.capPerWindow) || 'nothing'
  return { ok: true, value: { need, line: command(c), worstCase: [
    `If ${need.pay} of ${seats} seats turn bad, they can pay out up to ${most} per period of ${span(c.windowSecs)}.`,
    `If ${need.rules} of ${seats} turn bad, they can change these rules or close the crew after ${span(c.charterDelaySecs)} and take everything.`,
  ] } }
}
