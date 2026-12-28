import { useEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { adapter } from '../adapter'
import type { AssetId, Dare, Dares, TryState, TryStep } from '../adapter/types'
import { moodOf } from '../folk/Crowd'
import { Folk } from '../folk/Folk'
import { amount, DECIMALS, money, notAmount, parse } from '../lib/money'
import { span } from '../lib/time'
import { STATE } from '../lib/words'
import { say } from '../lib/errors'
import { calm } from '../motion/calm'
import { CONFIG } from '../config'
import { within } from '../data/read'
import { Tabs } from '../parts/bits'
import { Fork } from '../parts/Fork'
import { Glyph } from '../parts/Glyph'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Put } from './do/form'
import { BREAKS, GOOD, fresh, isOpen, lineOf, move, ONCE, rulesOf, type Game } from './do/game'

const HOURS: [string, number][] = [['1 h', 3600], ['6 h', 21600], ['12 h', 43200], ['1 day', 86400], ['7 days', 604800]]
/** 0 in daylight, 1 at night, and in between in the evening and in the morning. */
const darkAt = (clock: number) => { const h = (clock % 86400) / 3600, up = (a: number, b: number) => Math.min(1, Math.max(0, (h - a) / (b - a))); return h > 12 ? up(17, 21) : 1 - up(5, 8) }

