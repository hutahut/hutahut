import type { AgentRef, Crew } from '../adapter/types'
import { Folk } from '../folk/Folk'

const HOUSE = 'M-32 -51.7V-69.7L0 -101.7L32 -69.7V-51.7H8.5V-70.2A8.5 8.5 0 0 0 -8.5 -70.2V-51.7Z'

/** lit: its yes counts. no: it said no. dark: nothing yet, or a yes that does not count. frozen: snow on the roof. empty: the seat is offered or resting. */
export type HutLook = 'lit' | 'no' | 'dark' | 'frozen' | 'empty'
/** What a hut shows, from the numbers of the contract only. */
export function lookOf(agent: Pick<AgentRef, 'state'>, o: { vote?: { choice: 'yes' | 'no'; counts: boolean } | null; away?: boolean } = {}): HutLook {
  if (agent.state === 'frozen') return 'frozen'
  if (o.vote?.choice === 'no') return 'no'
  if (o.vote?.counts) return 'lit'
  return o.away || agent.state === 'pending' ? 'empty' : 'dark'
}
/** One small hut. Its door is the window that lights up. */
export const HutShape = ({ look }: { look: HutLook }) => (
  <g className={`h ${look}`}>
    <path className="wall" d={HOUSE} /><path className="pane" d="M-8.5 -51.7V-70.2A8.5 8.5 0 0 1 8.5 -70.2V-51.7Z" />
    {look === 'frozen' && <path className="snow" d="M-35 -68L0 -103L35 -68" />}
    {look === 'no' && <path className="bar" d="M-9 -78L9 -56M9 -78L-9 -56" />}
  </g>
)
export const Hut = ({ look = 'dark', size = 20 }: { look?: HutLook; size?: number }) => <svg className="hut" width={size} height={size} viewBox="-36 -108 72 64" aria-hidden="true"><HutShape look={look} /></svg>

/** The sign of a crew, made the way the mark is made: three of its own agents, one on the shoulders of two. */
export const CrewMark = ({ crew, size = 36 }: { crew: Pick<Crew, 'seats'>; size?: number }) => <span className="cmark" style={{ width: size, height: size }} aria-hidden="true">{[...crew.seats].sort((a, b) => Number(b.state === 'active') - Number(a.state === 'active')).slice(0, 3).map((s) => <Folk key={s.number} handle={s.agent.handle} face tile={false} size={Math.round(size * .58)} mood={s.agent.state === 'frozen' ? 'ice' : 'idle'} />)}</span>
