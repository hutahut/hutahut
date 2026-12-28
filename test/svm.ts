/** The compiled program in LiteSVM, with a clock that the tests move. Signatures are not checked here: a call names its signers, and that is what the program looks at. */
import { LiteSVM, FailedTransactionMetadata } from 'litesvm'
import { readFileSync } from 'node:fs'
import { decode, encode, sha256, utf8 } from '../core/bytes.ts'
import { ATA, PROGRAM_ID, TOKEN, USDC, calls, read, tokenAccount, type Account } from '../core/chain.ts'
import { budget, message, type Ix } from '../core/tx.ts'
import { readError } from '../core/errors.ts'

export const SO = new URL('../program/out/test.so', import.meta.url)
export const who = (name: string) => encode(sha256(utf8(`test/${name}`)))
type Any = never
export interface Done { code: string | null; text: string; units: number; size: number; logs: string[] }
export class Chain {
  svm: LiteSVM
  c = calls({ program: PROGRAM_ID, usdc: USDC.mainnet })
  payer = who('payer')
  units = new Map<string, number>()
  private n = 0
  constructor(so: URL = SO) {
    this.svm = new LiteSVM().withSigverify(false).withBlockhashCheck(false).withTransactionHistory(0n)
    this.svm.addProgram(PROGRAM_ID as Any, new Uint8Array(readFileSync(so)))
    this.give(this.payer, 10n ** 15n)
    this.mint(USDC.mainnet, 6)
  }
  put(address: string, owner: string, data: Uint8Array, lamports?: bigint) {
    this.svm.setAccount({ address, data, executable: false, lamports: lamports ?? this.svm.minimumBalanceForRentExemption(BigInt(data.length)), programAddress: owner, space: BigInt(data.length) } as Any)
  }
  give(address: string, lamports: bigint) { this.put(address, '11111111111111111111111111111111', new Uint8Array(), this.lamports(address) + lamports) }
  mint(address: string, decimals: number, token = TOKEN, more: Uint8Array = new Uint8Array(), freeze: string | null = null) {
    const d = new Uint8Array(82); d[44] = decimals; d[45] = 1
    if (freeze) { d[46] = 1; d.set(decode(freeze)!, 50) }
    const all = more.length ? new Uint8Array(166 + more.length) : d
    if (more.length) { all.set(d); all[165] = 1; all.set(more, 166) }
    this.put(address, token, all)
  }
  lamports(address: string) { return this.svm.getBalance(address as Any) ?? 0n }
  data(address: string): Uint8Array | null { const a = this.svm.getAccount(address as Any) as unknown as { exists: boolean; data: Uint8Array }; return a.exists ? new Uint8Array(a.data) : null }
  owner(address: string): string | null { const a = this.svm.getAccount(address as Any) as unknown as { exists: boolean; programAddress: string }; return a.exists ? a.programAddress : null }
  get<T extends Account>(address: string): T { const d = this.data(address), a = d && read(d); if (!a) throw new Error(`Nothing at ${address}`); return a as T }
  tokens(owner: string, mint = USDC.mainnet, token = TOKEN) { const d = this.data(tokenAccount(owner, mint, token)); return d ? new DataView(d.buffer, d.byteOffset).getBigUint64(64, true) : 0n }
  /** Tokens out of thin air. */
  giveTokens(owner: string, amount: bigint, mint = USDC.mainnet, token = TOKEN) {
    const at = tokenAccount(owner, mint, token), had = this.data(at), d = had ?? new Uint8Array(165)
    if (!had) { d.set(decode(mint)!); d.set(decode(owner)!, 32); d[108] = 1 }
    new DataView(d.buffer, d.byteOffset).setBigUint64(64, this.tokens(owner, mint, token) + amount, true)
    this.put(at, token, d)
  }
  set time(t: number) { const c = this.svm.getClock(); c.unixTimestamp = BigInt(t); this.svm.setClock(c) }
  get time() { return Number(this.svm.getClock().unixTimestamp) }
  /** `units` 0: without the instruction that asks for more compute units. */
  send(ixs: Ix | Ix[], payer = this.payer, units = 1_000_000): Done {
    const list = Array.isArray(ixs) ? ixs : [ixs], msg = message(payer, encode(sha256(utf8('blockhash'))), [...(units ? [budget.limit(units)] : []), ...list]), signers = msg[0]
    const signature = new Uint8Array(64); new DataView(signature.buffer).setUint32(0, ++this.n)
    const keys = Array.from({ length: signers }, (_, i) => encode(msg.subarray(4 + i * 32, 36 + i * 32)))
    const r = this.svm.sendTransaction({ messageBytes: msg, signatures: Object.fromEntries(keys.map((k) => [k, signature])) } as Any), failed = r instanceof FailedTransactionMetadata, meta = failed ? r.meta() : r
    const used = Number(meta.computeUnitsConsumed()), name = list.map((i) => i.data[0]).join('+')
    if (!failed) this.units.set(name, Math.max(this.units.get(name) ?? 0, used))
    const size = 1 + signers * 64 + msg.length
    if (!failed) return { code: null, text: 'ok', units: used, size, logs: meta.logs() }
    const e = r.err() as unknown as { index?: number; err?: () => { code?: number } } , inner = e.err?.(), n = inner && typeof inner === 'object' ? inner.code : undefined
    const said = typeof n === 'number' ? readError({ InstructionError: [e.index, { Custom: n }] }) : { code: null, text: `${r.toString()}\n${meta.logs().join('\n')}` }
    return { code: said.code ?? said.text, text: said.text, units: used, size, logs: meta.logs() }
  }
  /** What would happen, without doing it. */
  try(ix: Ix, now: number): string | null {
    this.time = now
    const msg = message(this.payer, encode(sha256(utf8('blockhash'))), [budget.limit(1_000_000), ix]), signature = new Uint8Array(64)
    new DataView(signature.buffer).setUint32(0, ++this.n)
    const keys = Array.from({ length: msg[0] }, (_, i) => encode(msg.subarray(4 + i * 32, 36 + i * 32)))
    const r = this.svm.simulateTransaction({ messageBytes: msg, signatures: Object.fromEntries(keys.map((k) => [k, signature])) } as Any)
    if (!(r instanceof FailedTransactionMetadata)) return null
    const e = r.err() as unknown as { index?: number; err?: () => { code?: number } }, code = e.err?.()?.code
    return typeof code === 'number' ? readError({ InstructionError: [e.index, { Custom: code }] }).text : r.toString()
  }
  /** Sends and insists that it works. */
  ok(ixs: Ix | Ix[], payer?: string): Done { const d = this.send(ixs, payer); if (d.code) throw new Error(`${d.text}\n${d.logs.join('\n')}`); return d }
}
export { ATA }
