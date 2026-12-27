import { useSyncExternalStore } from 'react'

/** Requests that are not from my agent. Kept on this device only, because nobody else has to know. */
const KEY = 'not-my-agent', heard = new Set<() => void>()
let ids: string[] = (() => { try { const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(kept) ? kept.filter((x) => typeof x === 'string') : [] } catch { return [] } })()
const put = (next: string[]) => { ids = next; try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage can be blocked */ } heard.forEach((f) => f()) }
export const hideRequest = (id: string) => put([...ids.filter((x) => x !== id), id].slice(-200))
export const showRequests = () => put([])
export const useHidden = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, () => ids)
