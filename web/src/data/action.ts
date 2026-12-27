import { useRef, useState } from 'react'
import type { ActionOptions, Phase, Result, UiError } from '../adapter/types'
import { adapter } from '../adapter'

/** Runs one action: at most one at a time, with its phase and what went wrong. */
export function useAction() {
  const [phase, setPhase] = useState<Phase | null>(null), [error, setError] = useState<UiError | null>(null), busy = useRef(false)
  async function run<T>(act: (o: ActionOptions) => Promise<Result<T>>): Promise<T | null> {
    if (busy.current) return null
    busy.current = true; setError(null); setPhase('checking')
    try {
      const r = await act({ onProgress: setPhase })
      if (r.ok) return r.value
      setError(r.error)
    } catch { setError({ code: 'NETWORK' }) } finally { busy.current = false; setPhase(null) }
    return null
  }
  return { run, phase, error, clear: () => setError(null) }
}
const SAYS: Record<Phase, string> = { checking: 'Checking', waiting_for_wallet: 'Waiting for your wallet', sending: 'Sending', confirming: 'Confirming', done: 'Done' }
/** The sample asks no wallet, and says so. */
export const phaseText = (p: Phase) => (adapter.sample && p === 'waiting_for_wallet' ? 'Your wallet would sign here' : SAYS[p])
