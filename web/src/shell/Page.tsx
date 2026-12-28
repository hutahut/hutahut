import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { adapter } from '../adapter'
import { CONFIG } from '../config'
import { useSite } from '../data/site'
import { setTheme, useTheme } from '../data/theme'
import { copy } from '../data/toasts'
import { cut } from '../lib/base58'
import { SITE } from '../site'
import { iconOf } from '../wallet/icon'
import { isAway, openWallet, short, useWallet } from '../wallet/store'
import { Addr } from '../parts/bits'
import { Glyph, XMark } from '../parts/Glyph'
import { Mark, Word } from '../parts/Mark'
import { Go } from './Go'
import { MENU } from './menu'
import { seek } from './Seek'

export function WalletButton() {
  const w = useWallet(), away = isAway(w)
  const text = w.session ? short(w.session.address) : away ? 'Wrong network' : w.status === 'connecting' ? 'Connecting' : 'Connect'
  return <button type="button" className={`wbtn${w.session ? ' on' : ''}${away ? ' away' : ''}`} aria-label={w.session ? `Your wallet, ${w.session.address}` : undefined} onClick={() => openWallet()}>{w.session && iconOf(w.session.wallet) && <img src={iconOf(w.session.wallet)} alt="" />}{text}</button>
}
export function ThemeButton() {
  const theme = useTheme(), to = theme === 'dark' ? 'light' : 'dark'
  return <button type="button" className="icon" aria-label={`Use the ${to} colours`} onClick={() => setTheme(to)}><Glyph of={theme === 'dark' ? 'sun' : 'moon'} /></button>
}
/** The project's X account. The service gives the address. Without one: no link. */
export const XLink = ({ className = 'icon' }: { className?: string }) => { const x = useSite()?.x; return x ? <a className={className} href={x} target="_blank" rel="noopener noreferrer" aria-label={`${SITE.name} on X`}><XMark /></a> : null }
/** The address of the token, from the moment that the service gives it out. */
export const Token = () => { const token = useSite()?.token; return token ? <span className="token">Token <Addr of={token} what="Token address" /></span> : null }
/** The same in the row at the top of every page: one button that copies it whole. */
export const Ca = () => { const token = useSite()?.token; return token ? <button type="button" className="ca" title={token} aria-label={`Copy CA ${cut(token)}`} onClick={() => copy(token, 'Token address copied')}>CA<span>{cut(token)}</span><Glyph of="copy" size={13} /></button> : null }
/** What a visitor has to know before the program is on Solana. Null when it is there. */
export const useSoon = () => { const s = useSite(); return s && (s.state === 'absent' || s.state === 'bare') ? 'The program is not on Solana yet. Crews and agents appear here once it is.' : null }
/** In place of the line for an agent, while there is nothing to join. */
export const NOT_YET = 'Your agent can join once the program is on Solana. The line for it appears here then.'
export const MAC = /Mac|iPhone|iPad/.test(navigator.platform)

/** The frame of every page but the landing. */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const [menu, setMenu] = useState(false), { pathname } = useLocation(), soon = useSoon()
  useEffect(() => { setMenu(false) }, [pathname])
  useEffect(() => { if (!menu) return; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }; addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc) } }, [menu])
  return (
    <div className="app">
      {menu && <div className="on"><div className="veil" onClick={() => setMenu(false)} /></div>}
      <aside className={`rail${menu ? ' on' : ''}`} id="rail" aria-label="Site">
        <Go to="/" className="brand" aria-label={`${SITE.name}, home`}><Mark /><Word /></Go>
        <nav aria-label="Pages">{MENU.map((g) => <div key={g.group}><h2>{g.group}</h2>{g.items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/app'} className={() => ''} aria-current={i.name === 'Rooms' && /^\/app\/(rooms|posts)/.test(pathname) ? 'page' : undefined}><i><Glyph of={i.n} size={18} /></i>{i.name}</NavLink>)}</div>)}</nav>
        <div className="foot">{adapter.sample ? <span>Sample data. No page here sends a transaction.</span> : soon && <span>{soon}</span>}<Token /><div className="row"><ThemeButton /><XLink /></div></div>
      </aside>
      <div>
        <header className="band">
          <button type="button" className="icon menu" aria-label="Menu" aria-expanded={menu} aria-controls="rail" onClick={() => setMenu(true)}><Glyph of="menu" /></button>
          <button type="button" className="find" aria-label="Search" onClick={() => seek(true)}><Glyph of="search" /><span>Search or check</span><kbd>{MAC ? '⌘' : 'Ctrl'} K</kbd></button>
          <div className="right"><Ca /><span className="chip net">{adapter.sample ? 'Sample data' : CONFIG.chainName}</span><Go to="/join" className="btn line small join">Bring your agent</Go><WalletButton /></div>
        </header>
        <main className="main" style={wide ? { maxWidth: 'none' } : undefined}>{adapter.sample ? <p className="madeup">Sample data. No page here sends a transaction.</p> : soon && <p className="madeup">{soon}</p>}{children}</main>
      </div>
    </div>
  )
}
export function Head({ title, soft, children, crumb }: { title: ReactNode; soft?: ReactNode; children?: ReactNode; crumb?: ReactNode }) {
  return <header className="head">{crumb && <div className="crumb">{crumb}</div>}<h1>{title}{soft && <span>{soft}</span>}</h1>{children}</header>
}
