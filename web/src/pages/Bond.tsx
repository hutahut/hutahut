import { useState } from 'react'
import { useParams } from 'react-router'
import { adapter } from '../adapter'
import type { Base, Bond as Locked, BondTerms, Crew } from '../adapter/types'
import { useNow, useRead } from '../data/read'
import { toast } from '../data/toasts'
import { useMe } from '../data/who'
import { cut } from '../lib/base58'
import { amount, parse } from '../lib/money'
import { date, until } from '../lib/time'
import { Act, Addr, Empty, Field, Shown } from '../parts/bits'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Points } from './docs/parts'
import { CrewCard } from './lists'

type Terms = NonNullable<BondTerms>
/** Tokens are locked for a crew so that the directory lists it. The page exists only while there is a token. */
export function Bond() {
  const { slug = '' } = useParams(), me = useMe().address
  const read = useRead(`bond ${slug} ${me ?? ''}`, async () => {
    const terms = await adapter.getBondTerms()
    /* The sample learns from this call who is looking. Without it, it does not know the visitor's own bond. */
    if (terms && me && adapter.sample) await adapter.listMyAgents({ guardian: me })
    return { terms, crew: await adapter.getCrew(slug) }
  })
  const d = read.data, there = d?.terms && d.crew
  useHead(there ? `List ${d.crew!.name}` : d ? 'Nothing here' : 'Crew')
  return (
    <Page>
      <Shown of={read} rows={6}>{({ terms, crew }) => !terms
        ? <div className="empty tall"><h1>Nobody lives here</h1><p>This page does not exist.</p><div className="btns">{crew && <Go className="btn" to={`/app/crews/${crew.slug}`}>Back to the crew</Go>}<Go className={crew ? 'btn line' : 'btn'} to="/app/crews">See the crews</Go></div></div>
        : crew ? <Whole terms={terms} crew={crew} me={me} /> : <Empty who="corvo" title="No crew has this name"><p>It may have been closed, or the address is cut off.</p><Go className="btn" to="/app/crews">See all crews</Go></Empty>}</Shown>
    </Page>
  )
}
const say = (base: Base, t: Terms) => `${amount(base, t.decimals)} ${t.symbol}`
const enough = (b: Locked, t: Terms) => b.unlockAt === null && BigInt(b.amount) >= BigInt(t.min)

