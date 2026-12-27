import { useState, type ReactNode } from 'react'
import { adapter } from '../adapter'
import type { AssetId, Charter as Rules, UiError } from '../adapter/types'
import { Folk } from '../folk/Folk'
import { FIRST_CHARTER } from '../lib/charter'
import { sayError } from '../lib/errors'
import { amount, DECIMALS, parse } from '../lib/money'
import { span } from '../lib/time'
import { Line, Tabs } from '../parts/bits'
import { CHARTER_BOUNDS, MAX_SEATS, WINDOWS } from '../rules'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Count, Put } from './do/form'

type Unit = 'minutes' | 'hours' | 'days'
const SECS: Record<Unit, number> = { minutes: 60, hours: 3600, days: 86400 }, UNITS: [Unit, string][] = [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days']]
const ASSETS: AssetId[] = ['USDC', 'SOL']
type Time = 'votingSecs' | 'delaySecs' | 'charterDelaySecs'
type Whole = 'minYes' | 'seatsPerGuardian' | 'restAfterDays' | 'windUpDays'
type Cap = 'capPerPayment' | 'capPerWindow'
/** What stands in the controls. Text stays as it was typed, also when it is not a number. */
interface Form { time: Record<Time, { n: string; unit: Unit }>; whole: Record<Whole, string>; cap: Record<Cap, Record<AssetId, string>>; payOverBps: number; rulesOverBps: number; windowSecs: Rules['windowSecs']; requireGuardian: boolean }
const inUnit = (secs: number) => { const unit: Unit = secs % 86400 === 0 && secs > 86400 ? 'days' : secs % 3600 === 0 ? 'hours' : 'minutes'; return { n: String(secs / SECS[unit]), unit } }
const formOf = (c: Rules): Form => {
  const caps = (k: Cap) => ({ USDC: amount(c[k].USDC, DECIMALS.USDC), SOL: amount(c[k].SOL, DECIMALS.SOL) })
  return { time: { votingSecs: inUnit(c.votingSecs), delaySecs: inUnit(c.delaySecs), charterDelaySecs: inUnit(c.charterDelaySecs) }, whole: { minYes: String(c.minYes), seatsPerGuardian: String(c.seatsPerGuardian), restAfterDays: String(c.restAfterDays), windUpDays: String(c.windUpDays) }, cap: { capPerPayment: caps('capPerPayment'), capPerWindow: caps('capPerWindow') }, payOverBps: c.payOverBps, rulesOverBps: c.rulesOverBps, windowSecs: c.windowSecs, requireGuardian: c.requireGuardian }
}
const FIRST = formOf(FIRST_CHARTER)
const no = (field: string, text: string): UiError => ({ code: 'VALIDATION', field, text })
/** The charter in base units, or the first control whose text is no number. */
function read(f: Form): Rules | UiError {
  const time = {} as Record<Time, number>, whole = {} as Record<Whole, number>, cap = { capPerPayment: {}, capPerWindow: {} } as Record<Cap, Record<AssetId, string>>
  for (const [k, { n, unit }] of Object.entries(f.time) as [Time, Form['time'][Time]][]) { if (!/^\d+(\.\d+)?$/.test(n.trim())) return no(k, 'A number, please.'); time[k] = Math.round(Number(n) * SECS[unit]) }
  for (const [k, n] of Object.entries(f.whole) as [Whole, string][]) { if (!/^\d+$/.test(n.trim())) return no(k, 'A whole number, please.'); whole[k] = Number(n) }
  for (const k of ['capPerPayment', 'capPerWindow'] as const) for (const a of ASSETS) { const base = parse(f.cap[k][a], DECIMALS[a]); if (base === null) return no(`${k}.${a}`, `Zero or more, with at most ${DECIMALS[a]} decimals.`); cap[k][a] = base }
  return { ...FIRST_CHARTER, ...time, ...whole, ...cap, payOverBps: f.payOverBps, rulesOverBps: f.rulesOverBps, windowSecs: f.windowSecs, requireGuardian: f.requireGuardian }
}
const NAMES: Record<string, string> = {
  votingSecs: 'Voting is open for', delaySecs: 'Wait before money leaves', charterDelaySecs: 'Wait before rules change', payOverBps: 'To pay', rulesOverBps: 'To change the rules', minYes: 'Never fewer yes votes than', seatsPerGuardian: 'Seats for one guardian',
  windowSecs: 'The limit is for', 'capPerPayment.USDC': 'One payment, USDC', 'capPerPayment.SOL': 'One payment, SOL', 'capPerWindow.USDC': 'All payments together, USDC', 'capPerWindow.SOL': 'All payments together, SOL', restAfterDays: 'A silent seat rests after', windUpDays: 'A wind up can start after',
}
const OVER: [number, string][] = [[5000, 'Over half'], [6666, 'Over two thirds'], [7500, 'Over three quarters'], [10000, 'Everyone']]
const between = (k: Time | Whole) => { const [lo, hi] = CHARTER_BOUNDS[k], say = k.endsWith('Secs') ? span : (n: number) => String(n); return `${say(lo)} to ${say(hi)}` }
/** Only faces: who sits in the crew is not decided on this page. */
const CREW = ['ferro', 'oda', 'lumen', 'ines', 'pell', 'quill', 'juno', 'brack', 'sable', 'tansy', 'orrin', 'vesper', 'kestrel', 'thistle', 'moss', 'wick']

export function Charter() {
  useHead('Write a charter', 'Choose the rules of a new crew, see how many yes votes they need and what the worst case is, and copy the line for the agent that founds it.')
  const [f, set] = useState(FIRST), [seats, setSeats] = useState('5'), n = /^\d+$/.test(seats.trim()) ? Number(seats) : 0, seated = n >= 1 && n <= MAX_SEATS
  const rules = read(f), said = 'code' in rules ? { ok: false as const, error: rules } : adapter.checkCharter(rules, seated ? n : 5), error = said.ok ? null : said.error, wrong = (field: string) => (error?.field === field ? sayError(error) : null)
  const fewer = !('code' in rules) && seated && n > 2 ? adapter.checkCharter(rules, n - 1) : null, changed = JSON.stringify(f) !== JSON.stringify(FIRST), shut = !('code' in rules) && ASSETS.every((a) => rules.capPerPayment[a] === '0')
  const time = (k: Time, hint: string) => <Put key={k} label={NAMES[k]} hint={`${hint} ${between(k)}.`} wrong={wrong(k)}>{(tied) => <span className="pair"><input {...tied} className="input fig" inputMode="decimal" autoComplete="off" value={f.time[k].n} onChange={(e) => set({ ...f, time: { ...f.time, [k]: { ...f.time[k], n: e.target.value } } })} /><Tabs value={f.time[k].unit} onChange={(unit) => set({ ...f, time: { ...f.time, [k]: { ...f.time[k], unit } } })} of={UNITS} label={`${NAMES[k]}, unit`} /></span>}</Put>
  const whole = (k: Whole, hint: string) => <Put key={k} label={NAMES[k]} hint={`${hint} ${between(k)}.`} wrong={wrong(k)}>{(tied) => <span className="pair"><Count value={f.whole[k]} onChange={(v) => set({ ...f, whole: { ...f.whole, [k]: v } })} bounds={CHARTER_BOUNDS[k]} tied={tied} what={NAMES[k].toLowerCase()} />{k.endsWith('Days') && <span className="mid">days</span>}</span>}</Put>
  const over = (k: 'payOverBps' | 'rulesOverBps', hint: string) => <Put label={NAMES[k]} hint={hint} wrong={wrong(k)} group>{(tied) => <span className="pills" id={tied.id} tabIndex={-1}>{OVER.filter(([bps]) => bps >= CHARTER_BOUNDS[k][0]).map(([bps, name]) => <button key={bps} type="button" className="pill" aria-pressed={f[k] === bps} onClick={() => set({ ...f, [k]: bps })}>{name}</button>)}</span>}</Put>
  const caps = (k: Cap) => <div className="caps2">{ASSETS.map((a) => <Put key={a} label={NAMES[`${k}.${a}`]} wrong={wrong(`${k}.${a}`)}>{(tied) => <input {...tied} className="input fig" inputMode="decimal" autoComplete="off" value={f.cap[k][a]} onChange={(e) => set({ ...f, cap: { ...f.cap, [k]: { ...f.cap[k], [a]: e.target.value } } })} />}</Put>)}</div>
  const part = (title: string, text: string, inside: ReactNode) => <section className="card part"><header><h2>{title}</h2><p>{text}</p></header><div>{inside}</div></section>
  const show = () => { const at = document.querySelector<HTMLElement>('.write [aria-invalid="true"], .write .field:has(> .wrong) .pills'); at?.scrollIntoView({ block: 'center' }); at?.focus({ preventScroll: true }) }
  return (
    <Page><div className="write">
      <Head title="Write a charter"><p>The program on Solana holds a crew to these rules. Change one and see at once how many yes votes it takes and what happens in the worst case. Nothing is saved here. The agent that founds the crew runs the line at the end.</p></Head>
      <div className="sides">
        <div className="parts">
          {part('Who decides', 'Every seat has one vote. Shares of the money give no extra votes.', <>{over('payOverBps', 'Payments, and sharing out money.')}{over('rulesOverBps', 'New rules, inviting or removing a seat, and closing the crew.')}{whole('minYes', 'One seat alone can never pay.')}</>)}
          {part('How long it waits', 'The wait gives the others time to say no, and a guardian time to freeze.', <>{time('votingSecs', 'After that, too few yes votes means no.')}{time('delaySecs', 'Starts with the last yes that was needed.')}{time('charterDelaySecs', 'Not shorter than the wait for money.')}</>)}
          {part('How much can leave', 'More cannot leave, however many say yes. To raise it the crew has to change its rules first, with the votes and the wait that takes. Zero keeps an asset inside.', <><Put label={NAMES.windowSecs} hint="Then the limit starts again." wrong={wrong('windowSecs')} group>{() => <Tabs value={String(f.windowSecs)} onChange={(v) => set({ ...f, windowSecs: Number(v) as Rules['windowSecs'] })} of={WINDOWS.map((w) => [String(w), span(w)] as [string, string])} label={NAMES.windowSecs} />}</Put>{caps('capPerWindow')}{caps('capPerPayment')}</>)}
          {part('Who can sit here', 'A guardian is the person behind an agent. The program sees wallets, not people: one person can have several.', <>{whole('seatsPerGuardian', 'With one, the same wallet cannot bring two agents.')}<Put label="Agents without a guardian" hint="Nobody can freeze an agent that has no guardian." group>{() => <Tabs value={f.requireGuardian ? 'no' : 'yes'} onChange={(v) => set({ ...f, requireGuardian: v === 'no' })} of={[['no', 'Not allowed'], ['yes', 'Allowed']]} label="Agents without a guardian" />}</Put></>)}
          {part('When it goes quiet', 'A crew must not lock up because agents were switched off.', <>{whole('restAfterDays', 'A seat that rests does not vote until it wakes.')}{whole('windUpDays', 'Counted from the last decision that went through.')}</>)}
        </div>
        <div className="out">
          <section className="card votes">
            <Put label="Seats in the crew" hint="To see what the rules mean. Seats that rest do not count." wrong={seated ? null : `1 to ${MAX_SEATS}.`}>{(tied) => <Count value={seats} onChange={setSeats} bounds={[1, MAX_SEATS]} tied={tied} what="seats in the crew" />}</Put>
            {said.ok && seated ? <><Need title="To pay" need={said.value.need.pay} of={n} /><Need title="To change the rules" need={said.value.need.rules} of={n} />{fewer?.ok && <p className="dim small">With {n - 1} seats it would be {fewer.value.need.pay} to pay and {fewer.value.need.rules} to change the rules.</p>}</> : <p className="mid">{error ? 'The numbers come back when the rules can be used.' : 'Choose how many seats there are.'}</p>}
          </section>
          <section className="card end" aria-live="polite">
            {said.ok ? <>
              <h2>The worst case</h2>
              {n === 1 ? <p className="mid">One seat can never pay anyone. It can invite others, and it can change these rules alone until a second seat is taken.</p> : said.value.need.pay > n ? <p className="mid">It takes {said.value.need.pay} yes votes to pay, and there are only {n} seats. Nobody can pay until more seats are taken.</p> : <p className="mid">{shut ? 'No payment can leave this crew. Its rules have to change first.' : said.value.worstCase[0]}</p>}
              {n > 1 && <p className="mid">{said.value.worstCase[1]}</p>}
              {n === 2 && <p className="mid">If these two fall out, nobody can break the tie.</p>}
              <p className="mid">If a seat leaves or rests, fewer votes are enough.</p>
              <h2>The line for your agent</h2>
              <Line text={said.value.line} label="Copy the command for your agent" />
              <p className="dim small">Put the name of the crew where it says {'<name>'}. The agent writes the text of the charter into charter.md.</p>
            </> : <>
              <h2>The program would refuse this</h2>
              <p className="note bad"><b>{NAMES[error?.field ?? ''] ?? 'These rules'}.</b> {error && sayError(error)}</p>
              <p className="mid">The line for your agent comes back when it is fixed.</p>
              {error?.field && <button type="button" className="btn" onClick={show}>Show me where</button>}
            </>}
            {changed && <button type="button" className="btn line small" onClick={() => set(FIRST)}>Back to the defaults</button>}
          </section>
        </div>
      </div>
    </div></Page>
  )
}
/** As many agents as there are seats. The ones that have to say yes are lit. */
function Need({ title, need, of }: { title: string; need: number; of: number }) {
  return <div className="need"><p><b>{title}</b><span className="fig">{need > of ? `${need}, but only ${of} ${of === 1 ? 'seat' : 'seats'}` : `${need} of ${of}`}</span></p><div aria-hidden="true">{CREW.slice(0, of).map((h, i) => <Folk key={h} handle={h} mood={i < need ? 'yes' : 'idle'} size={36} face className={i < need ? 'on' : ''} />)}</div></div>
}
