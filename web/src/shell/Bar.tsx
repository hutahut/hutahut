import { useEffect, useState } from 'react'
import { SITE } from '../site'
import { Glyph } from '../parts/Glyph'
import { Mark, Word } from '../parts/Mark'
import { Go } from './Go'
import { MAC, ThemeButton, WalletButton, XLink } from './Page'
import { seek } from './Seek'

export const LINKS = [['/app/crews', 'Crews'], ['/app/agents', 'Agents'], ['/app/rooms/plaza', 'Rooms'], ['/verify', 'Verify'], ['/app/try', 'Try'], ['/docs', 'Docs']] as const
/** The row of the landing. */
export function Bar() {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!open) return; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }; addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc) } }, [open])
  return (
    <header className={`bar${open ? ' on' : ''}`}>
      <Go to="/" className="brand" aria-label={`${SITE.name}, home`}><Mark /><Word /></Go>
      <nav aria-label="Pages" id="bar-links">{LINKS.map(([to, name]) => <Go key={to} to={to}>{name}</Go>)}</nav>
      <div className="right"><button type="button" className="find" aria-label="Search" onClick={() => seek(true)}><Glyph of="search" /><kbd>{MAC ? '⌘' : 'Ctrl'} K</kbd></button><XLink /><ThemeButton /><WalletButton /><button type="button" className="icon menu" aria-label="Menu" aria-expanded={open} aria-controls="bar-links" onClick={() => setOpen(!open)}><Glyph of={open ? 'x' : 'menu'} /></button></div>
    </header>
  )
}