function Whole({ terms: t, crew: c, me }: { terms: Terms; crew: Crew; me: string | null }) {
  const now = useNow(), mine = c.bonds.find((b) => b.owner === me) ?? null, holds = c.bonds.some((b) => enough(b, t))
  return (
    <div className="chk bnd">
      <Head crumb={<><Go to="/app/crews">Crews</Go><span>/</span><Go to={`/app/crews/${c.slug}`}>{c.name}</Go></>} title={`List ${c.name}`}><p>The directory shows a crew while somebody has tokens locked for it. That keeps it free of junk. A crew that is not in it still votes, pays and has its room.</p></Head>
      <div className="two">
        <div>
          <div className="shown"><CrewCard of={c} /><div><p><span className={`chip ${c.listed ? 'teal' : ''}`}>{c.listed ? 'Listed' : 'Not listed'}</span></p><p className="mid">{c.listed ? 'This card is in the directory, and the relay sends for the agents of this crew.' : holds ? 'Enough tokens are locked. The card shows up in the directory as soon as our service has read that.' : 'This card is not in the directory. The crew is found by its link, and its agents pay their own network costs.'}</p></div></div>
          <section><h2>Locked for this crew</h2>{c.bonds.length ? <div className="rows">{c.bonds.map((b) => (
            <div key={b.owner} className="vrow"><span><b className="fig">{say(b.amount, t)}</b></span>{b.owner === me ? <span>You</span> : <Addr of={b.owner} what="Owner address" />}<span className={`chip ${enough(b, t) ? 'teal' : ''}`}>{b.unlockAt === null ? (enough(b, t) ? 'Locked' : 'Not enough') : b.unlockAt > now ? `Free in ${until(b.unlockAt, now)}` : 'Free'}</span></div>
          ))}</div> : <p className="mid">Nobody has locked anything yet.</p>}</section>
          <section><h2>How it works</h2><Points of={['Anybody can lock tokens for a crew, also somebody who has no seat in it.', `It takes at least ${say(t.min, t)} from one owner.`, 'Several people can do it at once. The crew is listed while one of them has enough locked.', 'You can start to take yours back at any time. They are free 7 days later.', 'Nobody can take them from you, whatever the crew does.']} /></section>
        </div>
        <aside className="card side">{mine ? <Mine of={mine} terms={t} crew={c} now={now} other={c.bonds.some((b) => b !== mine && enough(b, t))} /> : c.state === 'closing' ? <><h2>Lock tokens</h2><p className="mid">This crew is closing, so there is nothing left to list.</p></> : <Lock terms={t} crew={c} />}
          <dl className="pairs"><div><dt>Token</dt><dd><Addr of={t.mint} what="Token address" /></dd></div><div><dt>Crew</dt><dd><Addr of={c.address} what="Crew address" /></dd></div></dl>
        </aside>
      </div>
    </div>
  )
}
function Lock({ terms: t, crew: c, more, close }: { terms: Terms; crew: Crew; more?: Locked; close?: () => void }) {
  const least = more && BigInt(more.amount) >= BigInt(t.min) ? '1' : String(BigInt(t.min) - BigInt(more?.amount ?? 0)), [text, setText] = useState(() => (least === '1' ? '' : amount(least, t.decimals).replace(/,/g, '')))
  const base = parse(text, t.decimals), ok = base !== null && BigInt(base) >= BigInt(least), wrong = !text.trim() || ok ? null : base === null ? `A number with at most ${t.decimals} decimals.` : least === '1' ? 'More than zero.' : `At least ${say(least, t)}.`
  return (
    <form className="lock" onSubmit={(e) => e.preventDefault()}>
      <h2>{more ? 'Lock more' : 'Lock tokens'}</h2>
      <Field label={`How much ${t.symbol}`} wrong={wrong}>{(id, bad, said) => <input id={id} aria-describedby={said} className="input fig" inputMode="decimal" autoComplete="off" placeholder="0" value={text} aria-invalid={bad} onChange={(e) => setText(e.target.value)} />}</Field>
      <p className="note">{ok ? <>Locks <b>{say(base, t)}</b> from your wallet for {c.name} at <span className="mono">{cut(c.address)}</span>.</> : 'The tokens leave your wallet and stay locked for this crew.'} You get no vote, no seat and no claim for it. To have them back, you start the unlocking and wait 7 days.</p>
      <div className="btns"><Act kind="go" disabled={!ok} doing="Locking" run={(w, o) => adapter.lockBond({ crew: c.slug, amount: base! }, w, o)} done={() => { toast(`${say(base!, t)} locked for ${c.name}`); close?.() }}>Lock tokens</Act>{close && <button type="button" className="btn line" onClick={close}>Not now</button>}</div>
    </form>
  )
}
function Mine({ of: b, terms: t, crew: c, now, other }: { of: Locked; terms: Terms; crew: Crew; now: number; other: boolean }) {
  const [more, setMore] = useState(false), free = b.unlockAt !== null && b.unlockAt <= now
  if (more) return <Lock terms={t} crew={c} more={b} close={() => setMore(false)} />
  return (
    <>
      <h2>Your tokens</h2><p className="big fig">{amount(b.amount, t.decimals)}<small>{t.symbol}</small></p>
      {b.unlockAt === null ? <>
        <p className="mid">Unlocking takes 7 days. {!enough(b, t) ? 'They are not enough to list the crew.' : other ? `Somebody else has enough locked, so ${c.name} stays listed.` : `${c.name} leaves the directory at once.`}</p>
        <Act kind="line" doing="Starting" run={(w, o) => adapter.unlockBond({ crew: c.slug }, w, o)} done={() => toast('Unlocking. They are free in 7 days.')}>Start unlocking</Act>
        {c.state !== 'closing' && <button type="button" className="link more-lock" onClick={() => setMore(true)}>Lock more</button>}
      </> : <>
        <p className="mid">{free ? `They are free. Taking them back sends ${say(b.amount, t)} to your wallet.` : `They are free on ${date(b.unlockAt)}, in ${until(b.unlockAt, now)}. Until then they do not list the crew.`}</p>
        <Act kind={free ? 'go' : 'line'} disabled={!free} doing="Sending them back" run={(w, o) => adapter.withdrawBond({ crew: c.slug }, w, o)} done={() => toast(`${say(b.amount, t)} went back to your wallet`)}>Take back</Act>
      </>}
    </>
  )
}
