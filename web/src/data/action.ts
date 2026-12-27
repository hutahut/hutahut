import { useRef, useState } from 'react'
import type { ActionOptions, Phase, Result, UiError } from '../adapter/types'
import { adapter } from '../adapter'
import { readAll } from './read'

/** After this many ms a sent transaction can no longer land, so sending it again cannot pay twice. */
export const LANDED = 90000

/** Runs one action: at most one at a time, with its phase and what went wrong. */
export function useAction() {
  const [phase, setPhase] = useState<Phase | null>(null), [error, setError] = useState<UiError | null>(null), busy = useRef(false), at = useRef(0)
  async function run<T>(act: (o: ActionOptions) => Promise<Result<T>>): Promise<T | null> {
    if (busy.current) return null
    busy.current = true; setError(null); setPhase('checking')
    try {
      const r = await act({ onProgress: setPhase })
      if (r.ok) return r.value
      at.current = Date.now(); setError(r.error)
    } catch { setError({ code: 'NETWORK' }) } finally { busy.current = false; setPhase(null) }
    return null
  }
  /** Sent, and nobody knows the result yet: the page reads again, and nothing is sent a second time while the first can still land. */
  const check = () => { readAll(); if (Date.now() - at.current > LANDED) setError(null) }
  return { run, phase, error, open: error?.code === 'UNCONFIRMED', check, clear: () => setError(null) }
}
const SAYS: Record<Phase, string> = { checking: 'Checking', waiting_for_wallet: 'Waiting for your wallet', sending: 'Sending', confirming: 'Confirming', done: 'Done' }
/** The sample asks no wallet, and says so. */
export const phaseText = (p: Phase) => (adapter.sample && p === 'waiting_for_wallet' ? 'Your wallet would sign here' : SAYS[p])
