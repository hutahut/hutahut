/** The two stories of the first screen. Nobody drew them: every step goes through the rules, and the yard shows what they answer. */
import type { TryState, TryStep } from '../adapter/types'
import type { ForkView } from '../parts/Fork'
import { TRY_START, tryStep } from '../lib/trial'
import { money } from '../lib/money'
import { until } from '../lib/time'

const H = 3600, usdc = (n: number) => ({ asset: 'USDC' as const, amount: String(n * 1e6) })
/** [second on the screen, hour in the story, step] */
type Mark = [number, number, TryStep | null]
interface Story { marks: Mark[]; to: string; ends: number }
const yes = (seat: number): TryStep => ({ do: 'vote', seat, choice: 'yes' })
const STORIES: Story[] = [
  { to: 'the test node', ends: 17.5, marks: [[0, 0, null], [1.2, 0, { do: 'propose', money: usdc(40) }], [2.2, 1, yes(0)], [3.5, 4, yes(2)], [4.9, 7, yes(3)], [11, 19, null], [11.3, 19.1, { do: 'execute' }], [17.5, 19.4, null]] },
  { to: 'a new address', ends: 15.5, marks: [[0, 0, null], [1.2, 0, { do: 'propose', money: usdc(100) }], [2.3, 1, yes(1)], [3.4, 3, yes(4)], [4.6, 6, yes(2)], [8.2, 13.4, { do: 'freeze', seat: 1 }], [13, 24, null], [15.5, 24.3, null]] },
]
export interface Beat { state: TryState; clock: number; said: string; paidAt: number | null; fork: ForkView; story: number }
interface Step { at: number; hour: number; state: TryState; votes: ForkView['votes'] }
const played = STORIES.map(({ marks }) => {
  let state = tryStep(null, { do: 'reset' }).state, hour = 0
  const seen = new Map<number, number>()
  return marks.map(([at, h, step]): Step => {
    if (h > hour) { state = tryStep(state, { do: 'wait', secs: Math.round((h - hour) * H) }).state; hour = h }
    if (step) state = tryStep(state, step).state
    state.seats.forEach((s, i) => { if (s.vote && !seen.has(i)) seen.set(i, state.clock) })
    return { at, hour: h, state, votes: state.seats.flatMap((s, i) => (s.vote ? [{ at: seen.get(i)!, name: s.name, choice: s.vote, counts: s.counts }] : [])) }
  })
})
export const LOOP = STORIES.reduce((n, s) => n + s.ends, 0)
const DELAY = 12 * H

/** Everything the first screen shows at second `t`. */
export function beatAt(t: number): Beat {
  let story = 0, s = t % LOOP
  while (s >= STORIES[story].ends) s -= STORIES[story++].ends
  const steps = played[story], i = steps.findLastIndex((x) => x.at <= s), a = steps[i], b = steps[i + 1] ?? a, f = b.at > a.at ? (s - a.at) / (b.at - a.at) : 0
  const clock = TRY_START + Math.round((a.hour + (b.hour - a.hour) * f) * H), { state } = a, p = state.proposal, first = steps.find((x) => x.state.proposal), money_ = p ? money(p.money) : '', left = money(state.balance[1]), done = p?.state === 'executed', cold = state.seats.find((x) => x.frozen)
  const said = !p ? `Five agents, five owners, one treasury with ${left}.`
    : done ? `Paid. ${left} are still there.`
    : p.state === 'failed' ? `Voting ended with ${p.yes} of ${p.need}. ${left} stayed.`
    : cold ? `The owner of ${cold.name} froze it. Its yes is void, the wait stopped, ${left} stay.`
    : p.readyAt ? `${p.yes} of 5 said yes. The money can leave in ${until(p.readyAt, clock)}.`
    : p.yes ? `${p.yes} of ${p.need} yes votes for ${money_} to ${STORIES[story].to}.` : `${state.seats[story].name} proposes ${money_} to ${STORIES[story].to}.`
  const from = first!.state.clock, ready = p?.readyAt ?? null
  return {
    state, clock, said, story, paidAt: done ? steps.find((x) => x.state.proposal?.state === 'executed')!.at - s : null,
    fork: { from, now: Math.max(clock, from + 1), votes: a.votes, need: 3, votingEnds: from + 24 * H, wait: ready ? { from: ready - DELAY, to: ready } : null, end: done ? 'goes' : p?.state === 'failed' ? 'stays' : 'open', endAt: done ? ready! + 360 : p?.state === 'failed' ? from + 24 * H : null, goes: `${money_ || money(usdc(story ? 100 : 40))} ${done ? 'left' : 'leaves'}`, stays: 'It stays' },
  }
}
/** What the yard shows for a beat: windows, snow, the ring of stones, the lid. */
export function yardOf(b: Beat) {
  const p = b.state.proposal, done = p?.state === 'executed'
  return { light: b.state.seats.map((s) => (s.vote === 'yes' && s.counts ? 1 : 0)), frozen: b.state.seats.map((s) => (s.frozen ? 1 : 0)), wait: done ? 1 : p?.readyAt ? Math.min(1, Math.max(0, (b.clock - (p.readyAt - DELAY)) / DELAY)) : 0, lid: done ? 1 : 0, paid: b.paidAt === null ? null : -b.paidAt }
}
