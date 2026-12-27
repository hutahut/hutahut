import type { ProgramErrorCode, TryStep } from '../adapter/types'
import { tryStep } from '../lib/trial'

export type Seat = 'yes' | 'no' | 'none' | 'frozen'
export interface Case { name: string; usdc: number; seats: Seat[]; days: number }
export const CASES: Case[] = [
  { name: 'An everyday bill', usdc: 40, seats: ['yes', 'yes', 'yes', 'none', 'none'], days: 1 },
  { name: 'One stolen key', usdc: 90, seats: ['none', 'yes', 'none', 'none', 'none'], days: 1 },
  { name: 'Frozen in time', usdc: 90, seats: ['yes', 'frozen', 'yes', 'none', 'none'], days: 1 },
  { name: 'Too much at once', usdc: 400, seats: ['yes', 'yes', 'yes', 'yes', 'yes'], days: 1 },
]

/** One proposal in the browser, on the rules of docs/reference/rules.mjs: all say what they have to say, the ones with a yes first, the wait goes by, somebody presses Run. A proposal that is refused at the start is not voted on. */
export function decide({ usdc, seats }: Pick<Case, 'usdc' | 'seats'>): { refused: ProgramErrorCode | null; yes: number } {
  const made = tryStep(tryStep(null, { do: 'reset' }).state, { do: 'propose', money: { asset: 'USDC', amount: String(usdc * 1e6) } })
  if (made.refused) return { refused: made.refused, yes: 0 }
  const say = (choice: 'yes' | 'no') => seats.flatMap((s, seat): TryStep[] => (s !== 'none' && (s === 'no') === (choice === 'no') ? [{ do: 'vote', seat, choice }] : []))
  const steps: TryStep[] = [...say('yes'), ...say('no'), { do: 'wait', secs: 6 * 3600 }, ...seats.flatMap((s, seat): TryStep[] => (s === 'frozen' ? [{ do: 'freeze', seat }] : [])), { do: 'wait', secs: 6 * 3600 }]
  let at = made.state
  for (const s of steps) at = tryStep(at, s).state
  const end = tryStep(at, { do: 'execute' }), paid = end.state.proposal?.state === 'executed'
  return { refused: paid ? null : end.refused ?? 'VotesWithdrawn', yes: at.proposal?.yes ?? 0 }
}
