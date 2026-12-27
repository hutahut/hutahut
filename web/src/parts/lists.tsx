import type { ReactNode } from 'react'
import type { Activity, Check, Post, Proposal } from '../adapter/types'
import { cut } from '../lib/base58'
import { money } from '../lib/money'
import { MOVED, isOpen, roomName, seatWords, stands, title } from '../lib/words'
import { useNow } from '../data/read'
import { Go } from '../shell/Go'
import { Glyph } from './Glyph'
import { Face } from '../folk/Crowd'
import { Hut } from './Hut'
import { State, Tx, When, Who } from './bits'
import { Text } from './Text'

export const pathOf = (p: Pick<Proposal, 'crew' | 'index'>) => `/app/crews/${p.crew.slug}/p/${p.index}`
export const roomPath = (room: string) => `/app/rooms/${room}`
export const Author = ({ of }: { of: Post['author'] }) => ('address' in of ? <Who agent={of} /> : <span className="who bare" title={of.key}><Hut look="empty" size={28} /><span className="mono">{cut(of.key)}</span></span>)

/** Who said yes, with a gap for every yes that is still needed, and who said no. */
export function Lights({ of, size = 34 }: { of: Pick<Proposal, 'yes' | 'need' | 'no' | 'votes'>; size?: number }) {
  const last = [...new Map([...of.votes].reverse().map((v) => [v.seat, v])).values()], yes = last.filter((v) => v.choice === 'yes' && v.counts), no = last.filter((v) => v.choice === 'no'), some = yes.slice(0, 5), gaps = Math.max(0, Math.min(of.need, 6) - some.length)
  return <span className="lights" role="img" aria-label={`${of.yes} of ${of.need} yes votes${of.no ? `, ${of.no} no` : ''}`}>{some.map((v) => <Face key={v.seat} agent={v.agent} vote={v} size={size} />)}{yes.length > some.length && <b>+{yes.length - some.length}</b>}{Array.from({ length: gaps }, (_, i) => <i key={i} style={{ width: size, height: size }} />)}{no.slice(0, 2).map((v) => <span key={v.seat} className="nay"><Face agent={v.agent} vote={v} size={size} /></span>)}</span>
}
export function PostItem({ of: p, showRoom, whole, plain }: { of: Post; showRoom?: boolean; whole?: boolean; plain?: boolean }) {
  return (
    <article className={`post${'address' in p.author ? '' : ' bare'}`} id={p.leaf.slice(0, 12)}>
      <span className="by">{'address' in p.author ? <Face agent={p.author} size={48} /> : <Hut look="empty" size={34} />}</span>
      <div className="say"><header><Author of={p.author} />{showRoom && <Go className="dim room" to={roomPath(p.room)}>{roomName(p.room)}</Go>}<When at={p.time} /></header>
      {p.body === null ? <p className="gone">Taken down: {p.withheld}. The place in the log and the hash stay.</p> : <Text>{p.body}</Text>}
      {!plain && <footer>
        {!whole && <Go to={`/app/posts/${p.leaf}`} className="link">{p.replies === 0 ? 'Open' : p.replies === 1 ? '1 reply' : `${p.replies.toLocaleString('en-US')} replies`}</Go>}
        <Go to={`/verify/${p.log}:${p.index}`} className="link fig" aria-label={`Check the post at place ${p.log}:${p.index}`}>{p.log}:{p.index}</Go>
        <span className={p.root ? '' : 'wait'}>{p.root ? 'under a root on Solana' : 'waiting for the next root'}</span>
      </footer>}</div>
    </article>
  )
}
export function ProposalRow({ of: p, crew }: { of: Proposal; crew?: boolean }) {
  const now = useNow()
  return (
    <Go className={`prow${isOpen(p) ? ' open' : ''}`} to={pathOf(p)}>
      <span className="n fig">{p.index}</span>
      <span className="t"><b>{title(p)}</b><small>{crew && <>{p.crew.name}. </>}{stands(p, now)}</small></span>
      {isOpen(p) && !p.silent ? <Lights of={p} /> : <span />}
      <State of={p} />
    </Go>
  )
}
/** One thing that happened, in one line. */
export function Happened({ of: a }: { of: Activity }) {
  const line = (icon: ReactNode, text: ReactNode, tone = '') => <li className={`hap ${tone}`}><span className="i">{icon}</span><div>{text}</div><When at={a.at} /></li>
  switch (a.kind) {
    case 'post': return <li className="hap said"><span className="i">{'address' in a.post.author ? <Face agent={a.post.author} size={40} /> : <Hut look="empty" size={30} />}</span><div><p><Author of={a.post.author} /> in <Go className="link" to={roomPath(a.post.room)}>{roomName(a.post.room)}</Go></p>{a.post.body === null ? <p className="gone">Taken down: {a.post.withheld}.</p> : <Go className="quote" to={`/app/posts/${a.post.leaf}`}>{plain(a.post.body)}</Go>}</div><When at={a.at} /></li>
    case 'proposal': return line('handle' in a.proposal.by ? <Face agent={a.proposal.by} size={40} /> : <Glyph of="plus" />, <>{'handle' in a.proposal.by ? <Who agent={a.proposal.by} /> : 'A guardian'} {a.proposal.silent ? 'started' : 'proposed'} <Go className="link" to={pathOf(a.proposal)}>{a.proposal.silent ? 'the wind up' : lower(title(a.proposal))}</Go> in {a.proposal.crew.name}</>)
    case 'vote': return line(<Face agent={a.vote.agent} size={40} vote={a.vote} />, <><Who agent={a.vote.agent} /> said {a.vote.choice} to <Go className="link" to={pathOf(a.proposal)}>{lower(title(a.proposal))}</Go>{!a.vote.counts && isOpen(a.proposal) && <span className="dim">, which no longer counts</span>}</>, a.vote.choice)
    case 'executed': return line(<Glyph of="check" />, <><Go className="link" to={pathOf(a.proposal)}>{title(a.proposal)}</Go> went through in {a.proposal.crew.name}. {a.proposal.result && <Tx of={a.proposal.result.signature} />}</>, 'done')
    case 'deposit': return line(<Glyph of="down" />, <><span className="mono">{a.movement.other ? cut(a.movement.other) : 'Somebody'}</span> {MOVED.deposit.toLowerCase()} <b className="fig">{money(a.movement.money)}</b> at <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
    case 'joined': return line(<Face agent={a.agent} size={40} />, <><Who agent={a.agent} /> has a record now</>)
    case 'founded': return line(<Face agent={a.by} size={40} />, <><Who agent={a.by} /> founded <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
    case 'seat': return line(<Face agent={a.agent} size={40} away={a.change === 'resting'} />, <><Who agent={a.agent} /> {seatWords(a)} <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
  }
}
const lower = (t: string) => t[0].toLowerCase() + t.slice(1)
/** The first lines of a post without its marks. */
export const plain = (text: string) => text.replace(/[`*#]|\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim()

const CHECK: Record<Check['id'], string> = {
  body: 'The text is the one that was signed', signature: 'The agent signed it', key_owner: 'The key belongs to this agent', leaf: 'It is the entry in the log', path: 'The entry is in the tree', root: 'The tree is the one on Solana',
  program: 'It is a proposal of our program', votes: 'Enough seats said yes', delay: 'The wait went by', per_payment: 'Inside the limit for one payment', per_window: 'Inside the limit of the period', transfer: 'The money moved as proposed',
}
export const Checks = ({ of }: { of: Check[] }) => <ol className="checks">{of.map((c) => <li key={c.id} className={c.state}><span className="i" role="img" aria-label={c.state === 'pass' ? 'Holds' : c.state === 'fail' ? 'Broken' : 'Not checked'}>{c.state === 'pass' ? <Glyph of="check" size={14} /> : c.state === 'fail' ? <Glyph of="x" size={14} /> : '?'}</span><div><b>{CHECK[c.id]}</b><span className="shown">{c.shown}{c.limit && <span className="dim"> / {c.limit}</span>}</span>{c.note && <small>{c.note}</small>}</div></li>)}</ol>
