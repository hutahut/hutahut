import { useSyncExternalStore } from 'react'
import { adapter } from '../adapter'
import { useWallet, type WalletSession } from '../wallet/store'

/** Sample data can be used without a wallet: this made-up visitor stands in for one. Never on the real site. */
export const VISITOR = 'SampLeVisitor111111111111111111111111111111'
let guest = false
const heard = new Set<() => void>()
export const beGuest = (on: boolean) => { guest = on; heard.forEach((f) => f()) }
export interface Me { address: string | null; session: WalletSession | null; guest: boolean }
/** Who is looking: the connected wallet, or on sample data the visitor who asked to look around. */
export function useMe(): Me {
  const { session } = useWallet(), asked = useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, () => guest)
  const stand = adapter.sample && asked && !session
  return { session, address: session?.address ?? (stand ? VISITOR : null), guest: stand }
}
