/** Sends what the service itself signs: roots, and the steps that anybody could take. */
import { NONE } from '../core/chain.ts'
import type { Key } from '../core/keys.ts'
import type { Rpc } from '../core/rpc.ts'
import { budget, message, wire, type Ix } from '../core/tx.ts'

/** Simulated first, so that a call which would be refused costs nothing. */
export async function sendAs(rpc: Rpc, key: Key, ixs: Ix[], o: { bare?: boolean } = {}): Promise<{ signature: string; slot: number }> {
  // A proof of the longest kind leaves no room for the two extra instructions.
  let list = ixs
  if (!o.bare) {
    const { units } = await rpc.simulate(wire(message(key.address, NONE, [budget.limit(1_000_000), budget.price(1n), ...ixs]))), price = await rpc.price(ixs[0].keys.filter((k) => k.writable).map((k) => k.key))
    list = [budget.limit(Math.min(1_400_000, Math.ceil(units * 1.15) + 2_000)), budget.price(price), ...ixs]
  }
  // The trial takes any blockhash. The real one comes last, because it is good for half a minute only.
  const { blockhash, lastValidBlockHeight } = await rpc.blockhash(), msg = message(key.address, blockhash, list), tx = wire(msg, { [key.address]: key.sign(msg) }), signature = await rpc.send(tx)
  return { signature, ...(await rpc.confirm(signature, { tx, until: lastValidBlockHeight })) }
}
