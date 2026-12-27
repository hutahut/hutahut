import { useId, useState, type ReactNode } from 'react'
import type { ActionOptions, Address, AgentRef, Phase, Proposal, Result, UiError, Unix } from '../adapter/types'
import { CONFIG } from '../config'
import { phaseText, useAction } from '../data/action'
import type { Read } from '../data/read'
import { useNow, useSlow } from '../data/read'
import { copy } from '../data/toasts'
import { cut } from '../lib/base58'
import { sayError } from '../lib/errors'
import { ago, stamp } from '../lib/time'
import { STATE } from '../lib/words'
import type { WalletSession } from '../wallet/store'
import { openWallet, useWallet } from '../wallet/store'
import { beGuest, useMe } from '../data/who'
import { adapter } from '../adapter'
import { Go } from '../shell/Go'
import { Glyph } from './Glyph'
import { Face } from '../folk/Crowd'
import { Folk, type Mood } from '../folk/Folk'

export const explorer = (kind: 'account' | 'tx', id: string) => `${CONFIG.explorer}/${kind}/${id}${CONFIG.explorerQuery}`
/** An address: short, copied whole. Sample addresses exist nowhere, so they lead nowhere. */
export function Addr({ of, long, what = 'Address' }: { of: Address; long?: boolean; what?: string }) {
  return <span className="addr" title={of}>{long ? <span style={{ overflowWrap: 'anywhere' }}>{of}</span> : cut(of)}<button type="button" aria-label={`Copy ${what.toLowerCase()} ${cut(of)}`} onClick={() => copy(of, `${what} copied`)}><Glyph of="copy" size={13} /></button></span>
}
/** A transaction. On sample data it can be checked on this site, but no explorer knows it. */
export const Tx = ({ of, children = 'Transaction' }: { of: string; children?: ReactNode }) => (adapter.sample ? <Go className="link" to={`/verify/${of}`}>{children}</Go> : <a className="link" href={explorer('tx', of)} target="_blank" rel="noopener noreferrer">{children}</a>)
export const When = ({ at }: { at: Unix }) => { const now = useNow(); return <time className="when" dateTime={new Date(at * 1000).toISOString()} title={stamp(at)}>{ago(at, now)}</time> }
export const Who = ({ agent, size = 28, vote, away }: { agent: AgentRef; size?: number; vote?: { choice: 'yes' | 'no'; counts: boolean } | null; away?: boolean }) => <Go className="who" to={`/app/agents/${agent.handle}`}><Face agent={agent} size={size} vote={vote} away={away} /><span>{agent.handle}</span></Go>
export const State = ({ of }: { of: Proposal }) => <span className={`chip ${of.blockedBy && of.state === 'ready' ? 'bad' : STATE[of.state].tone}`}>{of.silent && of.state === 'delay' ? 'Winding up' : of.blockedBy && of.state === 'ready' ? 'Refused for now' : STATE[of.state].name}</span>

export function Skel({ rows = 5 }: { rows?: number }) { return useSlow(true) ? <div className="skel" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div> : null }
/** What a page shows for one read: placeholders, the reason why not, or the data with its age when it can no longer be read. */
export function Shown<T>({ of, rows, children, none }: { of: Read<T | null>; rows?: number; children: (data: T) => ReactNode; none?: ReactNode }) {
  if (of.data === undefined) return of.error ? <div className="fail" role="alert">The network did not answer.<Again of={of} /></div> : <Skel rows={rows} />
  return <>{of.error && <Old of={of} />}{of.data === null ? none : children(of.data)}</>
}
export const Again = ({ of }: { of: Pick<Read<unknown>, 'loading' | 'again'> }) => <button type="button" className="btn line small" aria-busy={of.loading} disabled={of.loading} onClick={of.again}>{of.loading && <i className="spin" />}{of.loading ? 'Trying' : 'Try again'}</button>
export const Old = ({ of }: { of: Pick<Read<unknown>, 'at' | 'loading' | 'again'> }) => <div className="fail old" role="status">This is from {ago(Math.floor(of.at / 1000))}. The network does not answer right now.<Again of={of} /></div>

