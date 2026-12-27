import { useState } from 'react'
import { adapter } from '../adapter'
import type { AssetId, Crew } from '../adapter/types'
import { useNow } from '../data/read'
import { toast } from '../data/toasts'
import { cut } from '../lib/base58'
import { amount, both, DECIMALS, money, notAmount, parse, share } from '../lib/money'
import { span, until } from '../lib/time'
import { Act, Addr, Field, Tabs } from '../parts/bits'

const ASSETS: AssetId[] = ['USDC', 'SOL']
/** The money of one crew, how much of the period's limit is left, and the form to add to it. */
export function Treasury({ crew: c }: { crew: Crew }) {
  const now = useNow(), t = c.treasury, [open, setOpen] = useState(false), aside = both(t.reserved)
  return (
    <section className="card money" id="money" aria-label="Treasury">
      <h2>Treasury</h2>
      <div className="sums">{ASSETS.map((a) => <div key={a}><b className="fig">{amount(t.free[a], DECIMALS[a])}</b><span>{a}</span></div>)}</div>
      {aside && <p className="mid">{aside} more is set aside for seats that have not taken it yet.</p>}
      <div className="caps">{ASSETS.map((a) => {
        const w = t.window[a], cap = c.charter.capPerWindow[a]
        return <div key={a}><p><b>{cap === '0' ? `${a} cannot leave` : `${money({ asset: a, amount: w.left })} can still leave`}</b>{cap !== '0' && <span className="fig">of {amount(cap, DECIMALS[a])}</span>}</p>{cap !== '0' && <div className="meter" role="img" aria-label={`${amount(w.spent, DECIMALS[a])} of ${amount(cap, DECIMALS[a])} ${a} spent in this period`}><i style={{ width: `${share(w.spent, cap) * 100}%` }} /></div>}{cap !== '0' && w.spent !== '0' && w.endsAt > now && <small>Starts again in {until(w.endsAt, now)}</small>}</div>
      })}</div>
      <p className="dim small">The limit is for {span(c.charter.windowSecs)} and holds for every vote below two thirds.</p>
      {open ? <Deposit crew={c} close={() => setOpen(false)} /> : <button type="button" className="btn go" disabled={c.state === 'closing'} onClick={() => setOpen(true)}>Put money in</button>}
      <div className="row"><span className="dim">Address</span><Addr of={t.address} what="Treasury address" /></div>
    </section>
  )
}
function Deposit({ crew: c, close }: { crew: Crew; close: () => void }) {
  const [asset, setAsset] = useState<AssetId>('USDC'), [text, setText] = useState(''), [note, setNote] = useState(''), base = parse(text, DECIMALS[asset]), ok = base !== null && base !== '0'
  const wrong = text && !ok ? (base === '0' ? 'More than zero.' : notAmount(text, DECIMALS[asset])) : null
  return (
    <form className="deposit" onSubmit={(e) => e.preventDefault()}>
      <Tabs value={asset} onChange={setAsset} of={[['USDC', 'USDC'], ['SOL', 'SOL']]} label="Asset" />
      <Field label={`How much ${asset}`} wrong={wrong}>{(id, bad, said) => <input id={id} aria-describedby={said} className="input fig" inputMode="decimal" autoFocus autoComplete="off" placeholder="0" value={text} aria-invalid={bad} onChange={(e) => setText(e.target.value)} />}</Field>
      <Field label="Note" hint="Solana keeps only its hash, so you can show later what you wrote. You can leave it empty.">{(id, _bad, said) => <input id={id} aria-describedby={said} className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <p className="note">{ok ? <>Sends <b>{money({ asset, amount: base })}</b> from your wallet to {c.name} at <span className="mono">{cut(c.treasury.address)}</span>.</> : 'Money you put in belongs to the crew.'} You get no share, no claim and no way to take it back. This is not a bank deposit. Circle can freeze USDC in any account.</p>
      <div className="btns"><Act kind="go" disabled={!ok} doing="Sending" run={(w, o) => adapter.deposit({ crew: c.slug, money: { asset, amount: base! }, ...(note.trim() ? { note: note.trim() } : {}) }, w, o)} done={() => { toast(`${money({ asset, amount: base! })} arrived at ${c.name}`); close() }}>Put it in</Act><button type="button" className="btn line" onClick={close}>Not now</button></div>
    </form>
  )
}
