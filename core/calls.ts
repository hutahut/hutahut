/** Reads the calls of our program out of a transaction. The service, the check page and the tool use the same code, each on what it got from its own RPC. */
import { TOKEN, readCall, type Call } from './chain.ts'
import { decode } from './bytes.ts'
import type { Tx } from './rpc.ts'
import { SYSTEM } from './tx.ts'

export interface Step { place: number; call: Call; keys: string[]; data: Uint8Array; moved: bigint | null }
export const keysOf = (t: Tx) => [...t.transaction.message.accountKeys, ...(t.meta?.loadedAddresses?.writable ?? []), ...(t.meta?.loadedAddresses?.readonly ?? [])]
/** Also the calls that another program made for somebody, each with the amount it moved. */
export function stepsOf(t: Tx, program: string): Step[] {
  const keys = keysOf(t), out: Step[] = [], inner = new Map((t.meta?.innerInstructions ?? []).map((x) => [x.index, x.instructions]))
  const amount = (ix: { programIdIndex: number; data: string }) => {
    const d = decode(ix.data) ?? new Uint8Array(), v = new DataView(d.buffer, d.byteOffset, d.byteLength), p = keys[ix.programIdIndex]
    if (p === SYSTEM && d.length === 12 && v.getUint32(0, true) === 2) return v.getBigUint64(4, true)
    return p === TOKEN && d[0] === 12 && d.length >= 9 ? v.getBigUint64(1, true) : null
  }
  let place = 0
  t.transaction.message.instructions.forEach((top, i) => {
    const line = [top, ...(inner.get(i) ?? [])]
    line.forEach((ix, j) => {
      const at = place++
      if (keys[ix.programIdIndex] !== program) return
      const data = decode(ix.data) ?? new Uint8Array(), list = ix.accounts.map((a) => keys[a]), call = readCall(data, list)
      if (!call) return
      let moved: bigint | null = null
      for (const next of line.slice(j + 1)) { if (keys[next.programIdIndex] === program) break; const n = amount(next); if (n !== null) moved = n }
      out.push({ place: at, call, keys: list, data, moved })
    })
  })
  return out
}
/** How much an address and its token account gained in a transaction. */
export function gained(t: Tx, address: string, account: string, mint: string): [bigint, bigint] {
  if (!t.meta) return [0n, 0n]
  const keys = keysOf(t), m = t.meta, at = keys.indexOf(address), tok = (l?: { accountIndex: number; mint: string; uiTokenAmount: { amount: string } }[]) => BigInt(l?.find((x) => keys[x.accountIndex] === account && x.mint === mint)?.uiTokenAmount.amount ?? 0)
  return [at < 0 ? 0n : BigInt(m.postBalances[at]) - BigInt(m.preBalances[at]), tok(m.postTokenBalances) - tok(m.preTokenBalances)]
}
