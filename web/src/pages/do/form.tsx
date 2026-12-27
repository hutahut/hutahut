import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { adapter } from '../../adapter'
import type { ActionOptions, Phase, Result } from '../../adapter/types'
import { CONFIG } from '../../config'
import { phaseText, useAction } from '../../data/action'
import { beGuest, useMe } from '../../data/who'
import { isAddress } from '../../lib/base58'
import { sayError } from '../../lib/errors'
import { Empty, Skel, useSigner, type Signer } from '../../parts/bits'
import { isAway, openWallet, useWallet } from '../../wallet/store'

/** What a control needs so that its hint and its error are read out with it. */
export interface Tied { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }
export function Put({ label, hint, wrong, group, children }: { label: string; hint?: ReactNode; wrong?: string | null; /** Several buttons instead of one input. */ group?: boolean; children: (tied: Tied) => ReactNode }) {
  const id = useId(), told = wrong || hint ? `${id}-told` : undefined, name = `${id}-name`
  return (
    <div className="field" {...(group ? { role: 'group', 'aria-labelledby': name, 'aria-describedby': told } : {})}>
      {group ? <span className="label" id={name}>{label}</span> : <label htmlFor={id}>{label}</label>}
      {children({ id, 'aria-invalid': !!wrong, 'aria-describedby': told })}
      {wrong ? <span className="wrong" id={told} role="alert">{wrong}</span> : hint && <span className="hint" id={told}>{hint}</span>}
    </div>
  )
}

export const notAddress = (text: string) => (isAddress(text) ? null : 'This is not a Solana address.')
interface AskProps<T> {
  label: string; hint?: ReactNode; first?: string; fig?: boolean; place?: string
  /** Why this text cannot be sent. */
  wrong: (text: string) => string | null
  /** The sentence before the wallet opens. Null while there is nothing to send. */
  note: (text: string | null) => ReactNode
  name: string; doing: string
  run: (text: string, w: Signer, o: ActionOptions) => Promise<Result<T>>; done: (value: T, text: string) => void
  extra?: (set: (text: string) => void, text: string) => ReactNode; children?: ReactNode
}
/** One field and the action that sends it. A refusal of what was typed is said at the field, everything else below the button. */
export function Ask<T>({ label, hint, first = '', fig, place, wrong, note, name, doing, run, done, extra, children }: AskProps<T>) {
  const act = useAction(), signer = useSigner(), [text, setText] = useState(first), [left, setLeft] = useState(false), t = text.trim(), why = t ? wrong(t) : null, ok = !!t && !why, { open } = act, atField = !!act.error && (!!act.error.field || act.error.code === 'VALIDATION' || act.error.code === 'KeyUsed')
  const put = (s: string) => { setText(s); if (!open) act.clear() }, says = (p: Phase) => (p === 'sending' || p === 'confirming' ? doing : phaseText(p))
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!ok || open) return
    if (signer === undefined) { openWallet(); return }
    const v = await act.run((o) => run(t, signer, o))
    if (v !== null) done(v, t)
  }
  return (
    <form className="askone" onSubmit={(e) => void send(e)} noValidate>
      <Put label={label} hint={hint} wrong={atField ? sayError(act.error!) : left || fig || t.length > 31 ? why : null}>{(tied) => <input {...tied} className={`input${fig ? ' fig' : ' mono'}`} inputMode={fig ? 'decimal' : 'text'} autoComplete="off" spellCheck={false} placeholder={place} value={text} onBlur={() => setLeft(true)} onKeyDown={(e) => { if (e.key === 'Enter') setLeft(true) }} onChange={(e) => put(e.target.value)} />}</Put>
      {extra?.(put, t)}
      <p className="note">{note(ok ? t : null)}</p>
      <div className="btns">{/* Two keys: as one element the press that asks again would also send the form a second time. */}{open ? <button key="again" type="button" className="btn" onClick={act.check}>Check again</button> : <button key="send" type="submit" className="btn go" aria-busy={!!act.phase} disabled={!ok}>{act.phase && <i className="spin" />}{act.phase ? says(act.phase) : name}</button>}{children}</div>
      {act.error && !atField && <p className={open ? 'note lit' : 'fail'} role="alert">{sayError(act.error)}</p>}
    </form>
  )
}

/** Shows its children to a wallet. Everybody else reads why it needs one, from somebody or below a picture that is already there. */
export function Gate({ title, text, who, children }: { title: string; text: string; who?: string; children: (address: string) => ReactNode }) {
  const { address } = useMe(), w = useWallet()
  if (address) return children(address)
  if (w.status === 'restoring') return <Skel rows={4} />
  const away = isAway(w), name = away ? 'Your wallet is on another network' : title
  const inside = away ? <><p>Switch it to {CONFIG.chainName} in its settings. This page goes on by itself.</p><button type="button" className="btn" onClick={() => openWallet()}>Open the wallet window</button></>
    : <><p>{text}</p><div className="btns"><button type="button" className="btn go" onClick={() => openWallet()}>Connect</button>{adapter.sample && <button type="button" className="btn line" onClick={() => beGuest(true)}>Look around with a sample wallet</button>}</div></>
  return who ? <Empty who={who} mood={away ? 'no' : 'new'} title={name}>{inside}</Empty> : <div className="gate"><h2>{name}</h2>{inside}</div>
}
/** The made-up visitor can be sent home again. */
export const Guest = () => (useMe().guest ? <p className="guestly dim small">You are looking around with a sample wallet. Nothing is signed. <button type="button" className="link" onClick={() => beGuest(false)}>Stop</button></p> : null)

/** A small whole number with two buttons. The buttons stay inside the bounds, typing does not. */
export function Count({ value, onChange, bounds: [lo, hi], tied, what }: { value: string; onChange: (v: string) => void; bounds: readonly [number, number]; tied: Tied; what: string }) {
  const n = /^\d+$/.test(value.trim()) ? Number(value) : null, to = (d: number) => onChange(String(Math.min(hi, Math.max(lo, (n ?? lo) + d))))
  return (
    <span className="count">
      <button type="button" aria-label={`Less, ${what}`} disabled={n !== null && n <= lo} onClick={() => to(-1)}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 8h10" /></svg></button>
      <input {...tied} className="input fig" inputMode="numeric" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" aria-label={`More, ${what}`} disabled={n !== null && n >= hi} onClick={() => to(1)}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg></button>
    </span>
  )
}
