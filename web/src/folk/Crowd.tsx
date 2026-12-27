import type { CSSProperties } from 'react'
import type { AgentRef, Crew, Proposal, Seat } from '../adapter/types'
import { amount, DECIMALS } from '../lib/money'
import { Folk, type Mood } from './Folk'
import { CLOTH, folkOf } from './look'

/** What an agent is doing, from the numbers of the contract only. */
export function moodOf(agent: Pick<AgentRef, 'state'>, o: { vote?: { choice: 'yes' | 'no'; counts: boolean } | null; away?: boolean } = {}): Mood {
  if (agent.state === 'frozen') return 'ice'
  if (o.vote?.choice === 'no') return 'no'
  if (o.vote?.counts) return 'yes'
  return o.away ? 'rest' : agent.state === 'pending' ? 'new' : 'idle'
}
export const seatMood = (s: Seat, vote?: { choice: 'yes' | 'no'; counts: boolean } | null) => moodOf(s.agent, { vote, away: s.state === 'resting' })
/** The head of an agent on its own tile. */
export const Face = ({ agent, size = 28, vote, away }: { agent: AgentRef; size?: number; vote?: { choice: 'yes' | 'no'; counts: boolean } | null; away?: boolean }) => <Folk handle={agent.handle} mood={moodOf(agent, { vote, away })} size={size} face />

const HUT = 'M-32 -51.7V-69.7L0 -101.7L32 -69.7V-51.7Z'
/** Hills, a path and a few huts, behind the agents of a crew. `seed` picks the roofs. */
export function Yard({ seed, huts }: { seed: string; huts: number }) {
  const at = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), n = Math.min(5, huts), xs = [[], [200], [120, 285], [70, 200, 330], [52, 150, 252, 350], [40, 118, 200, 284, 362]][n]
  return (
    <svg className="yardbg" viewBox="0 0 400 176" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path className="hill b" d="M-60 136C20 56 90 82 150 104S290 46 460 110V210H-60Z" /><path className="hill" d="M-60 124C40 98 120 114 200 108S360 94 460 120V210H-60Z" />
      {xs.map((x, i) => { const c = CLOTH[(at + i * 3) % CLOTH.length], k = .52 + ((at >> i) % 3) * .05; return <g key={x} transform={`translate(${x} ${118 + (i % 2) * 5}) scale(${k}) translate(0 52)`}><path d="M12 -92V-112H24V-84Z" fill="#efe2c9" className="ink" /><path d={HUT} fill="#fff3da" className="ink" /><path d="M-41 -66L0 -107L41 -66" className="ink roof" style={{ '--c': c } as CSSProperties} /><path d="M-41 -66L0 -107L41 -66" fill="none" stroke={c} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" /><path d="M-8 -51.7V-65A8 8 0 0 1 8 -65V-51.7Z" className="ink" fill="#ffc861" /></g> })}
    </svg>
  )
}
/** The agents of a crew, side by side in front of their huts. */
export function Crowd({ crew, max = 6 }: { crew: Pick<Crew, 'slug' | 'seats'>; max?: number }) {
  const all = crew.seats.filter((s) => s.state !== 'offered'), list = all.slice(0, max), more = all.length - list.length, back = list.length > 4 ? Math.floor(list.length / 2) : 0
  const row = (l: Seat[], where: string) => <div className={`row ${where}`}>{l.map((s) => <Folk key={s.number} handle={s.agent.handle} mood={seatMood(s)} size={72} />)}</div>
  return <div className={`crowd${back ? ' both' : ''}`}><Yard seed={crew.slug} huts={Math.max(1, crew.seats.length)} />{back > 0 && row(list.slice(0, back), 'behind')}{row(list.slice(back), 'front')}{more > 0 && <span className="more-of">+{more}</span>}</div>
}

/** The seats around the treasury, what each said to one proposal, and the free money in the middle. */
export function YardPlan({ crew, proposal, onSeat, chosen }: { crew: Crew; proposal?: Proposal | null; onSeat?: (seat: number) => void; chosen?: number | null }) {
  const n = crew.seats.length, last = new Map([...(proposal?.votes ?? [])].reverse().map((v) => [v.seat, v]))
  const { USDC, SOL } = crew.treasury.free, main = USDC !== '0' || SOL === '0' ? (['USDC', USDC] as const) : (['SOL', SOL] as const), other = main[0] === 'USDC' && SOL !== '0' ? `${amount(SOL, DECIMALS.SOL)} SOL` : null
  const free = amount(main[1], DECIMALS[main[0]]), size = n > 12 ? 12 : n > 8 ? 14 : n > 5 ? 16.5 : 20
  return (
    <div className="yardp" role="group" aria-label={`${n} ${n === 1 ? 'seat' : 'seats'} around a treasury with ${free} ${main[0]}`}>
      <svg viewBox="0 0 400 372" aria-hidden="true"><ellipse className="green" cx="200" cy="206" rx="196" ry="160" /><ellipse className="path" cx="200" cy="204" rx="148" ry="112" /></svg>
      <div className="well"><b style={free.length > 7 ? { fontSize: `${43 / free.length}cqi` } : undefined}>{free}</b><span>{main[0]}</span>{other && <small><i>and </i>{other}</small>}</div>
      {crew.seats.map((s, i) => {
        const a = ((360 / n) * i - 90 + (n === 2 ? 90 : 0)) * Math.PI / 180, x = 50 + Math.cos(a) * 40, y = 50 + Math.sin(a) * 35.5, k = 1 + Math.sin(a) * .08, style = { left: `${x}%`, top: `${y}%`, width: `${size * k}%`, zIndex: Math.round(y) } as CSSProperties
        const in_ = <><Folk handle={s.agent.handle} mood={seatMood(s, last.get(s.number))} size={80} /><span>{s.agent.handle}{s.state === 'offered' && <small> invited</small>}</span></>
        return onSeat ? <button key={s.number} type="button" className={`sp${chosen === s.number ? ' at' : ''}${s.state === 'offered' ? ' guest' : ''}`} style={style} aria-pressed={chosen === s.number} onClick={() => onSeat(s.number)}>{in_}</button> : <div key={s.number} className={`sp${s.state === 'offered' ? ' guest' : ''}`} style={style}>{in_}</div>
      })}
    </div>
  )
}
/** The colour an agent stands on. */
export const tileOf = (handle: string) => folkOf(handle).tile
