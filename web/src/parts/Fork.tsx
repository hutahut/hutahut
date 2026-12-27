import { useEffect, useRef, useState } from 'react'
import type { Proposal, Unix } from '../adapter/types'
import { money } from '../lib/money'
import { until } from '../lib/time'

/** What the line needs to know. Times are in seconds. */
export interface ForkView {
  from: Unix; now: Unix
  votes: { at: Unix; name: string; choice: 'yes' | 'no'; counts: boolean }[]
  /** The wait between enough yes votes and the payment. */
  wait: { from: Unix; to: Unix } | null
  votingEnds: Unix
  /** How it ended, or what can still happen. */
  end: 'open' | 'goes' | 'stays'; endAt: Unix | null
  goes: string; stays: string; need: number
}
export function forkOf(p: Proposal, delay: number, now: Unix): ForkView {
  const a = p.action, value = a.kind === 'pay' || a.kind === 'split' ? money(a) : null, over = !['voting', 'delay', 'ready'].includes(p.state)
  const last = new Map([...p.votes].reverse().map((v) => [v.seat, v]))
  return {
    from: p.createdAt, now, need: p.need, votingEnds: p.votingEndsAt, votes: [...last.values()].map((v) => ({ at: v.at, name: v.agent.handle, choice: v.choice, counts: v.counts })),
    wait: p.readyAt ? { from: p.readyAt - delay, to: p.readyAt } : null, end: p.state === 'executed' ? 'goes' : over ? 'stays' : 'open',
    endAt: p.result?.at ?? (p.state === 'expired' ? p.expiresAt : over ? Math.min(p.votingEndsAt, now) : null),
    goes: a.kind === 'pay' ? `${value} ${p.result ? 'left' : 'leaves'}` : a.kind === 'split' ? `${value} shared` : a.kind === 'amend' ? 'New charter' : a.kind === 'dissolve' ? 'Crew closes' : p.result ? 'Done' : 'It happens',
    stays: value ? 'It stays' : 'Nothing changes',
  }
}
export function useWidth<T extends HTMLElement>(first = 640) {
  const box = useRef<T>(null), [w, set] = useState(first)
  useEffect(() => { const see = new ResizeObserver(([e]) => set(Math.max(240, Math.round(e.contentRect.width)))); see.observe(box.current!); return () => see.disconnect() }, [])
  return [box, w] as const
}
const STEPS = 24
/**
 * One proposal as a line through time. The votes come in, the wait goes by in 24 steps, and at the end the line parts:
 * the money leaves, or it stays. What has happened is drawn full, what can still happen is dashed.
 */
export function Fork({ of: f, tall = 168 }: { of: ForkView; tall?: number }) {
  const [box, W] = useWidth<HTMLDivElement>(), small = W < 520
  const H = tall, mid = H / 2 + 2, ends = small ? 116 : 172, L = 8, R = W - ends, done = f.end !== 'open'
  const to = Math.max(f.wait?.to ?? 0, f.endAt ?? 0, done ? 0 : f.votingEnds > f.now && !f.wait ? f.votingEnds : f.now, f.from + 60), x = (t: number) => L + (R - L) * Math.min(1, Math.max(0, (t - f.from) / (to - f.from)))
  const nowX = done ? R : x(f.now), turn = Math.min(72, ends * .5), arm = H * .29, bend = (up: boolean) => `M${R} ${mid}C${R + turn * .55} ${mid} ${R + turn * .45} ${mid + (up ? -arm : arm)} ${R + turn} ${mid + (up ? -arm : arm)}H${W - 4}`
  /* Names that would cover each other are left out. The list beside the line has them all. */
  let edge = [-99, -99]
  const votes = f.votes.map((v) => ({ ...v, x: x(v.at) })).sort((a, b) => a.x - b.x).map((v, i) => { const row = i % 2, half = v.name.length * 3.9 + 4, free = v.x - half > edge[row]; if (free) edge[row] = v.x + half; return { ...v, row, name: free && !small ? v.name : '' } })
  const w0 = f.wait ? x(f.wait.from) : 0, w1 = f.wait ? x(f.wait.to) : 0, gone = f.wait ? (done && f.end === 'goes' ? 1 : Math.min(1, Math.max(0, (Math.min(f.now, f.endAt ?? f.now) - f.wait.from) / (f.wait.to - f.wait.from)))) : 0
  const says = `${f.votes.filter((v) => v.choice === 'yes' && v.counts).length} of ${f.need} yes votes. ${f.end === 'goes' ? f.goes : f.end === 'stays' ? f.stays : f.wait ? `Can run in ${until(f.wait.to, f.now)}` : 'Voting'}.`
  return (
    <div ref={box} className="fork" role="img" aria-label={says} style={{ height: H }}>
      <svg width={W} height={H} aria-hidden="true">
        <line className="past" x1={L} x2={f.wait ? w0 : nowX} y1={mid} y2={mid} />
        {!f.wait && !done && <line className="next" x1={nowX} x2={R} y1={mid} y2={mid} />}
        {!f.wait && done && <line className="past" x1={nowX} x2={R} y1={mid} y2={mid} />}
        {f.wait && Array.from({ length: STEPS }, (_, i) => { const s = (w1 - w0) / STEPS; return <rect key={i} className={(i + 1) / STEPS <= gone + .001 ? 'stone on' : 'stone'} x={w0 + i * s + s * .14} width={Math.max(1.5, s * .72)} y={mid - 5} height="10" rx="1.5" /> })}
        {f.wait && w1 < R && <line className={done ? 'past' : 'next'} x1={w1} x2={R} y1={mid} y2={mid} />}
        <path className={f.end === 'goes' ? 'arm goes' : 'arm next'} d={bend(true)} /><path className={f.end === 'stays' ? 'arm stays' : 'arm next'} d={bend(false)} />
        {votes.map((v, i) => <g key={i} className={`v ${v.choice}${v.counts ? '' : ' void'}`}><line x1={v.x} x2={v.x} y1={mid} y2={mid + (v.choice === 'yes' ? -24 : 24)} /><circle cx={v.x} cy={mid + (v.choice === 'yes' ? -24 : 24)} r="6" />{v.name && <text x={Math.max(v.name.length * 3.6, v.x)} y={v.choice === 'yes' ? mid - 38 - v.row * 17 : mid + 47 + v.row * 17} textAnchor="middle">{v.name}</text>}</g>)}
        {!done && <g className="now"><line x1={nowX} x2={nowX} y1={14} y2={H - 14} /><text x={nowX > 60 ? nowX - 7 : nowX + 7} y={H - 6} textAnchor={nowX > 60 ? 'end' : 'start'}>Now</text></g>}
      </svg>
      <span className={`up${f.end === 'goes' ? ' on' : ''}${f.end === 'stays' ? ' off' : ''}`} style={{ left: R + turn * .62, bottom: H - mid + arm + 5 }}>{f.goes}</span><span className={`dn${f.end === 'stays' ? ' on' : ''}${f.end === 'goes' ? ' off' : ''}`} style={{ left: R + turn * .62, top: mid + arm + 5 }}>{f.stays}</span>
    </div>
  )
}
