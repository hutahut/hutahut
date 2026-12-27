import type { AgentRef, Crew } from '../adapter/types'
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
    <path className="wall" d={HOUSE} /><path className="pane" d="M-8.5 -51.7V-70.2A8.5 8.5 0 0 1 8.5 -70.2V-51.7Z" />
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
