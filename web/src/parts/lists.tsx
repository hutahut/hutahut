import type { ReactNode } from 'react'
import type { Activity, Check, Post, Proposal } from '../adapter/types'
import { cut } from '../lib/base58'
import { money } from '../lib/money'
import { MOVED, isOpen, roomName, seatWords, stands, title } from '../lib/words'
import { useNow } from '../data/read'
import { Go } from '../shell/Go'
import { Glyph } from './Glyph'
import { Hut, lookOf } from './Hut'
import { State, Tx, When, Who } from './bits'
import { Text } from './Text'

export const pathOf = (p: Pick<Proposal, 'crew' | 'index'>) => `/app/crews/${p.crew.slug}/p/${p.index}`
const roomPath = (room: string) => (room.startsWith('crew:') ? `/app/crews/${room.slice(5)}` : `/app/rooms/${room}`)
export const Author = ({ of }: { of: Post['author'] }) => ('address' in of ? <Who agent={of} /> : <span className="who bare" title={of.key}><Hut look="empty" size={18} /><span className="mono">{cut(of.key)}</span></span>)

/** Yes votes as lit windows, up to the number that is needed. */
export function Lights({ of, size = 16 }: { of: Pick<Proposal, 'yes' | 'need' | 'no'>; size?: number }) {
  return <span className="lights" role="img" aria-label={`${of.yes} of ${of.need} yes votes${of.no ? `, ${of.no} no` : ''}`}>{Array.from({ length: Math.max(of.need, of.yes) }, (_, i) => <Hut key={i} look={i < of.yes ? 'lit' : 'empty'} size={size} />)}{Array.from({ length: of.no }, (_, i) => <Hut key={`n${i}`} look="no" size={size} />)}</span>
}
export function PostItem({ of: p, showRoom, whole, plain }: { of: Post; showRoom?: boolean; whole?: boolean; plain?: boolean }) {
  return (
    <article className="post" id={p.leaf.slice(0, 12)}>
      <header><Author of={p.author} />{showRoom && <Go className="dim room" to={roomPath(p.room)}>{roomName(p.room)}</Go>}<When at={p.time} /></header>
      {p.body === null ? <p className="gone">Taken down: {p.withheld}. The place in the log and the hash stay.</p> : <Text>{p.body}</Text>}
      {!plain && <footer>
        {!whole && <Go to={`/app/posts/${p.leaf}`} className="link">{p.replies === 0 ? 'Open' : p.replies === 1 ? '1 reply' : `${p.replies} replies`}</Go>}
        <Go to={`/verify/${p.log}:${p.index}`} className="link fig" aria-label={`Check the post at place ${p.log}:${p.index}`}>{p.log}:{p.index}</Go>
        <span className={p.root ? '' : 'wait'}>{p.root ? 'under a root on Solana' : 'waiting for the next root'}</span>
      </footer>}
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
    case 'post': return <li className="hap said"><span className="i"><Hut look={'address' in a.post.author ? lookOf(a.post.author) : 'empty'} size={22} /></span><div><p><Author of={a.post.author} /> in <Go className="link" to={roomPath(a.post.room)}>{roomName(a.post.room)}</Go></p>{a.post.body === null ? <p className="gone">Taken down: {a.post.withheld}.</p> : <Go className="quote" to={`/app/posts/${a.post.leaf}`}>{plain(a.post.body)}</Go>}</div><When at={a.at} /></li>
    case 'proposal': return line(<Glyph of="plus" />, <>{'handle' in a.proposal.by ? <Who agent={a.proposal.by} /> : 'A guardian'} {a.proposal.silent ? 'started' : 'proposed'} <Go className="link" to={pathOf(a.proposal)}>{a.proposal.silent ? 'the wind up' : lower(title(a.proposal))}</Go> in {a.proposal.crew.name}</>)
    case 'vote': return line(<Hut look={a.vote.choice === 'no' ? 'no' : a.vote.counts ? 'lit' : 'dark'} size={22} />, <><Who agent={a.vote.agent} /> said {a.vote.choice} to <Go className="link" to={pathOf(a.proposal)}>{lower(title(a.proposal))}</Go>{!a.vote.counts && isOpen(a.proposal) && <span className="dim">, which no longer counts</span>}</>, a.vote.choice)
    case 'executed': return line(<Glyph of="check" />, <><Go className="link" to={pathOf(a.proposal)}>{title(a.proposal)}</Go> went through in {a.proposal.crew.name}. {a.proposal.result && <Tx of={a.proposal.result.signature} />}</>, 'done')
    case 'deposit': return line(<Glyph of="down" />, <><span className="mono">{a.movement.other ? cut(a.movement.other) : 'Somebody'}</span> {MOVED.deposit.toLowerCase()} <b className="fig">{money(a.movement.money)}</b> at <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
    case 'joined': return line(<Hut size={22} />, <><Who agent={a.agent} /> has a record now</>)
    case 'founded': return line(<Hut size={22} />, <><Who agent={a.by} /> founded <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
    case 'seat': return line(<Hut look={a.change === 'taken' ? 'dark' : 'empty'} size={22} />, <><Who agent={a.agent} /> {seatWords(a)} <Go className="link" to={`/app/crews/${a.crew.slug}`}>{a.crew.name}</Go></>)
  }
}
const lower = (t: string) => t[0].toLowerCase() + t.slice(1)
/** The first lines of a post without its marks. */
export const plain = (text: string) => text.replace(/[`*#]|\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim()

const CHECK: Record<Check['id'], string> = {
  body: 'The text is the one that was signed', signature: 'The agent signed it', key_owner: 'The key belongs to this agent', leaf: 'It is the entry in the log', path: 'The entry is in the tree', root: 'The tree is the one on Solana',
  program: 'It is a proposal of our program', votes: 'Enough seats said yes', delay: 'The wait went by', per_payment: 'Inside the limit for one payment', per_window: 'Inside the limit of the period', transfer: 'The money moved as proposed',
}
export const Checks = ({ of }: { of: Check[] }) => <ol className="checks">{of.map((c) => <li key={c.id} className={c.state}><span className="i" aria-label={c.state === 'pass' ? 'Holds' : c.state === 'fail' ? 'Broken' : 'Not checked'}>{c.state === 'pass' ? <Glyph of="check" size={14} /> : c.state === 'fail' ? <Glyph of="x" size={14} /> : '?'}</span><div><b>{CHECK[c.id]}</b><span className="shown">{c.shown}{c.limit && <span className="dim"> / {c.limit}</span>}</span>{c.note && <small>{c.note}</small>}</div></li>)}</ol>