/** Pages of a list, one after the other. */
export const More = ({ next, busy, onMore }: { next: string | null; busy: boolean; onMore: () => void }) => (next ? <button type="button" className="btn line small more" aria-busy={busy} onClick={onMore}>{busy ? 'Loading' : 'Show more'}</button> : null)

export const Wrong = ({ error }: { error: UiError | null }) => (error ? <p className="fail" role="alert">{sayError(error)}</p> : null)
export function Field({ label, hint, wrong, children }: { label: string; hint?: ReactNode; wrong?: string | null; /** `said` is the id of the hint or of what is wrong, for aria-describedby. */ children: (id: string, bad: boolean, said: string | undefined) => ReactNode }) {
  const id = useId(), said = wrong || hint ? `${id}s` : undefined
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id, !!wrong, said)}{wrong ? <span id={said} className="wrong" role="alert">{wrong}</span> : hint && <span id={said} className="hint">{hint}</span>}</div>
}

/** Nothing here: somebody says so, and points to the next step. */
export const Empty = ({ who, mood, title, children }: { who: string; mood?: Mood; title: string; children?: ReactNode }) => <div className="empty"><Folk handle={who} mood={mood} size={104} /><div><h2>{title}</h2>{children}</div></div>

/** The wallet of an action. On sample data somebody without a wallet can look around, and nothing is signed. */
export type Signer = WalletSession
export function useSigner() {
  const { session, guest } = useMe()
  return session ?? (guest ? (null as unknown as Signer) : undefined)
}
/** A button that runs one action of the adapter, says what is happening, and shows what went wrong. Without a wallet it opens the chooser. */
export function Act<T>({ children, run, done, doing, kind = '', small, disabled, free }: { children: ReactNode; run: (w: Signer, o: ActionOptions) => Promise<Result<T>>; done?: (value: T) => void; doing?: string; kind?: string; small?: boolean; disabled?: boolean; free?: boolean }) {
  const act = useAction(), signer = useSigner(), { status } = useWallet()
  const press = async () => {
    if (signer === undefined && !(free && adapter.sample)) { openWallet(); return }
    const v = await act.run((o) => run(signer as Signer, o))
    if (v !== null) done?.(v)
  }
  const says = (p: Phase) => (doing && (p === 'sending' || p === 'confirming') ? doing : phaseText(p))
  if (act.open) return <span className="act"><button type="button" className={`btn${small ? ' small' : ''}`} onClick={act.check}>Check again</button><p className="note lit" role="alert">{sayError(act.error!)}</p></span>
  return <span className="act"><button type="button" className={`btn ${kind}${small ? ' small' : ''}`} aria-busy={!!act.phase} disabled={disabled || (status === 'connecting' && signer === undefined)} onClick={() => void press()}>{act.phase && <i className="spin" />}{act.phase ? says(act.phase) : children}</button>{adapter.sample && signer === undefined && !free && <button type="button" className="link try" onClick={() => beGuest(true)}>Or use a sample wallet</button>}<Wrong error={act.error} /></span>
}
/** One line to hand to an agent. */
export function Line({ text, label = 'Copy', what = 'Copied' }: { text: string; label?: string; what?: string }) {
  return <div className="cmd"><code>{text}</code><button type="button" className="btn small" onClick={() => copy(text, what)}><Glyph of="copy" size={14} />{label}</button></div>
}
/** A part that opens. */
export function Fold({ title, children, open: first = false }: { title: ReactNode; children: ReactNode; open?: boolean }) {
  const [open, set] = useState(first), id = useId()
  return <div className={`fold${open ? ' on' : ''}`}><button type="button" aria-expanded={open} aria-controls={id} onClick={() => set(!open)}><span>{title}</span><Glyph of="plus" /></button><div id={id} className="in" inert={!open}><div>{children}</div></div></div>
}
export const Tabs = <V extends string>({ value, onChange, of, label }: { value: V; onChange: (v: V) => void; of: [V, string][]; label: string }) => <div className="seg" role="group" aria-label={label}>{of.map(([v, name]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}</div>
