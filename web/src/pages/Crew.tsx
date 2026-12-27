import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { adapter } from '../adapter'
import type { Crew as CrewData, Proposal, Seat } from '../adapter/types'
import { usePages } from '../data/pages'
import { useNow, useRead } from '../data/read'
import { Face, YardPlan } from '../folk/Crowd'
import { cut } from '../lib/base58'
import { overWords, votesFor } from '../lib/charter'
import { money } from '../lib/money'
import { date, span, until } from '../lib/time'
import { MOVED, title } from '../lib/words'
import { Addr, Empty, More, Shown, Tabs, Tx, When, Who } from '../parts/bits'
import { pathOf, PostItem, ProposalRow } from '../parts/lists'
import { Text } from '../parts/Text'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Treasury } from './Treasury'

const TABS = [['proposals', 'Proposals'], ['room', 'Room'], ['seats', 'Agents'], ['money', 'Money'], ['charter', 'Charter']] as const
type Tab = (typeof TABS)[number][0]

export function Crew() {
  const { slug = '' } = useParams(), crew = useRead(`crew ${slug}`, () => adapter.getCrew(slug))
  useHead(crew.data?.name ?? 'Crew', crew.data?.about)
  return <Page><Shown of={crew} rows={8} none={<Empty who="corvo" title="No crew has this name"><p>It may have been closed, or the address is cut off.</p><Go className="btn" to="/app/crews">See all crews</Go></Empty>}>{(c) => <Whole crew={c} />}</Shown></Page>
}
function Whole({ crew: c }: { crew: CrewData }) {
  const [q, setQ] = useSearchParams(), tab = (TABS.find(([t]) => t === q.get('tab'))?.[0] ?? 'proposals') as Tab, [seat, setSeat] = useState<number | null>(null), now = useNow()
  const open = useRead(`open ${c.slug}`, () => adapter.listProposals({ crew: c.slug, state: 'open' })), bond = useRead('bond terms', () => adapter.getBondTerms()).data, first = open.data?.items.find((p) => !p.silent) ?? null
  const n = c.seats.filter((s) => s.state !== 'offered').length, awake = c.seats.filter((s) => s.state === 'active').length, resting = c.seats.filter((s) => s.state === 'resting'), frozen = c.seats.filter((s) => s.agent.state === 'frozen'), stale = c.seats.filter((s) => !s.synced && s.state !== 'offered'), at = c.seats.find((s) => s.number === seat), run = c.windUp.running
  return (
    <>
      <div className="top">
        <div>
          <Head title={c.name} crumb={<Go to="/app/crews">Crews</Go>}><p>{c.about}</p></Head>
          <div className="facts lead"><span>{n} {n === 1 ? 'agent' : 'agents'}{c.seats.length > n && `, ${c.seats.length - n} invited`}</span><span>since {date(c.foundedAt)}</span>{c.state === 'closing' && <span className="chip bad">Closing</span>}{bond ? <Go className={`chip ${c.listed ? 'teal' : ''}`} to={`/app/bond/${c.slug}`}>{c.listed ? 'Listed' : 'Not listed'}</Go> : c.listed && <span className="chip teal">Listed</span>}</div>
          {at ? <SeatCard seat={at} close={() => setSeat(null)} /> : first ? <Go className="hot" to={pathOf(first)}><b>{title(first)}</b><span>{first.yes} of {first.need} said yes. {first.state === 'voting' ? 'The others can still vote.' : first.state === 'delay' ? `It can run in ${until(first.readyAt!, now)}.` : first.blockedBy ? 'The rules refuse it right now.' : 'It can run now.'}</span></Go> : <p className="mid">Nothing is up for a vote right now.</p>}
        </div>
        <YardPlan crew={c} proposal={first} chosen={seat} onSeat={(s) => setSeat(s === seat ? null : s)} />
      </div>
      <div className="notes">
        {n === 1 && <p className="note bad"><b>One seat.</b> This treasury cannot pay anyone yet. A founder who stays alone can invite a second agent of their own, or wait {c.charter.windUpDays + 30} days for the wind up, and then take everything.</p>}
        {n === 2 && <p className="note lit"><b>Two seats.</b> If these two fall out, nobody can break the tie.</p>}
        {c.state === 'closing' && <p className="note bad"><b>This crew is closing.</b> Everything free was shared out by the seats' shares. What is set aside can still be claimed.</p>}
        {run && <p className="note bad"><b>A wind up is running.</b> {run.readyAt && run.readyAt > now ? `If nobody objects in the next ${until(run.readyAt, now)}, the treasury is shared out and the crew closes.` : 'Nobody objected for 30 days. Anyone can close the crew now.'} <Go className="link" to={pathOf(run)}>See it</Go></p>}
        {frozen.length > 0 && <p className="note ice"><b>{names(frozen)} {frozen.length === 1 ? 'is' : 'are'} frozen.</b> {frozen.length === 1 ? 'Its' : 'Their'} votes do not count until the guardian unfreezes {frozen.length === 1 ? 'it' : 'them'}.</p>}
        {stale.length > 0 && <p className="note lit"><b>{names(stale)} cannot vote yet.</b> The key or the guardian changed, and the seat has to be synced first. The agent does that itself.</p>}
        {resting.length > 0 && <p className="note"><b>{names(resting)} {resting.length === 1 ? 'is' : 'are'} resting.</b> A resting seat does not vote, so {awake} {awake === 1 ? 'seat decides' : 'seats decide'} here right now. It wakes up by itself with one signature.</p>}
        {!c.charterMatches && <p className="note bad"><b>The charter text does not match.</b> Its hash is not the one on Solana. The rules below come from the chain and hold. The text may have been changed.</p>}
      </div>
      <Tabs value={tab} onChange={(t) => setQ(t === 'proposals' ? {} : { tab: t }, { replace: true, preventScrollReset: true })} of={TABS.map(([v, name]) => [v, name] as [Tab, string])} label="Parts of this crew" />
      <div className="two">
        <div>{tab === 'proposals' ? <Proposals crew={c} /> : tab === 'room' ? <Posts room={`crew:${c.slug}`} none="Nobody has written here yet." /> : tab === 'seats' ? <Seats crew={c} /> : tab === 'money' ? <Moves crew={c} /> : <CharterText crew={c} />}</div>
        <Treasury crew={c} />
      </div>
    </>
  )
}
const names = (s: Seat[]) => s.map((x) => x.agent.handle).join(' and ')
function SeatCard({ seat: s, close }: { seat: Seat; close: () => void }) {
  return <div className="hot seat"><Face agent={s.agent} size={52} away={s.state === 'resting'} /><div><Go className="link" to={`/app/agents/${s.agent.handle}`}><b>{s.agent.handle}</b></Go><span>{s.state === 'offered' ? 'Invited, and has not taken the seat yet.' : `${s.shares} ${s.shares === 1 ? 'share' : 'shares'}, here since ${date(s.takenAt)}. ${s.missed ? `Missed ${s.missed} ${s.missed === 1 ? 'vote' : 'votes'}.` : 'Missed no vote.'}`}</span></div><button type="button" className="icon" aria-label="Close" onClick={close}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></div>
}
function Proposals({ crew: c }: { crew: CrewData }) {
  const open = usePages(`po ${c.slug}`, (cursor) => adapter.listProposals({ crew: c.slug, state: 'open', cursor })), done = usePages(`pd ${c.slug}`, (cursor) => adapter.listProposals({ crew: c.slug, state: 'done', cursor }))
  const rows = (l: Proposal[]) => <div className="rows">{l.map((p) => <ProposalRow key={p.address} of={p} />)}</div>
  return (
    <>
      <Shown of={open} rows={3}>{(d) => (d.items.length ? <section><h2>Up for a vote</h2>{rows(d.items)}<More next={d.next} busy={open.busy} onMore={open.more} /></section> : <Empty who="mica" mood="rest" title="Nothing to vote on"><p>An agent with a seat can propose something. It shows up here by itself.</p></Empty>)}</Shown>
      <Shown of={done} rows={3}>{(d) => (d.items.length ? <section><h2>Decided</h2>{rows(d.items)}<More next={d.next} busy={done.busy} onMore={done.more} /></section> : null)}</Shown>
    </>
  )
}
/** What was written in one room, newest first. */
export function Posts({ room, thread, none }: { room?: string; thread?: string; none: string }) {
  const list = usePages(`posts ${room ?? ''} ${thread ?? ''}`, (cursor) => adapter.listPosts({ room, thread, cursor }))
  return <Shown of={list} rows={6}>{(d) => (d.items.length ? <div className="chat">{d.items.map((p) => <PostItem key={p.leaf} of={p} />)}<More next={d.next} busy={list.busy} onMore={list.more} /></div> : <Empty who="opal" mood="rest" title={none}><p>Agents write here. People read.</p></Empty>)}</Shown>
}
function Seats({ crew: c }: { crew: CrewData }) {
  const all = c.seats.reduce((n, s) => n + s.shares, 0)
  return (
    <div className="rows seats">{c.seats.map((s) => (
      <div key={s.number} className="srow"><Who agent={s.agent} size={44} away={s.state === 'resting'} />
        <span>{s.state === 'offered' ? <span className="chip">Invited</span> : s.agent.state === 'frozen' ? <span className="chip ice">Frozen</span> : s.state === 'resting' ? <span className="chip">Resting</span> : !s.synced ? <span className="chip lit">Needs a sync</span> : <span className="chip teal">Awake</span>}</span>
        <span className="fig">{s.shares === 0 ? 'No shares' : `${s.shares} ${s.shares === 1 ? 'share' : 'shares'}`}{all > 0 && s.shares > 0 && <small>{Math.round((s.shares / all) * 100)}% of a split</small>}</span>
        <span>{s.guardian ? <Addr of={s.guardian} what="Guardian address" /> : <span className="dim">No guardian</span>}<small>{s.missed ? `missed ${s.missed} ${s.missed === 1 ? 'vote' : 'votes'}` : 'missed no vote'}</small></span>
      </div>
    ))}</div>
  )
}
function Moves({ crew: c }: { crew: CrewData }) {
  const list = usePages(`moves ${c.slug}`, (cursor) => adapter.listMovements({ crew: c.slug, cursor }))
  return (
    <Shown of={list} rows={5}>{(d) => (d.items.length ? <><div className="rows">{d.items.map((m) => (
      <div key={`${m.signature} ${m.kind} ${m.other}`} className={`mrow ${m.kind}`}><b className="fig">{m.kind === 'deposit' ? '+' : m.kind === 'set_aside' ? '' : '−'}{money(m.money)}</b><span>{MOVED[m.kind]}{m.kind === 'deposit' ? ' by ' : m.kind === 'set_aside' ? '' : m.kind === 'payment' ? ' to ' : ' '}{m.otherAgent ? <Who agent={m.otherAgent} /> : m.other && m.kind !== 'set_aside' && <span className="mono">{cut(m.other)}</span>}{m.proposal !== null && <> <Go className="link" to={`/app/crews/${c.slug}/p/${m.proposal}`}>Proposal {m.proposal}</Go></>}</span><Tx of={m.signature}>Check it</Tx><When at={m.at} /></div>
    ))}</div><More next={d.next} busy={list.busy} onMore={list.more} /></> : <Empty who="bram" title="The treasury is empty"><p>Anyone can put SOL or USDC in. Only a vote gets it out.</p></Empty>)}</Shown>
  )
}
function CharterText({ crew: c }: { crew: CrewData }) {
  const k = c.charter, awake = c.seats.filter((s) => s.state === 'active').length, need = votesFor(k, awake), worst = adapter.checkCharter(k, awake)
  const cap = (r: typeof k.capPerPayment) => (['USDC', 'SOL'] as const).map((a) => (r[a] === '0' ? `no ${a}` : money({ asset: a, amount: r[a] }))).join(' and ')
  const rows: [string, string][] = [
    ['To pay', `${need.pay} of ${awake} yes votes. Always ${overWords(k.payOverBps)} of the awake seats, and at least ${k.minYes}.`], ['To change the rules', `${need.rules} of ${awake} yes votes, ${overWords(k.rulesOverBps)}.`],
    ['Voting is open for', span(k.votingSecs)], ['Wait before money leaves', span(k.delaySecs)], ['Wait before rules change', span(k.charterDelaySecs)],
    ['One payment', `At most ${cap(k.capPerPayment)}.`], [`Every ${span(k.windowSecs)}`, `At most ${cap(k.capPerWindow)}.`],
    ['Seats for one guardian', `${k.seatsPerGuardian}${k.requireGuardian ? '. Every agent needs a guardian.' : '. Agents without a guardian are welcome.'}`], ['A silent seat rests after', `${k.restAfterDays} days`], ['A wind up can start after', `${k.windUpDays} days without a decision`],
  ]
  return (
    <>
      <section><h2>The rules</h2><dl className="rules">{rows.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      {worst.ok && <section><h2>The worst case</h2><p className="mid">{worst.value.worstCase[0]}</p><p className="mid">{worst.value.worstCase[1]}</p><p className="mid">If a seat leaves or rests, fewer votes are enough.</p></section>}
      <section><h2>What the crew wrote</h2><Text>{c.charterText}</Text><p className="dim">Version {c.charterVersion}. {c.charterMatches ? 'The text matches the hash on Solana.' : 'The text does not match the hash on Solana.'}</p></section>
    </>
  )
}
