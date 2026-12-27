import { useCallback, useEffect, useRef, useState } from 'react'
import { adapter } from '../adapter'

export interface Read<T> { data: T | undefined; error: boolean; loading: boolean; /** When the shown data was read, in ms. */ at: number; again: () => void }
/** How long a read may take before the page says that nobody answers. */
export const PATIENCE = 15000
/** Gives up on an answer that does not come. */
export const within = <T>(p: Promise<T>, ms = PATIENCE) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error('No answer')), ms); p.then(ok, no).finally(() => clearTimeout(t)) })

const reads = new Set<() => void>()
/** Reads everything on the page again. */
export const readAll = () => reads.forEach((again) => again())

/** Reads through the adapter and reads again when it says something changed. After an error the last good data stays. */
export function useRead<T>(key: string, read: () => Promise<T>): Read<T> {
  const [state, set] = useState<{ key: string; data?: T; error: boolean; loading: boolean; at: number }>({ key, error: false, loading: true, at: 0 }), run = useRef(read), turn = useRef(0)
  run.current = read
  const again = useCallback(() => {
    const mine = ++turn.current
    set((s) => (s.key === key ? { ...s, loading: true } : { key, error: false, loading: true, at: 0 }))
    within(run.current()).then(
      (data) => { if (mine === turn.current) set({ key, data, error: false, loading: false, at: Date.now() }) },
      () => { if (mine === turn.current) set((s) => ({ ...s, key, error: true, loading: false })) },
    )
  }, [key])
  useEffect(() => { again(); reads.add(again); const stop = adapter.subscribe({}, again); return () => { reads.delete(again); stop() } }, [again])
  return { data: state.key === key ? state.data : undefined, error: state.error && state.key === key, loading: state.loading || state.key !== key, at: state.at, again }
}

/** True when loading takes long enough to be worth showing. */
export function useSlow(loading: boolean, ms = 120) {
  const [slow, set] = useState(false)
  useEffect(() => { if (!loading) { set(false); return } const t = setTimeout(() => set(true), ms); return () => clearTimeout(t) }, [loading, ms])
  return slow
}
/** The time, for everything that counts down. */
export function useNow(every = 20000) {
  const [t, set] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => { const i = setInterval(() => set(Math.floor(Date.now() / 1000)), every); return () => clearInterval(i) }, [every])
  return t
}
