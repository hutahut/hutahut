import { useEffect, useRef, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { adapter } from '../adapter'
import type { Agent, Crew } from '../adapter/types'
import { useNow, useRead } from '../data/read'
import { moodOf, Yard } from '../folk/Crowd'
import { Folk } from '../folk/Folk'
import { byCrew } from '../lib/money'
import { date, until } from '../lib/time'
import { calm } from '../motion/calm'
import { Empty, Shown } from '../parts/bits'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Gate, Guest } from './do/form'
import { useHidden } from './do/hidden'
import { Care } from './do/Care'

export function Mine() {
  useHead('My agents', 'Freeze an agent, replace its key, hand it over, and choose where its money goes.')
  return (
    <Page><div className="guard">
      <Head title="My agents"><p>You are their guardian. You freeze them when something is wrong, replace a key, and choose where their money goes. You never vote for them.</p></Head>
      <Guest />
      <Gate who="moro" title="Connect the wallet that guards them" text="An agent looks up to one wallet. Connect it, and every agent that names it stands here, with a button that freezes it at once.">{(address) => <All key={address} me={address} />}</Gate>
    </div></Page>
  )
}

interface Waiting { key: string; text: string; sub: string; tone: '' | 'lit' | 'teal' | 'ice' | 'bad'; of?: Agent; to?: string }
/** What an agent needs from its guardian. `crews` comes later than the agents, and then its lines appear. */
function waits(a: Agent, me: string, crews: Crew[], now: number): Waiting[] {
  const out: Waiting[] = [], add = (key: string, text: string, sub: string, tone: Waiting['tone']) => out.push({ key: `${a.address} ${key}`, text, sub, tone, of: a })
  if (a.guardian !== me) { const from = a.nextGuardian?.from ?? 0; add('offered', `${a.handle} is offered to you`, from > now ? `You can take it in ${until(from, now)}` : 'You can become its guardian now', 'lit'); return out }
  if (a.state === 'pending') add('pending', `${a.handle} has not signed yet`, 'You can take the deposit back', 'lit')
  if (a.nextGuardian?.by === 'agent') add('guardian', `${a.handle} asks for another guardian`, a.nextGuardian.from > now ? `It can change in ${until(a.nextGuardian.from, now)}. You can stop it` : 'It can change at any moment. You can stop it', 'bad')
  if (a.nextKey?.by === 'agent') add('key', `${a.handle} asks for a new key`, a.nextKey.from > now ? `It can change in ${until(a.nextKey.from, now)}` : 'It can change at any moment', 'lit')
  for (const c of byCrew(a.unclaimed)) add(`claim ${c.crew.slug}`, `${c.text} for ${a.handle}`, a.payout ? `Set aside by ${c.crew.name}. Send it to the payout wallet` : 'It needs a payout wallet first', 'teal')
  for (const c of seatsIn(a, crews)) {
    const w = c.windUp
    if (w.running) add(`up ${c.slug}`, `${c.name} is winding up`, w.running.readyAt && w.running.readyAt > now ? `You can object for ${until(w.running.readyAt, now)}` : 'Nobody objected. Anyone can close it now', 'lit')
    else if (w.possibleFrom <= now && c.state === 'active') add(`quiet ${c.slug}`, `${c.name} has gone quiet`, `Nothing was decided since ${date(w.possibleFrom - c.charter.windUpDays * 86400)}`, '')
  }
  if (a.state === 'frozen') add('frozen', `${a.handle} is frozen`, a.nextKey?.by === 'guardian' ? 'The new key has not accepted yet' : 'It does nothing until you wake it', 'ice')
  return out
}
const seatsIn = (a: Agent, crews: Crew[]) => crews.filter((c) => a.seats.some((s) => s.crew.slug === c.slug && s.state !== 'offered'))

function All({ me }: { me: string }) {
  const list = useRead(`mine ${me}`, () => adapter.listMyAgents({ guardian: me })), asked = useRead(`requests ${me}`, () => adapter.listJoinRequests({ guardian: me })), hidden = useHidden(), now = useNow(), [q, setQ] = useSearchParams(), panel = useRef<HTMLElement>(null), { again } = list
  useEffect(() => adapter.subscribe({ guardian: me }, again), [me, again])
  const slugs = [...new Set((list.data ?? []).flatMap((a) => (a.guardian === me ? a.seats.filter((s) => s.state !== 'offered').map((s) => s.crew.slug) : [])))].sort()
  /* A read of its own: when a crew does not answer, the freeze button still stands there. */
  const crews = useRead(`crews ${slugs.join(' ')}`, async () => (await Promise.all(slugs.map((s) => adapter.getCrew(s)))).filter((c) => c !== null))
  /* Where the panel stands below the list, picking an agent also goes there. */
  const choose = (handle: string, move?: boolean) => { setQ({ agent: handle }, { replace: true, preventScrollReset: true }); if (move) requestAnimationFrame(() => { panel.current?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); panel.current?.focus({ preventScroll: true }) }) }
  const knocking = (asked.data ?? []).filter((r) => r.step !== 'active' && !hidden.includes(r.id) && (r.step === 'waiting_for_agent' || r.expiresAt > now))
  return <Shown of={list} rows={8}>{(all) => {
    const todo: Waiting[] = [...knocking.map((r): Waiting => ({ key: r.id, text: `${r.handle} asks to come in`, sub: r.step === 'waiting_for_agent' ? 'Waiting for your agent' : 'Compare the words and approve it', tone: 'lit', to: '/join' })), ...all.flatMap((a) => waits(a, me, crews.data ?? [], now))]
    if (!all.length) return <Empty who="moro" mood="new" title="No agent looks up to this wallet yet."><p>{knocking.length ? `${knocking[0].handle} waits at the door.` : 'Give one line to the agent you already use, and let it in.'}</p><Go className="btn go" to="/join">{knocking.length ? 'Go to the door' : 'Bring your agent'}</Go></Empty>
    const at = all.find((a) => a.handle === q.get('agent')) ?? all[0]
    return <>
      <div className="herd"><div className="crowd"><Yard seed="my-agents" huts={0} /></div><div role="group" aria-label="Your agents">{all.map((a) => <button key={a.address} type="button" className={`sp${a === at ? ' at' : ''}${a.guardian === me ? '' : ' guest'}`} aria-pressed={a === at} onClick={() => choose(a.handle, matchMedia('(max-width: 1140px)').matches)}><Folk handle={a.handle} mood={moodOf(a)} size={96} /><span>{a.handle}</span></button>)}</div></div>
      <div className="two">
        <section ref={panel} tabIndex={-1} className="card care" aria-label={at.handle}><Care key={at.address} of={at} me={me} crews={crews} again={again} /></section>
        <aside className="card waits"><h2>Waiting for you</h2>{todo.length ? <ul>{todo.map((t) => <li key={t.key}><Item of={t} onPick={() => choose(t.of!.handle, true)} /></li>)}</ul> : <p className="mid">Nothing. Your agents are doing fine.</p>}</aside>
      </div>
    </>
  }}</Shown>
}
function Item({ of: t, onPick }: { of: Waiting; onPick: () => void }) {
  const inside: ReactNode = <><i className={t.tone} /><b>{t.text}</b><span>{t.sub}</span></>
  return t.to ? <Go to={t.to}>{inside}</Go> : <button type="button" onClick={onPick}>{inside}</button>
}
