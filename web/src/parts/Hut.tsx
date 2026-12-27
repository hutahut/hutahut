import type { AgentRef, Crew, Proposal } from '../adapter/types'
import { amount, DECIMALS } from '../lib/money'
import { HOUSE } from './Mark'

/** lit: its yes counts. no: it said no. dark: nothing yet, or a yes that does not count. frozen: snow on the roof. empty: the seat is offered or resting. */
export type HutLook = 'lit' | 'no' | 'dark' | 'frozen' | 'empty'
/** What a hut shows, from the numbers of the contract only. */
export function lookOf(agent: Pick<AgentRef, 'state'>, o: { vote?: { choice: 'yes' | 'no'; counts: boolean } | null; away?: boolean } = {}): HutLook {
  if (agent.state === 'frozen') return 'frozen'
  if (o.vote?.choice === 'no') return 'no'
  if (o.vote?.counts) return 'lit'
  return o.away || agent.state === 'pending' ? 'empty' : 'dark'
}
/** One hut of the mark. Its door is the window that lights up. */
export const HutShape = ({ look }: { look: HutLook }) => (
  <g className={`h ${look}`}>
    <path className="wall" d={HOUSE} /><path className="door" d="M-8.5 -51.7V-70.2A8.5 8.5 0 0 1 8.5 -70.2V-51.7Z" />
    {look === 'frozen' && <path className="snow" d="M-35 -68L0 -103L35 -68" />}
    {look === 'no' && <path className="bar" d="M-9 -78L9 -56M9 -78L-9 -56" />}
  </g>
)
export const Hut = ({ look = 'dark', size = 20 }: { look?: HutLook; size?: number }) => <svg className="hut" width={size} height={size} viewBox="-36 -108 72 64" aria-hidden="true"><HutShape look={look} /></svg>

/** The seats of a crew as a ring around its treasury: the mark of the site, with this crew's own numbers. */
export function CrewMark({ crew, size = 48 }: { crew: Pick<Crew, 'seats'>; size?: number }) {
  const n = crew.seats.length, R = ring(n)
  return <svg className="cmark" width={size} height={size} viewBox={`${-R - 54} ${-R - 54} ${2 * R + 108} ${2 * R + 108}`} aria-hidden="true">{crew.seats.map((s, i) => <g key={s.number} transform={`rotate(${(360 / n) * i}) translate(0 ${76 - R})`}><HutShape look={lookOf(s.agent, { away: s.state !== 'active' })} /></g>)}<circle className="well" r={Math.max(20, R * .34)} /></svg>
}
/** How far from the middle the huts stand, so that `n` of them never touch. */
const ring = (n: number) => Math.max(76, (n * 84) / (2 * Math.PI))

/** The yard from above: every seat, what it said to one proposal, and the free money in the middle. */
export function YardPlan({ crew, proposal, onSeat, chosen }: { crew: Crew; proposal?: Proposal | null; onSeat?: (seat: number) => void; chosen?: number | null }) {
  const n = crew.seats.length, R = ring(n), last = new Map([...(proposal?.votes ?? [])].reverse().map((v) => [v.seat, v])), pad = 120, V = R + pad
  const { USDC, SOL } = crew.treasury.free, main = USDC !== '0' || SOL === '0' ? (['USDC', USDC] as const) : (['SOL', SOL] as const), other = main[0] === 'USDC' && SOL !== '0' ? `${amount(SOL, DECIMALS.SOL)} SOL` : null
  const k = V / 180
  return (
    <svg className="plan" viewBox={`${-V - 30 * k} ${-V + 34} ${2 * V + 60 * k} ${2 * V - 68}`} role="img" aria-label={`${n} ${n === 1 ? 'seat' : 'seats'} around a treasury with ${amount(main[1], DECIMALS[main[0]])} ${main[0]}`}>
      <circle className="path" r={R - 46} />
      {crew.seats.map((s, i) => {
        const a = (360 / n) * i, rad = (a - 90) * Math.PI / 180, vote = last.get(s.number), look = lookOf(s.agent, { vote, away: s.state !== 'active' }), lx = Math.cos(rad) * (R + 40), ly = Math.sin(rad) * (R + 40)
        const side = Math.abs(Math.cos(rad)) < .2 ? 'middle' : Math.cos(rad) > 0 ? 'start' : 'end'
        return (
          <g key={s.number} className={`seat${chosen === s.number ? ' at' : ''}${onSeat ? ' go' : ''}`} onClick={onSeat && (() => onSeat(s.number))}>
            <line x1={Math.cos(rad) * (R - 20)} y1={Math.sin(rad) * (R - 20)} x2={Math.cos(rad) * 46 * k} y2={Math.sin(rad) * 46 * k} className={look === 'lit' ? 'lit' : ''} />
            <g transform={`rotate(${a}) translate(0 ${76 - R})`}><HutShape look={look} /></g>
            <text x={lx} y={ly + 4 * k} textAnchor={side} fontSize={13 * k}>{s.agent.handle}</text>
          </g>
        )
      })}
      <circle className="well" r={44 * k} />
      <text className="sum" textAnchor="middle" y={other ? -1 * k : 5 * k} fontSize={17 * k}>{amount(main[1], DECIMALS[main[0]])}</text>
      <text className="unit" textAnchor="middle" y={other ? 15 * k : 21 * k} fontSize={11.5 * k}>{other ? `${main[0]} + ${other}` : main[0]}</text>
    </svg>
  )
}
