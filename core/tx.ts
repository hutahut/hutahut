/** Transactions in the old format of 1,232 bytes, which every wallet can sign. */
import { decode, encode, join, unhex } from './bytes.ts'

export interface Meta { key: string; signer: boolean; writable: boolean }
export interface Ix { program: string; keys: Meta[]; data: Uint8Array }
export const MAX_TX = 1232

const short = (n: number) => { const out: number[] = []; do { let b = n & 127; n >>= 7; if (n) b |= 128; out.push(b) } while (n); return Uint8Array.from(out) }

/** The bytes that everybody signs. */
export function message(payer: string, blockhash: string, ixs: Ix[]): Uint8Array {
  const all = new Map<string, { signer: boolean; writable: boolean }>([[payer, { signer: true, writable: true }]])
  for (const ix of ixs) for (const k of [...ix.keys, { key: ix.program, signer: false, writable: false }]) {
    const had = all.get(k.key)
    all.set(k.key, { signer: k.signer || !!had?.signer, writable: k.writable || !!had?.writable })
  }
  const keys = [...all], rank = (m: { signer: boolean; writable: boolean }) => (m.signer ? 0 : 2) + (m.writable ? 0 : 1)
  keys.sort((a, b) => (a[0] === payer ? -1 : b[0] === payer ? 1 : rank(a[1]) - rank(b[1])))
  const place = new Map(keys.map(([k], i) => [k, i])), count = (f: (m: { signer: boolean; writable: boolean }) => boolean) => keys.filter(([, m]) => f(m)).length
  return join(
    Uint8Array.of(count((m) => m.signer), count((m) => m.signer && !m.writable), count((m) => !m.signer && !m.writable)),
    short(keys.length), ...keys.map(([k]) => decode(k)!), decode(blockhash)!, short(ixs.length),
    ...ixs.flatMap((ix) => [Uint8Array.of(place.get(ix.program)!), short(ix.keys.length), Uint8Array.from(ix.keys.map((k) => place.get(k.key)!)), short(ix.data.length), ix.data]),
  )
}
/** With places for the signatures. Missing ones are zero. */
export function wire(msg: Uint8Array, signatures: Record<string, Uint8Array> = {}): Uint8Array {
  const p = parse(msg)
  return join(short(p.signers.length), ...p.signers.map((s) => signatures[s] ?? new Uint8Array(64)), msg)
}

export interface Parsed { signers: string[]; keys: Meta[]; blockhash: string; ixs: Ix[] }
class Bytes {
  at = 0
  b: Uint8Array
  constructor(b: Uint8Array) { this.b = b }
  take(n: number) { if (n < 0 || this.at + n > this.b.length) throw new Error('The transaction is cut off'); this.at += n; return this.b.subarray(this.at - n, this.at) }
  u8() { return this.take(1)[0] }
  short() { let n = 0; for (let i = 0; i < 3; i++) { const b = this.u8(); n |= (b & 127) << (7 * i); if (!(b & 128)) return n } throw new Error('A length is too long') }
}
/** Reads a message of the old format. Anything else throws. */
export function parse(msg: Uint8Array): Parsed {
  const r = new Bytes(msg), signed = r.u8()
  if (signed & 128) throw new Error('Only the old transaction format is taken here')
  const readSigned = r.u8(), readOnly = r.u8(), n = r.short()
  if (!signed || signed > n || readSigned >= signed || readOnly > n - signed) throw new Error('The head of the transaction makes no sense')
  const keys: Meta[] = Array.from({ length: n }, (_, i) => ({ key: encode(r.take(32)), signer: i < signed, writable: i < signed - readSigned || (i >= signed && i < n - readOnly) }))
  if (new Set(keys.map((k) => k.key)).size !== n) throw new Error('An account is listed twice')
  const blockhash = encode(r.take(32)), at = (i: number) => { const k = keys[i]; if (!k) throw new Error('An account is missing'); return k }
  const ixs = Array.from({ length: r.short() }, () => { const program = at(r.u8()).key, list = Array.from(r.take(r.short()), at); return { program, keys: list, data: r.take(r.short()).slice() } })
  if (r.at !== msg.length) throw new Error('Bytes are left over')
  return { signers: keys.slice(0, signed).map((k) => k.key), keys, blockhash, ixs }
}
/** A whole transaction: its signatures and its message. */
export function open(tx: Uint8Array): { signatures: Uint8Array[]; msg: Uint8Array; parsed: Parsed } {
  if (tx.length > MAX_TX) throw new Error('The transaction is too large')
  const r = new Bytes(tx), signatures = Array.from({ length: r.short() }, () => r.take(64).slice()), msg = tx.slice(r.at), parsed = parse(msg)
  if (signatures.length !== parsed.signers.length) throw new Error('The number of signatures is wrong')
  return { signatures, msg, parsed }
}

const BUDGET = 'ComputeBudget111111111111111111111111111111'
const le = (n: bigint, size: number) => Uint8Array.from({ length: size }, (_, i) => Number((n >> BigInt(8 * i)) & 255n))
export const budget = {
  id: BUDGET,
  limit: (units: number): Ix => ({ program: BUDGET, keys: [], data: join(Uint8Array.of(2), le(BigInt(units), 4)) }),
  price: (microLamports: bigint): Ix => ({ program: BUDGET, keys: [], data: join(Uint8Array.of(3), le(microLamports, 8)) }),
}
export const SYSTEM = '11111111111111111111111111111111'
export const transfer = (from: string, to: string, lamports: bigint): Ix => ({ program: SYSTEM, keys: [{ key: from, signer: true, writable: true }, { key: to, signer: false, writable: true }], data: join(unhex('02000000'), le(lamports, 8)) })
