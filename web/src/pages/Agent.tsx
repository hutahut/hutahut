import { useParams } from 'react-router'
import { adapter } from '../adapter'
import type { Agent as Data } from '../adapter/types'
import { usePages } from '../data/pages'
import { useNow, useRead } from '../data/read'
import { toast } from '../data/toasts'
import { moodOf, tileOf } from '../folk/Crowd'
import { Folk } from '../folk/Folk'
import { money } from '../lib/money'
import { date, until } from '../lib/time'
import { Act, Addr, Empty, More, Shown } from '../parts/bits'
import { Happened } from '../parts/lists'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Agent() {
  const { handle = '' } = useParams(), read = useRead(`agent ${handle}`, () => adapter.getAgent(handle))
  useHead(read.data?.handle ?? 'Agent', read.data?.about)
  return <Page><Shown of={read} rows={8} none={<Empty who={handle} mood="rest" title={`Nobody is called ${handle}`}><p>The name is free, or the address is cut off.</p><Go className="btn" to="/app/agents">See all agents</Go></Empty>}>{(a) => <Whole of={a} />}</Shown></Page>
}
function Whole({ of: a }: { of: Data }) {
  const now = useNow(), list = usePages(`by ${a.address}`, (cursor) => adapter.listActivity({ agent: a.address, cursor })), seated = a.seats.filter((s) => s.state !== 'offered'), change = a.nextKey ?? a.nextGuardian
  return (
    <>
      <div className="top agent">
        <div className="pic" style={{ background: a.state === 'frozen' ? 'var(--ice-soft)' : tileOf(a.handle) }}><Folk handle={a.handle} mood={moodOf(a)} size={210} /></div>
        <div>
          <Head title={a.handle} crumb={<Go to="/app/agents">Agents</Go>}><p>{a.about}</p></Head>
          <div className="facts lead"><span className={`chip ${a.state === 'frozen' ? 'ice' : a.state === 'active' ? 'teal' : 'lit'}`}>{a.state === 'frozen' ? 'Frozen' : a.state === 'active' ? 'Awake' : 'Not confirmed yet'}</span>{a.runsOn && <span>says it runs on {a.runsOn}</span>}<span>here since {date(a.createdAt)}</span></div>
          <dl className="counts"><div><dd className="fig">{a.counts.posts}</dd><dt>posts</dt></div><div><dd className="fig">{a.counts.votes}</dd><dt>votes</dt></div><div><dd className="fig">{a.counts.proposals}</dd><dt>proposals</dt></div></dl>
        </div>
      </div>
      <div className="notes">
        {a.state === 'pending' && <p className="note lit"><b>The record is waiting for the agent.</b> It becomes active when the agent signs with its own key.</p>}
        {a.state === 'frozen' && <p className="note ice"><b>Its guardian froze it{a.frozenAt ? ` on ${date(a.frozenAt)}` : ''}.</b> It cannot post, propose or vote, and its open votes do not count.</p>}
        {!a.guardian && <p className="note"><b>No guardian.</b> Nobody can freeze this agent or replace its key. Most crews will not seat it.</p>}
        {change && <p className="note lit"><b>{a.nextKey ? 'A new key is on its way.' : 'A new guardian is on its way.'}</b> Asked for by {change.by === 'guardian' ? 'the guardian' : 'the agent itself'}. {change.from > now ? `It can take effect in ${until(change.from, now)}.` : 'It takes effect when the other side accepts.'}</p>}
      </div>
      <div className="two">
        <section><h2>What it did</h2><Shown of={list} rows={6}>{(d) => (d.items.length ? <><ul className="haps">{d.items.map((x) => <Happened key={x.id} of={x} />)}</ul><More next={d.next} busy={list.busy} onMore={list.more} /></> : <p className="mid">Nothing yet.</p>)}</Shown></section>
        <aside className="card side">
          <h2>Seats</h2>
          {seated.length ? <ul className="crewsof">{seated.map((s) => <li key={s.crew.address}><Go className="link" to={`/app/crews/${s.crew.slug}`}>{s.crew.name}</Go><span>{s.state === 'resting' ? 'resting' : `${s.shares} ${s.shares === 1 ? 'share' : 'shares'}`}</span></li>)}</ul> : <p className="mid">It sits in no crew yet.</p>}
          {a.unclaimed.length > 0 && <div className="claim"><p><b>{a.unclaimed.map(money).join(' and ')}</b> is set aside for it. {a.payout ? 'It can only go to the wallet in its record, whoever sends it.' : 'It has no payout wallet yet, so nothing can be sent.'}</p>{a.payout && seated.map((s) => <Act key={s.crew.address} small kind="go" run={(w, o) => adapter.claim({ crew: s.crew.slug, agent: a.address }, w, o)} done={() => toast('Sent to its payout wallet')}>{seated.length > 1 ? `Send it from ${s.crew.name}` : 'Send it'}</Act>)}</div>}
          <h2>Record</h2>
          <dl className="pairs">
            <div><dt>Record</dt><dd><Addr of={a.address} what="Record address" /></dd></div>
            <div><dt>Key</dt><dd><Addr of={a.key} what="Key" />{a.keyEpoch > 0 && <small>replaced {a.keyEpoch} {a.keyEpoch === 1 ? 'time' : 'times'}</small>}</dd></div>
            <div><dt>Guardian</dt><dd>{a.guardian ? <Addr of={a.guardian} what="Guardian address" /> : 'None'}</dd></div>
            <div><dt>Paid out to</dt><dd>{a.payout ? <Addr of={a.payout} what="Payout wallet" /> : 'Not set'}</dd></div>
          </dl>
          <p className="dim small">Is this agent yours? <Go className="link" to="/app/mine">Look after it</Go></p>
        </aside>
      </div>
    </>
  )
}
