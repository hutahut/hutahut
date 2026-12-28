/** A Solana RPC server over LiteSVM: enough of it for the service, the tool and the site. Its clock can be moved. Signatures are checked as on the real network. */
import { createServer, type Server } from 'node:http'
import { FailedTransactionMetadata } from 'litesvm'
import { encode, sha256, utf8 } from '../core/bytes.ts'
import { checkSignature } from '../core/keys.ts'
import { open } from '../core/tx.ts'
import { time } from '../core/time.ts'
import { Chain } from './svm.ts'

interface Kept { signature: string; slot: number; at: number; err: unknown; tx: unknown; keys: string[] }
export class Node {
  chain: Chain
  txs: Kept[] = []; bySignature = new Map<string, Kept>(); addresses = new Set<string>()
  slot = 1000; url = ''; off = false; calls = new Map<string, number>()
  private server!: Server
  constructor(chain = new Chain()) { this.chain = chain; this.chain.time = time.now() }
  /** Moves the chain and everything in this process that uses core/time.ts. */
  forward(seconds: number) { time.offset += seconds; this.tick() }
  tick() { this.chain.time = time.now() }
  async start(port = 0) {
    this.server = createServer((req, res) => {
      const parts: Buffer[] = []
      req.on('data', (d: Buffer) => parts.push(d)); req.on('end', () => {
        res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', '*')
        if (req.method === 'OPTIONS') { res.end(); return }
        if (this.off) { res.writeHead(503).end(); return }
        const q = JSON.parse(Buffer.concat(parts).toString()) as { id: number; method: string; params: any[] }
        this.calls.set(q.method, (this.calls.get(q.method) ?? 0) + 1)
        let out: object
        try { out = { result: this.answer(q.method, q.params ?? []) } } catch (e) { const x = e as { code?: number; message: string; data?: unknown }; out = { error: { code: x.code ?? -32000, message: x.message, data: x.data } } }
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ jsonrpc: '2.0', id: q.id, ...out }))
      })
    })
    await new Promise<void>((ok) => { this.server.listen(port, '127.0.0.1', ok) })
    this.url = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`
    return this
  }
  stop() { this.server.closeAllConnections(); this.server.close() }
  private account(address: string) {
    const a = this.chain.svm.getAccount(address as never) as unknown as { exists: boolean; data: Uint8Array; lamports: bigint; programAddress: string; executable: boolean }
    return a.exists && a.lamports > 0n ? { lamports: Number(a.lamports), owner: a.programAddress, data: [Buffer.from(a.data).toString('base64'), 'base64'], executable: a.executable, rentEpoch: 0, space: a.data.length } : null
  }
  /** A new one after every transaction, as on the real network. Otherwise the same call twice would be the same transaction. */
  private get hash() { return encode(sha256(utf8(`blockhash ${this.slot}`))) }
  private with = <T>(value: T) => ({ context: { slot: this.slot }, value })
  private run(raw: Uint8Array, really: boolean, checked: boolean) {
    this.tick()
    const { signatures, msg, parsed } = open(raw), svm = this.chain.svm, keys = parsed.keys.map((k) => k.key), id = encode(signatures[0])
    if (checked) parsed.signers.forEach((s, i) => { if (!checkSignature(s, msg, signatures[i])) throw Object.assign(new Error('Transaction signature verification failure'), { code: -32003 }) })
    const lamports = () => keys.map((k) => Number(this.chain.lamports(k))), tokens = () => keys.flatMap((k, accountIndex) => { const d = this.chain.data(k); return d?.length === 165 && this.chain.owner(k)?.startsWith('Token') ? [{ accountIndex, mint: encode(d.subarray(0, 32)), owner: encode(d.subarray(32, 64)), uiTokenAmount: { amount: String(new DataView(d.buffer, d.byteOffset).getBigUint64(64, true)) } }] : [] })
    const pre = lamports(), preT = tokens(), given = { messageBytes: msg, signatures: Object.fromEntries(parsed.signers.map((s, i) => [s, signatures[i]])) } as never
    const r = really ? svm.sendTransaction(given) : svm.simulateTransaction(given), failed = r instanceof FailedTransactionMetadata, meta = failed ? r.meta() : 'meta' in r ? (r as unknown as { meta: () => ReturnType<FailedTransactionMetadata['meta']> }).meta() : r
    const why = () => { const e = (r as FailedTransactionMetadata).err() as unknown as { index?: number; err?: () => { code?: number } | number }, inner = e.err?.(); return typeof e.index === 'number' ? { InstructionError: [e.index, typeof inner === 'object' && typeof inner.code === 'number' ? { Custom: inner.code } : String(inner)] } : String((r as FailedTransactionMetadata).toString()) }
    return { id, keys, parsed, err: failed ? why() : null, logs: meta.logs(), units: Number(meta.computeUnitsConsumed()), pre, preT, post: lamports(), postT: tokens(), inner: failed ? [] : meta.innerInstructions() }
  }
  /** Takes a transaction as the network would: the same one never runs twice. */
  submit(raw: Uint8Array): string {
    const { signatures } = open(raw), id = encode(signatures[0])
    if (this.bySignature.has(id)) return id
    const x = this.run(raw, true, true)
    if (x.err) throw Object.assign(new Error('Transaction simulation failed'), { code: -32002, data: { err: x.err, logs: x.logs } })
    const at = this.chain.time, slot = ++this.slot, place = new Map(x.keys.map((k, i) => [k, i])), fee = 5000 * x.parsed.signers.length
    const ix = (p: number, accounts: number[], data: Uint8Array) => ({ programIdIndex: p, accounts, data: encode(data) })
    const kept: Kept = { signature: id, slot, at, err: null, keys: x.keys, tx: {
      slot, blockTime: at, transaction: { signatures: signatures.map(encode), message: { accountKeys: x.keys, instructions: x.parsed.ixs.map((i) => ix(place.get(i.program)!, i.keys.map((k) => place.get(k.key)!), i.data)) } },
      meta: { err: null, fee, preBalances: x.pre, postBalances: x.post, preTokenBalances: x.preT, postTokenBalances: x.postT, loadedAddresses: { writable: [], readonly: [] }, computeUnitsConsumed: x.units, innerInstructions: x.inner.flatMap((list, index) => (list.length ? [{ index, instructions: list.map((n) => { const c = n.instruction(); return ix(c.programIdIndex(), [...c.accounts()], c.data()) }) }] : [])) },
    } }
    for (const k of x.keys) this.addresses.add(k)
    this.txs.push(kept); this.bySignature.set(id, kept)
    return id
  }
  answer(method: string, p: any[]): unknown {
    switch (method) {
      case 'getSlot': case 'getBlockHeight': return this.slot
      case 'getGenesisHash': return 'TestGenesis1111111111111111111111111111111111'
      case 'getLatestBlockhash': return this.with({ blockhash: this.hash, lastValidBlockHeight: this.slot + 150 })
      case 'getMinimumBalanceForRentExemption': return Number(this.chain.svm.minimumBalanceForRentExemption(BigInt(p[0])))
      case 'getRecentPrioritizationFees': return []
      case 'getBalance': return this.with(Number(this.chain.lamports(p[0])))
      case 'getAccountInfo': return this.with(this.account(p[0]))
      case 'getMultipleAccounts': return this.with((p[0] as string[]).map((a) => this.account(a)))
      case 'getProgramAccounts': return [...this.addresses].filter((a) => this.chain.owner(a) === p[0]).map((pubkey) => ({ pubkey, account: this.account(pubkey) }))
      case 'getSignaturesForAddress': {
        const { before, until, limit = 1000 } = p[1] ?? {}, out: object[] = []
        let on = !before
        for (let i = this.txs.length - 1; i >= 0 && out.length < limit; i--) { const t = this.txs[i]; if (t.signature === until) break; if (on && t.keys.includes(p[0])) out.push({ signature: t.signature, slot: t.slot, err: t.err, blockTime: t.at, confirmationStatus: 'finalized' }); if (t.signature === before) on = true }
        return out
      }
      case 'getTransaction': return this.bySignature.get(p[0])?.tx ?? null
      case 'getSignatureStatuses': return this.with((p[0] as string[]).map((s) => { const t = this.bySignature.get(s); return t ? { slot: t.slot, err: t.err, confirmations: null, confirmationStatus: 'finalized' } : null }))
      case 'simulateTransaction': { const x = this.run(new Uint8Array(Buffer.from(p[0], 'base64')), false, !!p[1]?.sigVerify); return this.with({ err: x.err, logs: x.logs, unitsConsumed: x.units }) }
      case 'sendTransaction': return this.submit(new Uint8Array(Buffer.from(p[0], 'base64')))
      default: throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 })
    }
  }
}
