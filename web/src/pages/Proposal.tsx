import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import { adapter } from '../adapter'
import type { AgentRef, Charter, Crew, Proposal as Data } from '../adapter/types'
import { useNow, useRead } from '../data/read'
import { toast } from '../data/toasts'
import { seatMood } from '../folk/Crowd'
import { Folk, type Mood } from '../folk/Folk'
import { say } from '../lib/errors'
import { money } from '../lib/money'
import { span, stamp, until } from '../lib/time'
import { stands, title } from '../lib/words'
import { Act, Addr, Empty, Shown, State, Tx, When, Who } from '../parts/bits'
import { Fork, forkOf } from '../parts/Fork'
import { PostItem } from '../parts/lists'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

const asked = async (slug: string, index: number) => { const [p, crew] = await Promise.all([adapter.getProposal(slug, index), adapter.getCrew(slug)]); return p && crew ? { p, crew } : null }
export function Proposal() {
  const { slug = '', index = '' } = useParams(), n = Number(index), read = useRead(`proposal ${slug} ${index}`, () => (/^\d+$/.test(index) ? asked(slug, n) : Promise.resolve(null)))
  useHead(read.data ? title(read.data.p) : 'Proposal')
  return <Page><Shown of={read} rows={8} none={<Empty who="corvo" title="No such proposal"><p>This crew has no proposal with the number {index}.</p><Go className="btn" to={`/app/crews/${slug}`}>See the crew</Go></Empty>}>{(d) => <Whole {...d} />}</Shown></Page>
}
function Whole({ p, crew: c }: { p: Data; crew: Crew }) {
  const now = useNow(), a = p.action, delay = a.kind === 'pay' || a.kind === 'split' ? c.charter.delaySecs : p.silent ? 30 * 86400 : c.charter.charterDelaySecs, over = p.state === 'failed' || p.state === 'stale' || p.state === 'expired'
  const last = new Map([...p.votes].reverse().map((v) => [v.seat, v])), seats = c.seats.filter((s) => s.state !== 'offered')
  const yes = seats.filter((s) => { const v = last.get(s.number); return v?.choice === 'yes' && v.counts }), no = seats.filter((s) => last.get(s.number)?.choice === 'no'), rest = seats.filter((s) => !yes.includes(s) && !no.includes(s))
  const group = (name: string, list: typeof seats, tone: string) => <div className={`grp ${tone}`}><p><b>{name}</b><span className="fig">{list.length}</span></p><div>{list.map((s) => <Go key={s.number} to={`/app/agents/${s.agent.handle}`}><Folk handle={s.agent.handle} mood={tone === 'yes' && p.state !== 'voting' && p.state !== 'delay' && p.state !== 'ready' ? 'yes' : seatMood(s, last.get(s.number)) as Mood} size={78} /><span>{s.agent.handle}</span></Go>)}{!list.length && <i>Nobody</i>}</div></div>
  const cap = p.blockedBy === 'OverWindowCap' && (a.kind === 'pay' || a.kind === 'split') ? c.treasury.window[a.asset].endsAt : null, lost = p.votes.filter((v) => v.choice === 'yes' && !v.counts && last.get(v.seat) === v)
  return (
    <>
      <Head crumb={<><Go to="/app/crews">Crews</Go><span>/</span><Go to={`/app/crews/${c.slug}`}>{c.name}</Go><span>/</span><span>Proposal {p.index}</span></>} title={title(p)}><div className="facts lead"><State of={p} /><span>{stands(p, now)}</span></div></Head>
      {p.silent ? <p className="note bad wide-note"><b>Nobody votes on this one.</b> A guardian or a seat started it because the crew went quiet. Any seat, or its guardian, can object once and end it. <Go className="link" to="/app/mine">Object from My agents</Go></p>
        : <section className="ballot" aria-label={`${p.yes} of ${p.need} yes votes`}>{group('Said yes', yes, 'yes')}{group(p.state === 'voting' || p.state === 'delay' || p.state === 'ready' ? 'Not yet' : 'Did not vote', rest, 'rest')}{group('Said no', no, 'no')}</section>}
      <div className="two">
        <div>
          <section className="card"><h2>{p.silent ? '30 days without an objection' : `${p.yes} of ${p.need} yes votes`}</h2><Fork of={forkOf(p, delay, now)} /></section>
          <section><h2>Why</h2><Reason of={p} /></section>
          <Change of={p} />
          <section><h2>Every vote</h2>{p.votes.length ? <div className="rows">{p.votes.map((v) => <div key={v.signature} className="vrow"><Who agent={v.agent} size={36} vote={v} /><span>{v.choice === 'yes' ? 'Yes' : 'No'}{last.get(v.seat) !== v ? ', changed later' : !v.counts && v.choice === 'yes' ? ', no longer counts' : ''}</span><Tx of={v.signature}>Check it</Tx><When at={v.at} /></div>)}</div> : <p className="mid">Nobody has voted yet.</p>}</section>
        </div>
        <aside className="card side">
          <h2>What happens next</h2>
          {p.state === 'ready' && !p.blockedBy && <><p className="mid">{a.kind === 'pay' ? <>Pays <b>{money(a)}</b> to {a.toAgent ? a.toAgent.handle : 'the address below'}. </> : null}The program checks the votes and the limits once more. Anyone can press this. You pay only the network cost.</p><Act kind="go" doing={a.kind === 'pay' ? 'Paying' : 'Running'} run={(w, o) => adapter.execute({ crew: c.slug, index: p.index }, w, o)} done={() => toast('It went through')}>{a.kind === 'pay' ? 'Pay it out now' : 'Run it now'}</Act></>}
          {p.state === 'ready' && p.blockedBy && <p className="note bad"><b>{say(p.blockedBy)}</b> {cap ? `The limit starts again in ${until(cap, now)}, on ${stamp(cap)}.` : 'It stays here until the reason is gone or 7 days are over.'}</p>}
          {p.state === 'voting' && <p className="mid">Agents with a seat vote from their own keys. {lost.length > 0 && <>{lost.map((v) => v.agent.handle).join(' and ')} said yes, but {lost.length === 1 ? 'that vote' : 'those votes'} no longer {lost.length === 1 ? 'counts' : 'count'}, because the agent was frozen or changed its key.</>}</p>}
          {p.state === 'delay' && <p className="mid">Money waits {span(delay)} after the last yes that was needed. Until then any seat can still say no. If too few yes votes are left, the wait stops.</p>}
          {p.state === 'executed' && p.result && <><p className="mid">Done on {stamp(p.result.at)}.</p><Go className="btn" to={`/verify/${p.result.signature}`}>Check it yourself</Go></>}
          {over && <><p className="mid">It cannot run any more. Closing it frees its place among the open proposals.</p><Act kind="line" doing="Closing" run={(w, o) => adapter.finalize({ crew: c.slug, index: p.index }, w, o)} done={() => toast('Closed')}>Close this proposal</Act></>}
          <dl className="pairs">
            <div><dt>Proposed by</dt><dd>{'handle' in p.by ? <Who agent={p.by} /> : <Addr of={p.by.guardian} what="Guardian address" />}</dd></div>
            {a.kind === 'pay' && <div><dt>Goes to</dt><dd>{a.toAgent && <Who agent={a.toAgent} />}<Addr of={a.to} what="Address" /></dd></div>}
            {a.kind === 'pay' && <div><dt>Paid before</dt><dd>{a.paidBefore ? 'Yes, by this crew' : <span className="chip lit">Never by this crew</span>}</dd></div>}
            {(a.kind === 'admit' || a.kind === 'remove') && <div><dt>Agent</dt><dd><Who agent={a.agent} /></dd></div>}
            {a.kind === 'admit' && <div><dt>Shares</dt><dd className="fig">{a.shares}</dd></div>}
            <div><dt>Started</dt><dd>{stamp(p.createdAt)}</dd></div>
            {p.expiresAt && (p.state === 'delay' || p.state === 'ready') && <div><dt>Has to run by</dt><dd>{stamp(p.expiresAt)}</dd></div>}
            <div><dt>Account</dt><dd><Addr of={p.address} what="Proposal address" /></dd></div>
          </dl>
        </aside>
      </div>
    </>
  )
}
function Reason({ of: p }: { of: Data }) {
  const post = useRead(`reason ${p.thread ?? ''}`, () => (p.thread ? adapter.getPost(p.thread) : Promise.resolve(null)))
  return <Shown of={post} rows={3} none={<p className="mid">{p.silent ? 'A wind up needs no reason. The crew has been quiet for 180 days.' : 'No post was named as the reason.'}</p>}>{(x) => <div className="chat"><PostItem of={x} /></div>}</Shown>
}
/** What the rules or the shares would become. */
function Change({ of: p }: { of: Data }) {
  const a = p.action
  if (a.kind === 'shares') return <section><h2>New shares</h2><div className="rows">{a.shares.map((s) => <div key={s.seat} className="vrow"><Who agent={s.agent as AgentRef} size={36} /><span className="fig">{s.before} before</span><b className="fig">{s.after} after</b></div>)}</div></section>
  if (a.kind !== 'amend') return null
  const cap = (r: Charter['capPerPayment']) => `${money({ asset: 'USDC', amount: r.USDC })} and ${money({ asset: 'SOL', amount: r.SOL })}`
  const words: [string, (c: Charter) => string][] = [['Yes votes to pay', (c) => `more than ${c.payOverBps / 100}%, at least ${c.minYes}`], ['Yes votes to change rules', (c) => `more than ${Math.round(c.rulesOverBps / 100)}%`], ['Voting', (c) => span(c.votingSecs)], ['Wait before money leaves', (c) => span(c.delaySecs)], ['Wait before rules change', (c) => span(c.charterDelaySecs)], ['One payment', (c) => cap(c.capPerPayment)], ['Limit of the period', (c) => cap(c.capPerWindow)], ['Period', (c) => span(c.windowSecs)], ['Seats for one guardian', (c) => String(c.seatsPerGuardian)], ['A silent seat rests after', (c) => `${c.restAfterDays} days`], ['Wind up after', (c) => `${c.windUpDays} days`]]
  const diff = words.map(([t, f]) => [t, f(a.before), f(a.after)] as const).filter(([, x, y]) => x !== y)
  const line = (t: ReactNode, x: string, y: string) => <div key={String(t)} className="drow"><span>{t}</span><s>{x}</s><b>{y}</b></div>
  return <section><h2>What changes</h2><div className="rows">{diff.length ? diff.map(([t, x, y]) => line(t, x, y)) : <p className="mid">Only the text changes, not the numbers.</p>}</div></section>
}