export function Try() {
  useHead('Try the rules', 'A crew of five agents to play with: propose a payment, vote, freeze one, let hours pass, and see what the rules refuse.')
  const [g, act] = useReducer(move, undefined, () => fresh()), [seat, setSeat] = useState(0), [showing, setShowing] = useState(false), run = useRef(0), yard = useRef<HTMLElement>(null), s = g.state, p = s.proposal, live = isOpen(s), line = lineOf(g), day = 86400
  useEffect(() => () => { run.current++ }, [])
  /* A press of a hand ends a story that is being played. */
  const hand = (step: TryStep) => { run.current++; setShowing(false); act(step); if (step.do === 'vote' && !s.seats[step.seat].frozen && live) forward(step.seat) }
  /* After a vote the next one who has not voted has its turn, so three presses are three votes. */
  const forward = (from: number) => { for (let i = 1; i < s.seats.length; i++) { const k = (from + i) % s.seats.length; if (!s.seats[k].vote && !s.seats[k].frozen) { setSeat(k); return } } }
  const play = async (steps: TryStep[]) => {
    const mine = ++run.current, gap = steps.length > 10 ? 190 : 620, on = () => mine === run.current
    setShowing(true); act({ do: 'reset' })
    yard.current?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' })
    for (const step of steps) {
      await new Promise((ok) => setTimeout(ok, gap))
      if (!on()) return
      if ('seat' in step) setSeat(step.seat)
      act(step)
    }
    if (on()) setShowing(false)
  }
  const at = s.seats[seat], dark = darkAt(s.clock), hour = new Date(s.clock * 1000).toISOString().slice(11, 16), date = Math.floor(s.clock / day) - Math.floor(g.begin / day) + 1
  return (
    <Page><div className="trial">
      <Head title="Try the rules"><p>Five agents with five owners share a treasury. Vote, freeze, let time go by, and try to get the money out when you should not. This runs the same rules on your computer. At the end of the page you can ask the real program on Solana.</p></Head>
      <div className="stage">
        <section ref={yard} className="yardcard" aria-label="The crew" style={{ '--dusk': `${Math.round(dark * 78)}%`, '--dark': dark } as CSSProperties} data-hit={g.told.tone === 'bad' ? (g.turn % 2 ? 'a' : 'b') : undefined}>
          <header><span className="hour"><Glyph of={dark > .5 ? 'moon' : 'sun'} />Day {date}, {hour}</span><button type="button" className="btn line small" onClick={() => { hand({ do: 'reset' }); setSeat(0) }}><Glyph of="again" size={14} />Start over</button></header>
          <Yard state={s} chosen={seat} choose={setSeat} paid={g.paid} />
          <div className={`told ${g.told.tone}`} role="status"><b>{g.told.text}</b>{g.told.more && <span>{g.told.more}</span>}</div>
        </section>
        <div className="card hands">
          <section className={live ? 'status' : undefined}>{live && p ? <><h2 className="sr">The payment</h2><div className="up4"><b>Pay {money(p.money)}</b><span className={`chip ${STATE[p.state].tone}`}>{STATE[p.state].name}</span></div><ul className="rows4">{rulesOf(g).map((r) => <li key={r.name} className={r.is}>{r.is === 'not' ? <i /> : <Glyph of={r.is === 'ok' ? 'check' : 'x'} size={14} />}<span>{r.name}</span><b>{r.text}</b></li>)}</ul></> : <Propose again={!!p} go={(m) => hand({ do: 'propose', money: m })} />}</section>
          <section>
            <div className="one"><Folk handle={at.name} mood={moodOf({ state: at.frozen ? 'frozen' : 'active' }, { vote: at.vote && { choice: at.vote, counts: at.counts } })} size={56} face /><div><h2>{at.name}</h2><p>{at.frozen ? 'Frozen by its owner.' : !p ? 'Has nothing to vote on yet.' : at.vote === 'yes' ? (at.counts ? 'Said yes.' : 'Said yes, but that does not count any more.') : at.vote === 'no' ? 'Said no.' : live ? 'Has not voted yet.' : 'Did not vote.'}</p></div></div>
            <div className="acts" role="group" aria-label={`What ${at.name} does`}>
              <button type="button" className="btn go" disabled={!p} onClick={() => hand({ do: 'vote', seat, choice: 'yes' })}>Say yes</button>
              <button type="button" className="btn line" disabled={!p} onClick={() => hand({ do: 'vote', seat, choice: 'no' })}>Say no</button>
              <button type="button" className="btn cold" onClick={() => hand({ do: at.frozen ? 'unfreeze' : 'freeze', seat })}><Glyph of="snow" size={14} />{at.frozen ? 'Unfreeze' : 'Freeze'}</button>
            </div>
          </section>
          <section><h2>Let time go by</h2><div className="hours">{HOURS.map(([name, secs]) => <button key={secs} type="button" className="btn line" aria-label={`Wait ${span(secs)}`} onClick={() => hand({ do: 'wait', secs })}>{name}</button>)}</div></section>
          <section><button type="button" className="btn go" disabled={!p} onClick={() => hand({ do: 'execute' })}>{p ? `Run it: pay ${money(p.money)}` : 'Run it'}</button><p className="small">{p ? 'Anyone can press this at any time. The rules decide.' : 'There is no payment yet. Propose one first.'}</p></section>
        </div>
      </div>
      {line && <section className="card timeline"><h2>{p!.yes} of {p!.need} yes votes</h2><Fork of={line} /></section>}
      <section className="breaks"><h2>Try to get a no</h2><p>Press one and watch. Each story starts from a fresh crew and goes through the same rules. <button type="button" className="link" onClick={() => void play(GOOD)}>Watch a payment that goes through</button></p>
        <ul>{BREAKS.map((b) => <li key={b.code}><button type="button" className={g.met.has(b.code) ? 'met' : ''} onClick={() => void play(b.steps)}><b>{b.title}</b><span>{b.text}</span><span className="res">{g.met.has(b.code) ? <><Glyph of="x" size={13} />{say(b.code)}</> : <><Glyph of="play" size={13} />Watch it</>}</span></button></li>)}</ul>
      </section>
      <Real />
      <span className="sr" role="status">{showing ? 'A story is being played.' : ''}</span>
    </div></Page>
  )
}

