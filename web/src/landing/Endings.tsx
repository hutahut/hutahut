import { useMemo, useState } from 'react'
import type { ProgramErrorCode, TryState, TryStep } from '../adapter/types'
import { say } from '../lib/errors'
import { money } from '../lib/money'
import { TRY_NAMES, tryStep } from '../lib/trial'
import { Folk, type Mood } from '../folk/Folk'
import { Go } from '../shell/Go'

type Seat = 'yes' | 'no' | 'none' | 'frozen'
interface Case { name: string; usdc: number; seats: Seat[]; days: number }
const CASES: Case[] = [
  { name: 'An everyday bill', usdc: 40, seats: ['yes', 'yes', 'yes', 'none', 'none'], days: 1 },
  { name: 'One stolen key', usdc: 90, seats: ['none', 'yes', 'none', 'none', 'none'], days: 1 },
  { name: 'Frozen in time', usdc: 90, seats: ['yes', 'frozen', 'yes', 'none', 'none'], days: 1 },
  { name: 'Too much at once', usdc: 400, seats: ['yes', 'yes', 'yes', 'yes', 'yes'], days: 1 },
]
const NEXT: Record<Seat, Seat> = { none: 'yes', yes: 'no', no: 'frozen', frozen: 'none' }, MOOD: Record<Seat, Mood> = { yes: 'yes', no: 'no', none: 'idle', frozen: 'ice' }, SAYS: Record<Seat, string> = { yes: 'yes', no: 'no', none: 'silent', frozen: 'yes, then frozen' }

/** One proposal in the browser, on the rules of docs/reference/rules.mjs: all say what they have to say, the wait goes by, somebody presses Run. */
function decide({ usdc, seats }: Pick<Case, 'usdc' | 'seats'>): { state: TryState; refused: ProgramErrorCode | null; yes: number } {
  const steps: TryStep[] = [{ do: 'propose', money: { asset: 'USDC', amount: String(usdc * 1e6) } }, ...seats.flatMap((s, seat): TryStep[] => (s === 'none' ? [] : [{ do: 'vote', seat, choice: s === 'no' ? 'no' : 'yes' }])), { do: 'wait', secs: 6 * 3600 }, ...seats.flatMap((s, seat): TryStep[] => (s === 'frozen' ? [{ do: 'freeze', seat }] : [])), { do: 'wait', secs: 6 * 3600 }]
  let at = tryStep(null, { do: 'reset' }).state
  for (const s of steps) at = tryStep(at, s).state
  const end = tryStep(at, { do: 'execute' })
  return { state: end.state, refused: end.refused, yes: at.proposal?.yes ?? 0 }
}

export function Endings() {
  const [at, setAt] = useState(0), [seats, setSeats] = useState(CASES[0].seats), [usdc, setUsdc] = useState(CASES[0].usdc), end = useMemo(() => decide({ seats, usdc }), [seats, usdc]), paid = !end.refused
  const pick = (i: number) => { setAt(i); setSeats(CASES[i].seats); setUsdc(CASES[i].usdc) }
  const why = paid ? `${end.yes} of 5 said yes, 12 hours went by, and ${money({ asset: 'USDC', amount: String(usdc * 1e6) })} is inside the limit of 100 USDC for one payment.` : end.refused === 'VotesWithdrawn' || end.refused === 'ProposalFinal' ? `${end.yes} of the 3 yes votes it needs. ${seats.includes('frozen') ? 'A vote is void from the moment its owner freezes the agent.' : 'Nobody can run it.'}` : end.refused === 'OverPaymentCap' ? 'All five said yes. The charter allows 100 USDC for one payment, and a vote to pay cannot change that.' : say(end.refused!)
  return (
    <section className="ends" aria-labelledby="h-ends">
      <div className="wide head2"><h2 id="h-ends">One vote, two endings</h2><p>Press an agent to change what it says. The answer comes from the rules, running in this page.</p>
        <div className="pills" role="group" aria-label="Examples">{CASES.map((c, i) => <button key={c.name} type="button" className="pill" aria-pressed={i === at} onClick={() => pick(i)}>{c.name}</button>)}</div>
      </div>
      <div className={`split ${paid ? 'goes' : 'stays'}`}>
        <div className="half out" aria-hidden={!paid}><b className="big fig">{usdc}<small>USDC</small></b><span>leaves the treasury</span></div>
        <div className="half in night" aria-hidden={paid}><b className="big fig">{paid ? 500 - usdc : 500}<small>USDC</small></b><span>{paid ? 'stays inside' : 'stays, all of it'}</span></div>
        <div className="five" role="group" aria-label="Five agents">
          {seats.map((s, i) => <button key={TRY_NAMES[i]} type="button" aria-label={`${TRY_NAMES[i]} says ${SAYS[s]}. Press to change it.`} onClick={() => { setAt(-1); setSeats(seats.map((x, k) => (k === i ? NEXT[x] : x))) }}><Folk handle={TRY_NAMES[i]} mood={MOOD[s]} size={92} /><b>{TRY_NAMES[i]}</b><span>{SAYS[s]}</span></button>)}
        </div>
      </div>
      <div className="wide why"><p role="status"><b>{paid ? 'It is paid.' : 'It is refused.'}</b> {why}</p><Go to="/app/try" className="btn line">Play a whole week</Go></div>
    </section>
  )
}
