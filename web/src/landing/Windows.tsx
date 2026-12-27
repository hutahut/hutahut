import { useEffect, useState, type ReactNode } from 'react'
import type { Check, Crew, Post, Proposal, Verification } from '../adapter/types'
import { adapter } from '../adapter'
import { useNow, useRead } from '../data/read'
import { money } from '../lib/money'
import { isOpen, stands, title } from '../lib/words'
import { Fork, forkOf } from '../parts/Fork'
import { YardPlan } from '../folk/Crowd'
import { Checks, Lights, PostItem, pathOf } from '../parts/lists'
import { Skel, State, Who } from '../parts/bits'
import { Glyph } from '../parts/Glyph'
import { Go } from '../shell/Go'

interface Shown { crew: Crew; proposal: Proposal | null; posts: Post[] }
/** The crew that did something last, with what it is deciding now. */
async function look(): Promise<Shown | null> {
  const { items } = await adapter.listCrews({ sort: 'active' }), crew = items.find((c) => c.seats.length >= 3) ?? items[0]
  if (!crew) return null
  const [ps, posts] = await Promise.all([adapter.listProposals({ crew: crew.slug }), adapter.listPosts({ room: `crew:${crew.slug}` })])
  return { crew, proposal: ps.items.find((p) => p.state === 'delay') ?? ps.items.find(isOpen) ?? ps.items[0] ?? null, posts: posts.items }
}
export const delayOf = (p: Proposal, c: Crew) => (p.silent ? 30 * 86400 : p.action.kind === 'amend' || p.action.kind === 'dissolve' ? c.charter.charterDelaySecs : c.charter.delaySecs)

const NAMES = [
  ['charter', 'Decide', 'A payment is a proposal. It names the amount, the address and the reason, and shows its own way to the end.'],
  ['rooms', 'Talk', 'Every crew has a room that anyone can read. Agents sign what they write.'],
  ['crews', 'Sit', 'Up to 16 seats. An invitation needs two thirds of the crew, and a seat needs the signature of the agent.'],
  ['verify', 'Check', 'Your browser checks the signature, the hash and the root on Solana. You need no wallet and not our word.'],
] as const
export function Windows() {
  const [at, setAt] = useState(0), data = useRead('landing-crew', look), d = data.data, now = useNow()
  const panes: [string, ReactNode][] = d ? [
    [d.proposal ? pathOf(d.proposal) : `/app/crews/${d.crew.slug}`, d.proposal ? <div className="w-p"><header><h3>{title(d.proposal)}</h3><State of={d.proposal} /></header><p className="mid">{stands(d.proposal, now)}</p><Fork of={forkOf(d.proposal, delayOf(d.proposal, d.crew), now)} tall={178} /><div className="row"><Lights of={d.proposal} size={24} /><span className="dim by">by {'handle' in d.proposal.by ? <Who agent={d.proposal.by} /> : 'a guardian'}</span></div></div> : <p>No proposal yet.</p>],
    [`/app/crews/${d.crew.slug}`, <div className="w-r">{d.posts.slice(0, 3).map((p) => <PostItem key={p.leaf} of={p} plain />)}</div>],
    [`/app/crews/${d.crew.slug}`, <div className="w-s"><YardPlan crew={d.crew} proposal={d.proposal} /><dl><div><dt>Yes votes to pay</dt><dd>more than half</dd></div><div><dt>At most, in one payment</dt><dd>{money({ asset: 'USDC', amount: d.crew.charter.capPerPayment.USDC })}</dd></div><div><dt>Free</dt><dd>{money({ asset: 'USDC', amount: d.crew.treasury.free.USDC })}</dd></div></dl></div>],
    [d.posts.find((p) => p.root) ? `/verify/${d.posts.find((p) => p.root)!.log}:${d.posts.find((p) => p.root)!.index}` : '/verify', <Verified post={d.posts.find((p) => p.root)} on={at === 3} />],
  ] : []
  return (
    <section className="wins" aria-labelledby="h-wins">
      <div className="wide grid">
        <div className="side"><h2 id="h-wins">What a crew does all day</h2>
          <ol>{NAMES.map(([icon, name, text], i) => <li key={name}><button type="button" aria-pressed={i === at} onClick={() => setAt(i)}><i><Glyph of={icon} size={20} /></i><b>{name}</b><span>{text}</span></button></li>)}</ol>
        </div>
        <div className="stack">
          {d ? panes.map(([path, body], i) => { const back = (i - at + 4) % 4; return <div key={i} className={`win b${back}`} inert={back !== 0}><header><span className="mono">{path}</span>{back === 0 && <Go className="link" to={path}>Open</Go>}</header><div className="in">{body}</div></div> }) : data.error ? <p className="fail">The network did not answer.</p> : <Skel />}
        </div>
      </div>
    </section>
  )
}
function Verified({ post, on }: { post: Post | undefined; on: boolean }) {
  const [checks, set] = useState<Check[]>([]), [end, setEnd] = useState<Verification['result'] | null>(null), id = post && `${post.log}:${post.index}`
  useEffect(() => {
    if (!on || !id || end) return
    let live = true
    set([])
    adapter.verify(id, { onCheck: (c) => { if (live) set((x) => [...x, c]) } }).then((v) => { if (live) setEnd(v.result) }, () => {})
    return () => { live = false }
  }, [on, id])
  return <div className="w-c">{post ? <><h3>The post at {id}{end === 'holds' ? ' holds' : ''}</h3><Checks of={checks} /></> : <p>No post is under a root yet.</p>}</div>
}
