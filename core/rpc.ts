/** Solana over JSON-RPC, with `fetch` alone. Several addresses can be given: the next one is asked when one does not answer. */
import { Refusal, readError } from './errors.ts'

export type Commitment = 'confirmed' | 'finalized'
export interface Raw { lamports: bigint; owner: string; data: Uint8Array; executable: boolean }
export interface SignatureInfo { signature: string; slot: number; err: unknown; blockTime: number | null }
interface TokenBalance { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } }
interface RawIx { programIdIndex: number; accounts: number[]; data: string }
export interface Tx {
  slot: number; blockTime: number | null
  transaction: { signatures: string[]; message: { accountKeys: string[]; instructions: RawIx[] } }
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[]; innerInstructions?: { index: number; instructions: RawIx[] }[] | null; loadedAddresses?: { writable: string[]; readonly: string[] }; computeUnitsConsumed?: number } | null
}
/** The endpoint did not answer, or answered with something that is no answer. */
export class Unreachable extends Error { code = 'NETWORK' }
export class RpcError extends Error {
  code: number
  data: unknown
  constructor(code: number, message: string, data?: unknown) { super(message); this.code = code; this.data = data }
}
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
export const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096)); return btoa(s) }
const wait = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) })

/** The least that is offered for a compute unit, in micro-lamports. Servers often say that others paid nothing, and then a transaction waits behind everybody. For a usual call this is about 0.000002 SOL. */
const FLOOR = 50_000

export class Rpc {
  urls: string[]
  private from = 0
  private timeout: number; private patience: number; private tries: number
  constructor(urls: string | string[], o: { timeout?: number; /** How long it waits for servers that ask to be left alone. */ patience?: number; /** 1: it asks once and says at once that there was no answer. */ tries?: number } = {}) { this.tries = o.tries ?? 3; this.patience = o.patience ?? 30_000; this.urls = [urls].flat().filter(Boolean); this.timeout = o.timeout ?? 12_000; if (!this.urls.length) throw new Error('No RPC address') }
  get host() { try { return new URL(this.urls[this.from]).host } catch { return this.urls[this.from] } }

