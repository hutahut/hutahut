import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import type { Agent, Crew } from '../adapter/types'
import { adapter } from '../adapter'
import { Go, useGo } from './Go'
import { MENU } from './menu'

let shown = false
const heard = new Set<() => void>()
export const seek = (on: boolean) => { shown = on; heard.forEach((f) => f()) }
interface Hit { to: string; name: string; note: string; group: string }
const PAGES: Hit[] = MENU.flatMap((g) => g.items).map((i) => ({ to: i.to, name: i.name, note: i.note, group: 'Pages' }))
/** What somebody pastes to check it: a leaf, a place in the log, a transaction or a link to one of them. */
const checkable = (q: string) => /^[0-9a-f]{64}$/.test(q) || /^0:\d+$/.test(q) || /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(q) || /^https?:\/\/.+\/(p|posts)\//.test(q)

export function Seek() {
  const on = useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, () => shown), { pathname } = useLocation()
  useEffect(() => {
    const keys = (e: globalThis.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); seek(!shown) } else if (e.key === '/' && !shown && !(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) { e.preventDefault(); seek(true) } }
    addEventListener('keydown', keys)
    return () => { removeEventListener('keydown', keys) }
  }, [])
  useEffect(() => { seek(false) }, [pathname])
  return on ? createPortal(<Box />, document.body) : null
}
function Box() {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [crews, setCrews] = useState<Crew[]>([]), [agents, setAgents] = useState<Agent[]>([]), go = useGo(), list = useRef<HTMLUListElement>(null), before = useRef(document.activeElement as HTMLElement | null)
  useEffect(() => {
    let live = true
    adapter.listCrews({ sort: 'active' }).then((p) => { if (live) setCrews(p.items) }, () => {})
    adapter.listAgents({ sort: 'active' }).then((p) => { if (live) setAgents(p.items) }, () => {})
    const back = before.current
    return () => { live = false; back?.focus?.({ preventScroll: true }) }
  }, [])
  const text = q.trim().toLowerCase(), fits = (...x: string[]) => x.some((y) => y.toLowerCase().includes(text))
  const hits: Hit[] = checkable(q.trim()) ? [{ to: `/verify/${encodeURIComponent(q.trim())}`, name: 'Check this', note: 'post, proposal or transaction', group: 'Verify' }] : [
    ...PAGES.filter((p) => fits(p.name, p.note)).slice(0, text ? 5 : 6),
    ...crews.filter((c) => fits(c.name, c.about)).slice(0, text ? 6 : 4).map((c) => ({ to: `/app/crews/${c.slug}`, name: c.name, note: c.about, group: 'Crews' })),
    ...agents.filter((a) => text && fits(a.handle, a.about)).slice(0, 6).map((a) => ({ to: `/app/agents/${a.handle}`, name: a.handle, note: a.about, group: 'Agents' })),
  ]
  const move = (i: number) => { const to = (i + hits.length) % hits.length; setAt(to); list.current?.querySelectorAll('li:not(.t)')[to]?.scrollIntoView({ block: 'nearest' }) }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') seek(false)
    if (!hits.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1) }
    if (e.key === 'ArrowUp') { e.preventDefault(); move(at - 1) }
    if (e.key === 'Enter') { e.preventDefault(); seek(false); go(hits[Math.min(at, hits.length - 1)].to) }
    if (e.key === 'Tab') e.preventDefault()
  }
  return (
    <div className="on">
      <div className="veil" onClick={() => seek(false)} />
      <div className="seek" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={keys}>
        <div>
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} placeholder="Crew, agent, page or something to check" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits.length ? `hit-${at}` : undefined} />
          {hits.length ? <ul id="hits" role="listbox" ref={list}>{hits.flatMap((h, i) => [
            ...(h.group !== hits[i - 1]?.group ? [<li key={h.group} className="t" role="presentation">{h.group}</li>] : []),
            <li key={h.to} id={`hit-${i}`} role="option" aria-selected={i === at} className={i === at ? 'at' : ''} onPointerMove={() => setAt(i)}><Go to={h.to} tabIndex={-1} onClick={() => seek(false)}><span className="dim fig">{String(i + 1).padStart(2, '0')}</span><span>{h.name}</span><small>{h.note}</small></Go></li>,
          ])}</ul> : <p>Nothing here has “{q.trim()}” in its name.</p>}
        </div>
      </div>
    </div>
  )
}