/** The same questions, but to the program on Solana, about a crew that is there. */
function Real() {
  const [said, setSaid] = useState<Dares | null>(null), [busy, setBusy] = useState(false), [lost, setLost] = useState(false)
  const ask = async () => {
    if (busy) return
    setBusy(true); setLost(false)
    try { setSaid(await within(adapter.askProgram(), 25_000)) } catch { setSaid(null); setLost(true) }
    setBusy(false)
  }
  const all = said?.tries ?? [], good = all.filter((t) => t.right).length
  return (
    <section className="real" aria-label="Ask the real program"><h2>Now ask the real program</h2>
      <p>Your browser builds five calls about a crew that is on {CONFIG.chainName} right now, and Solana runs them through the program. Then it throws the results away. Nothing is signed, sent or paid, and you need no wallet.</p>
      <div><button type="button" className="btn go" aria-busy={busy} onClick={() => void ask()}>{busy && <i className="spin" />}{busy ? 'Asking Solana' : said || lost ? 'Ask again' : 'Ask the program'}</button></div>
      <div role="status">{lost ? <p className="mid">Solana did not answer, or no crew has enough agents awake. Try again in a moment.</p> : said && all.length > 0 && <div className="card">
        <h3>{good === all.length ? 'The program does what the rules say' : `${good} of ${all.length} answers are the ones the rules demand`}</h3>
        <ol className="checks">{all.map((t) => <Answer key={t.id} of={t} />)}</ol>
        <p className="small mid">About the crew <Go className="link" to={`/app/crews/${said.crew.slug}`}>{said.crew.name}</Go>, through {said.readFrom.rpc}{said.readFrom.ours && ', our own server, because the public one gave no answer. So this also relies on us'}.</p>
      </div>}</div>
    </section>
  )
}
function Answer({ of: t }: { of: Dare }) {
  /* Taken although the rules forbid it is a failure. Refused for another reason than the one that was asked about says nothing. */
  const state = t.right ? 'pass' : t.code === null ? 'fail' : 'unknown'
  return (
    <li className={state}><span className="i" role="img" aria-label={{ pass: 'As the rules say', fail: 'Against the rules', unknown: 'Says nothing' }[state]}>{state === 'pass' ? <Glyph of="check" size={14} /> : state === 'fail' ? <Glyph of="x" size={14} /> : '?'}</span>
      <div><b>{t.did}</b><span className="shown">{t.code === null ? 'Taken' : `Refused: ${t.code}`}</span><small>{state === 'unknown' ? 'Something else about this crew stood in the way, so this try says nothing.' : t.code === null ? (t.right ? 'It would become a proposal. No money moves before the votes and the wait.' : 'The rules forbid this.') : say(t.code)}</small></div></li>
  )
}
function Yard({ state: s, chosen, choose, paid }: { state: TryState; chosen: number; choose: (seat: number) => void; paid: Game['paid'] }) {
  const n = s.seats.length, of = (a: AssetId) => amount(s.balance.find((m) => m.asset === a)?.amount ?? '0', DECIMALS[a])
  return (
    <div className="yardp" role="group" aria-label={`Five agents around a treasury with ${of('USDC')} USDC and ${of('SOL')} SOL`}>
      <svg viewBox="0 0 400 372" aria-hidden="true"><ellipse className="green" cx="200" cy="206" rx="196" ry="160" /><ellipse className="path" cx="200" cy="204" rx="148" ry="112" /></svg>
      <div className="well"><b>{of('USDC')}</b><span>USDC</span><small>and {of('SOL')} SOL</small></div>
      {paid && <span className="gone-out">{paid} left</span>}
      {s.seats.map((x, i) => {
        const a = ((360 / n) * i - 90) * Math.PI / 180, y = 50 + Math.sin(a) * 35.5, mood = moodOf({ state: x.frozen ? 'frozen' : 'active' }, { vote: x.vote && { choice: x.vote, counts: x.counts } })
        return <button key={x.name} type="button" className={`sp${chosen === i ? ' at' : ''}`} style={{ left: `${50 + Math.cos(a) * 40}%`, top: `${y}%`, width: `${20 * (1 + Math.sin(a) * .08)}%`, zIndex: Math.round(y) }} aria-pressed={chosen === i} aria-label={`${x.name}${x.frozen ? ', frozen' : x.vote ? `, said ${x.vote}` : ''}`} onClick={() => choose(i)}><Folk handle={x.name} mood={mood} size={80} /><span>{x.name}</span></button>
      })}
    </div>
  )
}
function Propose({ go, again }: { go: (m: { asset: AssetId; amount: string }) => void; again: boolean }) {
  const [asset, setAsset] = useState<AssetId>('USDC'), [text, setText] = useState('40'), base = parse(text, DECIMALS[asset]), ok = base !== null && base !== '0'
  const send = (e: FormEvent) => { e.preventDefault(); if (ok) go({ asset, amount: base }) }
  return (
    <><h2>{again ? 'Propose the next payment' : 'Propose a payment'}</h2>
    <form onSubmit={send} noValidate>
      <Put label="How much" wrong={text && !ok ? (base === '0' ? 'More than zero.' : notAmount(text, DECIMALS[asset])) : null}>{(tied) => <input {...tied} className="input fig" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />}</Put>
      <Tabs value={asset} onChange={setAsset} of={[['USDC', 'USDC'], ['SOL', 'SOL']]} label="Asset" /><button type="submit" className="btn go" disabled={!ok}>Propose it</button>
    </form><p className="small">The charter lets {ONCE} leave at once. Ask for more, if you like.</p></>
  )
}