  /** When each address may be asked again. A public server says for how long it wants to be left alone. */
  private rests: number[] = []
  /** Which ones failed, how often in a row, and until when another one goes first. The first address is the one that is meant to be used, so it gets its turn again. */
  private downs: { n: number; until: number }[] = []
  /** The first one in the order they were given that is neither resting nor down. If there is none, one that is only down, and then the one whose rest is over first. */
  private async turn(patient: boolean, not: Set<number>) {
    const now = Date.now(), rest = (i: number) => this.rests[i] ?? 0, down = (i: number) => this.downs[i]?.until ?? 0, all = this.urls.map((_, i) => i).filter((i) => !not.has(i)), free = all.filter((i) => rest(i) <= now)
    this.from = free.find((i) => down(i) <= now) ?? (free.length ? free.reduce((a, i) => (down(i) < down(a) ? i : a)) : all.reduce((a, i) => (rest(i) < rest(a) ? i : a)))
    if (patient && rest(this.from) > now) await wait(rest(this.from) - now)
    return this.from
  }
  async call<T>(method: string, params: unknown[] = [], tries = this.tries): Promise<T> {
    let last: unknown
    const patience = Date.now() + this.patience, not = new Set<number>()
    for (let i = 0; i < Math.max(tries, this.urls.length);) {
      const at = await this.turn(tries > 1, not)
      let busy = false
      try {
        const r = await fetch(this.urls[at], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(this.timeout) })
        const said = await r.json().catch(() => null) as { result?: T; error?: { code: number; message: string; data?: unknown } } | null
        busy = r.status === 429 || said?.error?.code === 429 || said?.error?.code === -32429
        if (busy) this.rests[at] = Date.now() + Math.min(15, Math.max(1, Number(r.headers.get('retry-after')) || 1)) * 1000
        // 403: this server does not take the method, or not from here. Another one may.
        if (typeof said?.error?.code === 'number' && r.status !== 429 && r.status !== 403 && ![-32005, -32429, 429, 403, -32004, -32014, -32016].includes(said.error.code)) throw new RpcError(said.error.code, said.error.message, said.error.data)
        if (r.ok && said && 'result' in said) { delete this.downs[at]; return said.result as T }
        throw new Unreachable(said?.error ? said.error.message : `HTTP ${r.status}`)
      } catch (e) {
        if (e instanceof RpcError) {
          // No such method, not with these parameters, or something inside: many servers leave a method out and say it like this. The others are asked, and nothing else changes.
          if (![-32601, -32602, -32603].includes(e.code) || not.size + 1 >= this.urls.length) throw e
          last = e; not.add(at); continue
        }
        last = e
        if (!busy && this.urls.length > 1) { const n = (this.downs[at]?.n ?? 0) + 1; this.downs[at] = { n, until: Date.now() + Math.min(300_000, 5_000 * 2 ** (n - 1)) } }
        // Being asked to wait is no failure: it does not use up a try as long as there is time.
        if (busy && tries > 1 && Date.now() < patience) continue
        await wait(250 * 2 ** Math.min(i, 4)); i++
      }
    }
    // An address can hold a key, so it is never part of the message.
    throw new Unreachable(`The Solana RPC did not answer (${last instanceof Unreachable || last instanceof RpcError ? last.message : (last as Error)?.name ?? 'no answer'})`)
  }

  slot(commitment: Commitment = 'finalized') { return this.call<number>('getSlot', [{ commitment }]) }
  genesis() { return this.call<string>('getGenesisHash') }
  /** In the order that was asked for. Null: there is no such account. */
  async accounts(addresses: string[], commitment: Commitment = 'finalized', minContextSlot?: number): Promise<{ slot: number; list: (Raw | null)[] }> {
    const groups = Array.from({ length: Math.ceil(addresses.length / 100) }, (_, i) => addresses.slice(i * 100, i * 100 + 100))
    let slot = Infinity
    const parts = await Promise.all(groups.map(async (g) => {
      const r = await this.call<{ context: { slot: number }; value: ({ lamports: number; owner: string; data: [string, string]; executable: boolean } | null)[] }>('getMultipleAccounts', [g, { encoding: 'base64', commitment, ...(minContextSlot ? { minContextSlot } : {}) }])
      slot = Math.min(slot, r.context.slot)
      return r.value.map((v) => v && { lamports: BigInt(v.lamports), owner: v.owner, data: bytes(v.data[0]), executable: v.executable })
    }))
    return { slot: addresses.length ? slot : 0, list: parts.flat() }
  }
  async account(address: string, commitment: Commitment = 'finalized') { return (await this.accounts([address], commitment)).list[0] }
  async owned(program: string, size?: number, first?: string): Promise<{ address: string; data: Uint8Array }[]> {
    const filters = [...(size ? [{ dataSize: size }] : []), ...(first ? [{ memcmp: { offset: 0, bytes: first } }] : [])]
    const r = await this.call<{ pubkey: string; account: { data: [string, string] } }[]>('getProgramAccounts', [program, { encoding: 'base64', commitment: 'finalized', ...(filters.length ? { filters } : {}) }])
    return r.map((x) => ({ address: x.pubkey, data: bytes(x.account.data[0]) }))
  }
  signatures(address: string, o: { before?: string; until?: string; limit?: number } = {}) { return this.call<SignatureInfo[]>('getSignaturesForAddress', [address, { limit: 1000, commitment: 'finalized', ...o }]) }
  /** Every transaction since `until`, oldest first. */
  async since(address: string, until?: string): Promise<SignatureInfo[]> {
    const all: SignatureInfo[] = []
    for (let before: string | undefined; ;) {
      const page = await this.signatures(address, { ...(before ? { before } : {}), ...(until ? { until } : {}) })
      all.push(...page)
      if (page.length < 1000) return all.reverse()
      before = page[page.length - 1].signature
    }
  }
  transaction(signature: string, commitment: Commitment = 'finalized') { return this.call<Tx | null>('getTransaction', [signature, { encoding: 'json', commitment, maxSupportedTransactionVersion: 1 }]) }
  rent(size: number) { return this.call<number>('getMinimumBalanceForRentExemption', [size]).then(BigInt) }
  async blockhash() { const r = await this.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }]); return r.value }
  /** Runs it without sending it. A failure of the program has its code. */
  async simulate(tx: Uint8Array, checked = false): Promise<{ units: number; logs: string[] }> {
    const { value: v } = await this.call<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>('simulateTransaction', [base64(tx), { encoding: 'base64', commitment: 'confirmed', ...(checked ? { sigVerify: true } : { sigVerify: false, replaceRecentBlockhash: true }) }])
    if (v.err) throw refused(v.err, v.logs)
    return { units: v.unitsConsumed ?? 0, logs: v.logs ?? [] }
  }
  /** One server takes it and says whether it can work. The others get it too, and nobody waits for them: a single server loses a transaction now and then, and the same signature lands only once. */
  async submit(params: unknown[]): Promise<string> {
    const signature = await this.call<string>('sendTransaction', params), first = this.from
    this.urls.forEach((url, i) => { if (i !== first && (this.rests[i] ?? 0) <= Date.now()) void fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [params[0], { encoding: 'base64', skipPreflight: true, maxRetries: 3 }] }), signal: AbortSignal.timeout(this.timeout) }).then((r) => r.arrayBuffer()).catch(() => {}) })
    return signature
  }
  async send(tx: Uint8Array): Promise<string> {
    try { return await this.submit([base64(tx), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 }]) } catch (e) {
      if (e instanceof RpcError && (e.data as { err?: unknown } | undefined)?.err) throw refused((e.data as { err: unknown }).err, (e.data as { logs?: string[] }).logs ?? null)
      throw e
    }
  }
  /** Waits until the network has it. Sends it again now and then, which is safe: the same signature lands once. */
  async confirm(signature: string, o: { tx?: Uint8Array; until?: number; commitment?: Commitment; ms?: number } = {}): Promise<{ slot: number }> {
    const end = Date.now() + (o.ms ?? 75_000)
    for (let i = 0; Date.now() < end; i++) {
      try {
        const { value: [s] } = await this.call<{ value: ({ slot: number; err: unknown; confirmationStatus: string } | null)[] }>('getSignatureStatuses', [[signature], { searchTransactionHistory: i > 20 }])
        if (s?.err) throw refused(s.err, null)
        if (s && (s.confirmationStatus === 'finalized' || (s.confirmationStatus === 'confirmed' && o.commitment !== 'finalized'))) return { slot: s.slot }
        if (!s && o.until && i % 8 === 7 && (await this.call<number>('getBlockHeight', [{ commitment: 'confirmed' }])) > o.until + 20) throw new Refusal('UNCONFIRMED', 'It did not land in time. Nothing changed.')
        if (!s && o.tx && i % 5 === 4) await this.send(o.tx).catch(() => null)
      } catch (e) { if (e instanceof Refusal) throw e }
      await wait(i < 10 ? 300 : 900)
    }
    throw new Refusal('UNCONFIRMED', 'Sent, but the result is not known yet.')
  }
  /** What others paid for these accounts lately, inside sensible bounds. Micro-lamports for each compute unit. */
  async price(writable: string[] = []): Promise<bigint> {
    try {
      const all = (await this.call<{ prioritizationFee: number }[]>('getRecentPrioritizationFees', [writable.slice(0, 100)], 1)).map((x) => x.prioritizationFee).sort((a, b) => a - b)
      return BigInt(Math.min(200_000, Math.max(FLOOR, all[Math.floor(all.length * 0.75)] ?? 0)))
    } catch { return BigInt(FLOOR) }
  }
}
/** The refusal that a failed transaction stands for. */
export function refused(err: unknown, logs: string[] | null): Refusal {
  const { code, text } = readError(err)
  if (code) return new Refusal(code)
  if (JSON.stringify(err)?.includes('BlockhashNotFound')) return new Refusal('UNCONFIRMED', 'It did not get through in time. Nothing changed.')
  const poor = /insufficient (lamports|funds)|InsufficientFundsForRent|InsufficientFundsForFee|AccountNotFound|InvalidAccountForFee/.test(`${text} ${JSON.stringify(err)} ${logs?.join(' ') ?? ''}`)
  return new Refusal(poor ? 'NOT_ENOUGH_SOL' : 'FAILED', poor ? '' : text)
}
