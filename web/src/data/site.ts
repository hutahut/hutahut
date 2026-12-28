import { useSyncExternalStore } from 'react'
import { CONFIG, SERVED, type Facts } from '../config'

/** The facts that can change while a page is open: the program opens, and the token comes out. Then the X account and the token's address appear by themselves. */
let facts: Facts | null = SERVED, timer = 0
const heard = new Set<() => void>(), EVERY = 10_000
const settled = () => !!facts?.token && facts.state === 'open'
async function look() {
  if (!document.hidden) try {
    const r = await fetch(`${CONFIG.apiBase}/site`, { signal: AbortSignal.timeout(8000) }), next = r.ok ? await r.json() as Facts : null
    if (next && JSON.stringify(next) !== JSON.stringify(facts)) { facts = next; heard.forEach((f) => f()) }
  } catch { /* the next round asks again */ }
  timer = heard.size && !settled() ? window.setTimeout(() => void look(), EVERY) : 0
}
const listen = (f: () => void) => { heard.add(f); if (!timer && !settled()) timer = window.setTimeout(() => void look(), facts ? EVERY : 0); return () => { heard.delete(f) } }
export const factsNow = () => facts
export const useSite = () => useSyncExternalStore(listen, factsNow)
