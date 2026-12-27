import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Wallet } from '@wallet-standard/base'
import { CONFIG } from '../config'
import { copy, toast } from '../data/toasts'
import { amount } from '../lib/money'
import { cut } from '../lib/base58'
import { Glyph } from '../parts/Glyph'
import { Folk, type Mood } from '../folk/Folk'
import { awayWallet, cancel, connect, disconnect, isAway, openWallet, readBalance, useWallet, type WalletError, type WalletState } from '../wallet/store'
import { iconOf, sameWallet } from '../wallet/icon'
import { KNOWN_WALLETS } from '../wallet/wallets'
import { Go } from './Go'

const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)), LEAVE = 160
const NOTES: Record<WalletError, (name: string) => string> = {
  rejected: (n) => `You closed the request in ${n}. Nothing changed.`,
  'no-account': (n) => `${n} gave no Solana account. Choose one in the wallet and try again.`,
  'wrong-network': (n) => `${n} is on another network. Switch it to ${CONFIG.chainName} in its settings. This page connects again by itself.`,
  failed: (n) => `${n} did not answer. Unlock it and try again.`,
}
interface Row { name: string; icon: string; here?: Wallet; href?: string; side: string }

/** An agent under the list says what is going on. */
const Says = ({ mood, children }: { mood: Mood; children: ReactNode }) => <div className="doorman"><Folk handle="oda" mood={mood} size={84} /><div className="says" role="status">{children}</div></div>

/** A numbered list with an agent under it. Number keys choose, Enter connects. */
export function WalletList() {
  const wallet = useWallet(), [there, setThere] = useState(false), [on, setOn] = useState(false), box = useRef<HTMLDivElement>(null), { open, session, status } = wallet
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    setThere(true)
    document.documentElement.style.overflow = 'hidden'
    const frame = requestAnimationFrame(() => { setOn(true); box.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true }) })
    return () => { cancelAnimationFrame(frame); setOn(false); setTimeout(() => setThere(false), LEAVE); document.documentElement.style.overflow = ''; before?.focus?.({ preventScroll: true }) }
  }, [open])
  const was = useRef(wallet), openNow = useRef(open)
  openNow.current = open
  useEffect(() => {
    const before = was.current
    was.current = wallet
    if (session && !before.session) {
      if (isAway(before)) toast(`${session.wallet.name} is back on ${CONFIG.chainName}`)
      else if (before.status === 'connecting' || before.status === 'error') { if (!openNow.current) toast(`Connected with ${session.wallet.name}`) }
    }
    if (isAway(wallet) && before.session) toast(`${before.session.wallet.name} moved to another network`)
    /* The button that was pressed is gone after connecting. The focus stays in the window. */
    if (openNow.current && !box.current?.contains(document.activeElement)) box.current?.querySelector<HTMLElement>('.shut')?.focus({ preventScroll: true })
  }, [status, session])
  const close = () => { if (status === 'connecting') cancel(); openWallet(false) }, leave = useRef(close)
  leave.current = close
  /* On the document: a click on plain text in the window takes the focus out of it. */
  useEffect(() => {
    if (!open) return
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); leave.current() } }
    document.addEventListener('keydown', esc, true)
    return () => document.removeEventListener('keydown', esc, true)
  }, [open])
  if (!there && !open) return null

  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')].filter((x) => x.offsetParent && x.tabIndex >= 0), i = all.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey && i <= 0) { e.preventDefault(); all.at(-1)?.focus() } else if (!e.shiftKey && i === all.length - 1) { e.preventDefault(); all[0]?.focus() }
  }
  return createPortal(
    <div ref={box} className={`wallet${on && open ? ' on' : ''}`} onKeyDown={keys}>
      <div className="veil" onClick={close} />
      <div className="term" role="dialog" aria-modal="true" aria-label={session ? 'Your wallet' : 'Connect a wallet'} style={{ zIndex: 61 }}>
        <header><h2>{session ? 'Your wallet' : 'Connect a wallet'}</h2></header>
        <button className="icon shut" type="button" aria-label="Close" onClick={close}><Glyph of="x" /></button>
        {session ? <Account {...wallet} onLeave={close} /> : <Picker {...wallet} />}
      </div>
    </div>,
    document.body,
  )
}

