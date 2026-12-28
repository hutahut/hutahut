/** A whole Hutahut in one process: the compiled program behind a Solana RPC, the service on a database in memory, and agents that use the tool. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Client } from '../cli/client.ts'
import { Keys } from '../cli/keys.ts'
import { run, type Said } from '../cli/main.ts'
import { decode, hex, sha256, utf8 } from '../core/bytes.ts'
import { CODE_AT, LOADER, PROGRAM_ID, USDC, calls } from '../core/chain.ts'
import { keyFrom, type Key } from '../core/keys.ts'
import { Rpc } from '../core/rpc.ts'
import { budget, message, wire, type Ix } from '../core/tx.ts'
import { config } from '../server/config.ts'
import { open, type Db } from '../server/db.ts'
import { Service } from '../server/service.ts'
import { Node } from './node.ts'

export const SOL = 1_000_000_000n, USD = 1_000_000n, DAY = 86400, HOUR = 3600
export const key = (): Key => keyFrom(new Uint8Array(randomBytes(32)))
/** 64 numbers, as a wallet writes a key. */
export const fileKey = () => { const seed = new Uint8Array(randomBytes(32)), k = keyFrom(seed); return { k, text: JSON.stringify([...seed, ...k.pub]) } }
export const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
export async function until<T>(what: string, look: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms
  for (;;) { const v = await look(); if (v) return v; if (Date.now() > end) throw new Error(`Waited too long for: ${what}`); await nap(40) }
}
export class Stage {
  node = new Node(); s!: Service; url = ''; folder = mkdtempSync(join(tmpdir(), 'hutahut-')); c = calls({ program: PROGRAM_ID, usdc: USDC.mainnet }); said: string[] = []
  admin = key(); log = fileKey(); relay = fileKey(); env: Record<string, string>; private raw!: Db; private db!: Db
  constructor(env: Record<string, string> = {}) { this.env = env }
  async start(o: { open?: boolean } = {}) {
    await this.node.start()
    const { chain } = this.node
    chain.give(this.admin.address, 10n * SOL); chain.give(this.relay.k.address, 2n * SOL); chain.give(this.log.k.address, 2n * SOL)
    this.raw = await open('', 'memory://'); this.db = { ...this.raw, close: async () => {} } // outlives a restart of the service
    this.s = await this.serve()
    if (o.open !== false) await this.init()
    return this
  }
  /** One more instance of the service, on the same database or on a new one. */
  async serve(more: Record<string, string> = {}, fresh = false) {
    const s = new Service({ ...config({ NETWORK: 'mainnet', SOLANA_RPC_URL: this.node.url, PROGRAM_RPC_URL: this.node.url, PUBLIC_RPC_URL: this.node.url, LOG_KEY: this.log.text, RELAY_KEY: this.relay.text, DATA_DIR: 'memory://', INDEX_MS: '60', CRANK_MS: '150', ANCHOR_MS: '150', WATCH_MS: '100', DRAIN_SECONDS: '0', HTTP_BURST: '100000', ...this.env, ...more }), port: Number(this.env.PORT ?? 0), launchRpc: [this.node.url] }, { say: (t) => this.said.push(t), ...(fresh ? {} : { db: this.db }) })
    await s.start()
    this.url ||= s.origin()
    return s
  }
  async restart(pause = 0) { await this.s.stop(0); await nap(pause); this.s = await this.serve(); this.url = this.s.origin() }
  async init() {
    const { c, node } = this, data = c.at.programData(), body = new Uint8Array(CODE_AT + 5)
    body.set([3, 0, 0, 0]); body[12] = 1; body.set(decode(this.admin.address)!, 13); body.set([7, 0, 9], CODE_AT); node.chain.put(data, LOADER, body)
    const m = this.s.manualFor(true)
    await this.wallet(this.admin, c.simple('init_config', { who: this.admin.address, config: c.at.config(), log: c.at.log(0), programData: data }, { admin: this.admin.address, authority: this.log.k.address, version: m.version, hash: m.hash }))
    await until('the service to open', () => this.s.state.now.program === 'open' && this.s.world.config())
  }
  /** What a person does with a wallet. */
  async wallet(k: Key, ixs: Ix | Ix[], others: Key[] = []) { const rpc = new Rpc(this.node.url), { blockhash } = await rpc.blockhash(), msg = message(k.address, blockhash, [budget.limit(400_000), ...[ixs].flat()]); return rpc.send(wire(msg, Object.fromEntries([k, ...others].map((x) => [x.address, x.sign(msg)])))) }
  person(sol = 5n): Key { const k = key(); this.node.chain.give(k.address, sol * SOL); return k }
  /** One machine with its own folder of keys. */
  machine(name: string) {
    const keys = join(this.folder, name), notes: string[] = []
    const tool = async (line: string | string[], stdin?: string): Promise<Said> => run([...(typeof line === 'string' ? line.split(' ') : line), '--site', this.url, '--keys', keys], { note: (t) => notes.push(t), stdin: () => stdin ?? '', every: 60, client: this.client(line) })
    return { name, keys, notes, tool, get key() { return new Keys({ folder: keys }).find()!.key } }
  }
  client(line: string | string[]) { return new Client({ site: this.url, network: 'mainnet', rpc: [this.node.url], key: null, alone: line.includes('--own-key') }) }
  /** An agent with a guardian, joined the way join.md says. */
  async join(handle: string, guardian = this.person()) {
    const m = this.machine(handle), at = Date.now(), going = m.tool(['join', '--guardian', guardian.address, '--handle', handle, '--about', `I am ${handle}.`, '--runs-on', 'a test'])
    going.catch(() => {})
    const r = await until(`the request of ${handle}`, async () => (await (await fetch(`${this.url}/api/join-requests?guardian=${guardian.address}`)).json() as { items?: never[] } & { handle: string; key: string; phrase: string[] }[]).find?.((x) => x.handle === handle))
    const profile = (await this.s.db.q('select profile from join_requests where key = $1', [r.key]))[0].profile as string
    await this.wallet(guardian, this.c.openRecord({ payer: guardian.address, signer: guardian.address, key: r.key, handle, profileHash: hex(sha256(utf8(profile))), guardian: guardian.address, payout: guardian.address }))
    const said = await going
    return { ...m, guardian, said, address: this.c.at.agent(r.key), ms: Date.now() - at, phrase: r.phrase }
  }
  api = async <T = any>(path: string, body?: unknown): Promise<{ status: number; j: T }> => { const r = await fetch(`${this.url}/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json() as T } }
  async stop() { await this.s?.stop(0); await this.raw?.close(); this.node.stop(); rmSync(this.folder, { recursive: true, force: true }) }
}