function Picker({ wallets, pending, status, error, last }: WalletState) {
  const away = awayWallet(), here = [...wallets].sort((a, b) => Number(b.name === last) - Number(a.name === last))
  const rows: Row[] = [
    ...here.map((w) => ({ name: w.name, icon: iconOf(w), here: w, side: w.name === last ? 'last used' : 'detected' })),
    ...KNOWN_WALLETS.filter((k) => !here.some((w) => sameWallet(w.name, k.name))).map((k) => ({ name: k.name, icon: k.icon, href: PHONE && k.phone ? k.phone(location.href, location.origin) : k.get, side: PHONE && k.phone ? 'open in app' : 'install' })),
  ]
  const [at, setAt] = useState(() => Math.max(0, rows.findIndex((r) => r.name === (pending ?? away?.name)))), [asked, setAsked] = useState(away?.name ?? ''), list = useRef<HTMLOListElement>(null), row = rows[Math.min(at, rows.length - 1)], busy = status === 'connecting'
  /* The wallet pressed last is the one that counts. What the one before still answers is ignored. */
  const press = (r: Row) => { if (r.here && !(busy && pending === r.name)) { setAsked(r.name); void connect(r.here) } }
  const move = (i: number) => { const to = (i + rows.length) % rows.length; setAt(to); list.current?.querySelectorAll<HTMLElement>('li > *')[to]?.focus() }
  useEffect(() => {
    const keys = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const n = Number(e.key)
      if (n >= 1 && n <= rows.length) { e.preventDefault(); move(n - 1) }
      if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1) }
      if (e.key === 'ArrowUp') { e.preventDefault(); move(at - 1) }
    }
    addEventListener('keydown', keys)
    return () => { removeEventListener('keydown', keys) }
  })
  const wrong = status === 'error' && error && asked
  return (
    <>
      <ol ref={list}>
        {rows.map((r, i) => {
          const inner = <><i>{i + 1}</i>{r.icon ? <img src={r.icon} alt="" /> : <span />}<span>{r.name}</span><small className={r.here ? 'in' : ''}>{r.side}</small></>, on = { onFocus: () => setAt(i), onPointerEnter: () => setAt(i), 'data-first': i === 0 ? '' : undefined }
          return <li key={r.name} className={i === at ? 'at' : ''}>{r.here ? <button type="button" onClick={() => press(r)} {...on}>{inner}</button> : <a href={r.href} target="_blank" rel="noopener noreferrer" {...on}>{inner}</a>}</li>
        })}
      </ol>
      <Says mood={wrong ? 'no' : 'idle'}>
        {busy ? <><b>Approve in {pending}.</b> <span className="dim">Look for its window.</span><div className="btns"><button type="button" className="btn line small" onClick={cancel}>Cancel</button></div></>
          : wrong ? <><span className="bad">{NOTES[error](asked)}</span><div className="btns">{away ? <button type="button" className="btn line small" onClick={() => void disconnect()}>Disconnect</button> : <button type="button" className="btn small" onClick={() => press(rows.find((r) => r.name === asked)!)}>Try again</button>}</div></>
          : <><b>{row?.here ? `Connect ${row.name}?` : row?.side === 'install' ? `${row.name} is not here yet. This opens its download page.` : `This opens ${row?.name}.`}</b> <span className="dim">Connecting signs nothing.<span className="keys"> Numbers or arrows choose, Enter goes.</span></span></>}
      </Says>
    </>
  )
}

function Account({ session, balance, onLeave }: WalletState & { onLeave: () => void }) {
  if (!session) return null
  const { wallet, address } = session, icon = iconOf(wallet)
  return (
    <>
      <dl>
        <div><dt>Wallet</dt><dd style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{icon && <img src={icon} alt="" width="18" height="18" style={{ borderRadius: 4 }} />}{wallet.name}</dd></div>
        <div><dt>Address</dt><dd>{address}</dd></div>
        <div><dt>Network</dt><dd>{CONFIG.chainName}</dd></div>
        <div><dt>Balance</dt><dd>{balance.state === 'ready' ? `${amount(String(balance.lamports), 9)} SOL` : balance.state === 'error' ? <span role="alert">– SOL. It could not be read. <button type="button" className="link" onClick={() => void readBalance()}>Try again</button></span> : <span className="dim">Reading</span>}</dd></div>
      </dl>
      <Says mood="yes"><b>You are in, {cut(address)}.</b><div className="btns"><Go to="/app/mine" className="btn small" onClick={onLeave}>My agents</Go><button type="button" className="btn line small" onClick={() => copy(address, 'Address copied')}>Copy address</button><button type="button" className="btn line small" onClick={() => void disconnect()}>Disconnect</button></div></Says>
    </>
  )
}
