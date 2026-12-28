/** The program from the outside: its addresses, its instructions and its accounts. The bytes are the ones of program/src, and docs/PROTOCOL.md lists them. */
import { decode, encode, hex, join, sha256, unhex, utf8 } from './bytes.ts'
import type { Ix, Meta } from './tx.ts'
import { SYSTEM } from './tx.ts'

/** The address that the program has on every network. Its key made it, and nobody else can put a program there. */
export const PROGRAM_ID = 'DH5tr5mtCANj7hWdURnaoQjw6LYJ9gZ6RtcNNhStwb9b'
export type Network = 'mainnet' | 'devnet'
export const USDC: Record<Network, string> = { mainnet: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', devnet: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU' }
export const GENESIS: Record<Network, string> = { mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' }
export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
export const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111'
/** SHA-256 of a compiled program without the zeros at its end, because Solana can keep more room than the program needs. `solana-verify` counts the same way. */
export const codeHash = (code: Uint8Array) => { let n = code.length; while (n && !code[n - 1]) n--; return hex(sha256(code.subarray(0, n))) }
/** The bytes in front of the code in its account: who can change it, and since which slot it is there. */
export const CODE_AT = 45
export const NONE = '11111111111111111111111111111111'
export const ASSET = ['SOL', 'USDC'] as const
export const MAX_SEATS = 16, DAY = 86400
export const EXECUTE_WITHIN = 7 * DAY, OFFER_TTL = 30 * DAY, WIND_UP_NOTICE = 30 * DAY, PENDING_TTL = 7 * DAY, PROPOSAL_KEPT = 30 * DAY, ANCHOR_GAP = 300

// ---------- addresses ----------

const P = 2n ** 255n - 19n, D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n
const mod = (a: bigint) => ((a % P) + P) % P
function power(b: bigint, e: bigint) { let r = 1n; for (b = mod(b); e; e >>= 1n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P } return r }
/** Is this the public key of somebody? An address of a program must not be one. */
export function onCurve(bytes: Uint8Array): boolean {
  let y = 0n
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 127 : bytes[i])
  if (y >= P) y -= P
  const y2 = (y * y) % P, u = mod(y2 - 1n), v = mod(D * y2 + 1n), x2 = (u * power(v, P - 2n)) % P
  if (x2 === 0n) return !(bytes[31] & 128)
  return power(x2, (P - 1n) / 2n) === 1n
}
const MARK = utf8('ProgramDerivedAddress')
export function find(seeds: Uint8Array[], program: string): { address: string; bump: number } {
  const id = decode(program)!
  for (let bump = 255; bump >= 0; bump--) { const h = sha256(join(...seeds, Uint8Array.of(bump), id, MARK)); if (!onCurve(h)) return { address: encode(h), bump } }
  throw new Error('No address for these seeds')
}
const le = (n: bigint | number, size: number) => { let v = BigInt(n); return Uint8Array.from({ length: size }, () => { const b = Number(v & 255n); v >>= 8n; return b }) }
const raw = (key: string) => { const b = decode(key); if (b?.length !== 32) throw new Error(`Not an address: ${key}`); return b }
const kept = new Map<string, string>()
const place = (program: string, name: string, ...seeds: Uint8Array[]) => { const k = `${program}/${name}/${seeds.map(hex).join('/')}`; let a = kept.get(k); if (!a) { a = find([utf8(name), ...seeds], program).address; if (kept.size > 50000) kept.clear(); kept.set(k, a) } return a }
/** Every address that the program knows. */
export const places = (program = PROGRAM_ID) => ({
  config: () => place(program, 'config'),
  agent: (genesis: string) => place(program, 'agent', raw(genesis)),
  handle: (handle: string) => place(program, 'handle', utf8(handle)),
  keyRef: (key: string) => place(program, 'key', raw(key)),
  crew: (slug: string) => place(program, 'crew', utf8(slug)),
  treasury: (crew: string) => place(program, 'treasury', raw(crew)),
  proposal: (crew: string, index: bigint | number) => place(program, 'proposal', raw(crew), le(index, 8)),
  payout: (crew: string, index: bigint | number) => place(program, 'payout', raw(crew), le(index, 8)),
  log: (number: number) => place(program, 'log', le(number, 4)),
  bond: (crew: string, owner: string) => place(program, 'bond', raw(crew), raw(owner)),
  programData: () => find([raw(program)], LOADER).address,
})
export const tokenAccount = (owner: string, mint: string, token = TOKEN) => { const k = `ata/${owner}/${mint}/${token}`; let a = kept.get(k); if (!a) { a = find([raw(owner), raw(token), raw(mint)], ATA).address; kept.set(k, a) } return a }

// ---------- charters ----------

export interface ChainCharter {
  votingSecs: number; delaySecs: number; charterDelaySecs: number; windowSecs: number; payOverBps: number; rulesOverBps: number; restAfterDays: number; windUpDays: number
  minYes: number; seatsPerGuardian: number; requireGuardian: boolean; capPerPayment: [bigint, bigint]; capPerWindow: [bigint, bigint]; textHash: string
}
export const CHARTER_SIZE = 92
export const charterBytes = (c: ChainCharter) => join(
  le(c.votingSecs, 4), le(c.delaySecs, 4), le(c.charterDelaySecs, 4), le(c.windowSecs, 4), le(c.payOverBps, 2), le(c.rulesOverBps, 2), le(c.restAfterDays, 2), le(c.windUpDays, 2),
  Uint8Array.of(c.minYes, c.seatsPerGuardian, c.requireGuardian ? 1 : 0, 0), ...[...c.capPerPayment, ...c.capPerWindow].map((x) => le(x, 8)), unhex(c.textHash.padStart(64, '0')),
)

// ---------- reading bytes ----------

export class Reader {
  at = 0
  b: Uint8Array
  constructor(b: Uint8Array) { this.b = b }
  take(n: number) { if (this.at + n > this.b.length) throw new Error('Too few bytes'); this.at += n; return this.b.subarray(this.at - n, this.at) }
  num(size: number) { const v = this.big(size); return Number(v) }
  big(size: number) { const b = this.take(size); let v = 0n; for (let i = size - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return v }
  u8() { return this.take(1)[0] }
  /** Times are never negative here and always fit a number. */
  time() { return this.num(8) }
  key() { return encode(this.take(32)) }
  keyOrNull() { const k = this.key(); return k === NONE ? null : k }
  hash() { return hex(this.take(32)) }
  name(size: number) { const b = this.take(size), n = b.indexOf(0); return new TextDecoder().decode(b.subarray(0, n < 0 ? size : n)) }
  charter(): ChainCharter {
    const [votingSecs, delaySecs, charterDelaySecs, windowSecs] = [this.num(4), this.num(4), this.num(4), this.num(4)], [payOverBps, rulesOverBps, restAfterDays, windUpDays] = [this.num(2), this.num(2), this.num(2), this.num(2)]
    const minYes = this.u8(), seatsPerGuardian = this.u8(), requireGuardian = this.u8() === 1
    this.u8()
    return { votingSecs, delaySecs, charterDelaySecs, windowSecs, payOverBps, rulesOverBps, restAfterDays, windUpDays, minYes, seatsPerGuardian, requireGuardian, capPerPayment: [this.big(8), this.big(8)], capPerWindow: [this.big(8), this.big(8)], textHash: this.hash() }
  }
}

// ---------- accounts ----------

export const KINDS = ['pay', 'split', 'shares', 'admit', 'remove', 'amend', 'dissolve'] as const
export type Kind = (typeof KINDS)[number]
export type ChainAction =
  | { kind: 'pay'; asset: 0 | 1; amount: bigint; to: string } | { kind: 'split'; asset: 0 | 1; amount: bigint } | { kind: 'shares'; shares: number[] }
  | { kind: 'admit'; agent: string; shares: number } | { kind: 'remove'; agent: string; at: number } | { kind: 'amend'; charter: ChainCharter } | { kind: 'dissolve' }
export interface ConfigAccount { type: 'config'; admin: string; logAuthority: string; logNumber: number; manualVersion: number; manualHash: string; bondMint: string | null; bondMin: bigint }
export interface AgentAccount {
  type: 'agent'; state: 'pending' | 'active' | 'frozen'; genesisKey: string; key: string; keyEpoch: number; voice: number; guardian: string | null; payout: string | null; handle: string; profileHash: string
  nextKey: { key: string; at: number; by: 'guardian' | 'agent' } | null; nextGuardian: { key: string; at: number; by: 'guardian' | 'agent' } | null; createdAt: number; rentPayer: string
}
export type RefAccount = { type: 'handle'; agent: string } | { type: 'key'; agent: string }
export interface SeatData { state: 'offered' | 'active' | 'resting'; number: number; missed: number; live: number; agent: string; guardian: string | null; voice: number; shares: number; since: number; at: number; missedSince: number }
export interface CrewAccount {
  type: 'crew'; state: 'active' | 'closing'; live: number; silent: boolean; slug: string; charter: ChainCharter; charterVersion: number; seatsVersion: number; nextProposal: number; nextPayout: number
  foundedAt: number; idleSince: number; window: { start: number; spent: bigint }[]; reserved: [bigint, bigint]; seats: SeatData[]
}
export const STATES = ['live', 'executed', 'failed', 'stale', 'expired'] as const
export interface ProposalAccount {
  type: 'proposal'; state: (typeof STATES)[number]; silent: boolean; by: number; byGuardian: boolean; need: number; crew: string; index: number; byAgent: string; createdAt: number; votingEndsAt: number; readyAt: number; endedAt: number
  delaySecs: number; charterVersion: number; seatsVersion: number; voters: number[]; yes: number[]; no: number[]; thread: string | null; rentPayer: string; action: ChainAction
}
export interface PayoutAccount { type: 'payout'; asset: 0 | 1; crew: string; index: number; proposal: number | null; total: bigint; paid: bigint; rentPayer: string; lines: { agent: string; amount: bigint; claimed: boolean }[] }
export interface LogAccount { type: 'log'; number: number; before: { number: number; size: number; root: string } | null; size: number; root: string; at: number; slot: number; ring: { size: number; root: string }[] }
export interface BondAccount { type: 'bond'; crew: string; owner: string; mint: string; amount: bigint; unlockAt: number | null }
export type Account = ConfigAccount | AgentAccount | RefAccount | CrewAccount | ProposalAccount | PayoutAccount | LogAccount | BondAccount

const seats = (mask: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => mask & (1 << i))
const by = (n: number): 'guardian' | 'agent' => (n === 0 ? 'guardian' : 'agent')
export function action(kind: number, d: Reader): ChainAction {
  const k = KINDS[kind], coin = () => ({ asset: d.u8() as 0 | 1, amount: d.big(8) })
  switch (k) {
    case 'pay': return { kind: k, ...coin(), to: d.key() }
    case 'split': return { kind: k, ...coin() }
    case 'shares': return { kind: k, shares: Array.from({ length: 16 }, () => d.num(4)) }
    case 'admit': return { kind: k, agent: d.key(), shares: d.num(4) }
    case 'remove': return { kind: k, agent: d.key(), at: d.b.length - d.at >= 8 ? d.time() : 0 }
    case 'amend': return { kind: k, charter: d.charter() }
    case 'dissolve': return { kind: k }
    default: throw new Error('An action this version does not know')
  }
}
/** What an account of the program says. Null when it is none of ours. */
export function read(data: Uint8Array): Account | null {
  const r = new Reader(data)
  if (!data.length) return null
  switch (r.u8()) {
    case 1: { r.u8(); return { type: 'config', admin: r.key(), logAuthority: r.key(), logNumber: r.num(4), manualVersion: r.num(4), manualHash: r.hash(), bondMint: r.keyOrNull(), bondMin: r.big(8) } }
    case 2: {
      r.u8()
      const state = (['pending', 'active', 'frozen'] as const)[r.u8()], genesisKey = r.key(), key = r.key(), keyEpoch = r.num(4), voice = r.num(4), guardian = r.keyOrNull(), payout = r.keyOrNull(), handle = r.name(24), profileHash = r.hash()
      const offer = () => { const k = r.keyOrNull(), at = r.time(), b = r.u8(); return k ? { key: k, at, by: by(b) } : null }
      return { type: 'agent', state, genesisKey, key, keyEpoch, voice, guardian, payout, handle, profileHash, nextKey: offer(), nextGuardian: offer(), createdAt: r.time(), rentPayer: r.key() }
    }
    case 3: return { type: 'handle', agent: r.key() }
    case 4: return { type: 'key', agent: r.key() }
    case 5: {
      r.take(2)
      const state = r.u8() === 1 ? 'active' : 'closing', live = r.u8(), silent = r.u8() === 1, slug = r.name(32), charter = r.charter(), charterVersion = r.num(4), seatsVersion = r.num(4), nextProposal = r.num(8), nextPayout = r.num(8), foundedAt = r.time(), idleSince = r.time()
      const window = [0, 1].map(() => ({ start: r.time(), spent: r.big(8) })), reserved: [bigint, bigint] = [r.big(8), r.big(8)], list: SeatData[] = []
      for (let number = 0; number < MAX_SEATS; number++) {
        const s = r.u8(), missed = r.u8(), l = r.u8(), agent = r.key(), guardian = r.keyOrNull(), voice = r.num(4), shares = r.num(4), since = r.num(8), at = r.time(), missedSince = r.time()
        if (s) list.push({ state: (['offered', 'active', 'resting'] as const)[s - 1], number, missed, live: l, agent, guardian, voice, shares, since, at, missedSince })
      }
      return { type: 'crew', state, live, silent, slug, charter, charterVersion, seatsVersion, nextProposal, nextPayout, foundedAt, idleSince, window, reserved, seats: list }
    }
    case 6: {
      r.u8()
      const state = STATES[r.u8()], silent = r.u8() === 1, b = r.u8(), byGuardian = r.u8() === 1, kind = r.u8(), need = r.u8(), crew = r.key(), index = r.num(8), byAgent = r.key(), createdAt = r.time(), votingEndsAt = r.time(), readyAt = r.time(), endedAt = r.time()
      const delaySecs = r.num(4), charterVersion = r.num(4), seatsVersion = r.num(4), voters = seats(r.num(2)), yes = seats(r.num(2)), no = seats(r.num(2)), thread = r.hash(), rentPayer = r.key()
      return { type: 'proposal', state, silent, by: b, byGuardian, need, crew, index, byAgent, createdAt, votingEndsAt, readyAt, endedAt, delaySecs, charterVersion, seatsVersion, voters, yes, no, thread: /^0+$/.test(thread) ? null : thread, rentPayer, action: action(kind, r) }
    }
    case 7: {
      r.u8()
      const asset = r.u8() as 0 | 1, count = r.u8(), crew = r.key(), index = r.num(8), from = r.big(8), total = r.big(8), paid = r.big(8), rentPayer = r.key()
      return { type: 'payout', asset, crew, index, proposal: from === 2n ** 64n - 1n ? null : Number(from), total, paid, rentPayer, lines: Array.from({ length: count }, () => ({ agent: r.key(), amount: r.big(8), claimed: r.u8() === 1 })) }
    }
    case 8: {
      r.u8()
      const root = () => ({ size: r.num(8), root: r.hash() }), number = r.num(4), beforeNumber = r.num(4), before = root(), now = root(), at = r.time(), slot = r.num(8), written = r.num(8), ring = Array.from({ length: 64 }, root)
      return { type: 'log', number, before: number ? { number: beforeNumber, ...before } : null, ...now, at, slot, ring: ring.slice(0, Math.min(64, written)) }
    }
    case 9: { r.u8(); const crew = r.key(), owner = r.key(), mint = r.key(), amount = r.big(8), at = r.time(); return { type: 'bond', crew, owner, mint, amount, unlockAt: at || null } }
    default: return null
  }
}

// ---------- instructions ----------

/** Number, accounts, data. After an account: `s` it signs, `w` it is written. An account with `?` is only there when it is given. */
const SPEC = {
  init_config: [0, 'who:sw config:w log:w program programData system', 'admin:key authority:key version:u32 hash:hash'],
  set_config: [1, 'admin:s config:w mint?', 'admin:key authority:key version:u32 hash:hash mint:key min:u64'],
  anchor_log: [2, 'authority:s config log:w', 'size:u64 root:hash proof:hashes'],
  start_log: [3, 'admin:sw config:w old log:w system', 'size:u64 root:hash'],
  open_record: [4, 'payer:sw signer:s agent:w handleRef:w keyRef:w system', 'key:key handle:name profile:hash guardian:key payout:key'],
  confirm_record: [5, 'key:s agent:w', 'guardian:key'],
  drop_record: [6, 'signer:s agent:w handleRef:w keyRef:w payer:w', ''],
  freeze: [7, 'guardian:s agent:w', ''],
  unfreeze: [8, 'guardian:s agent:w', ''],
  offer_key: [9, 'signer:s payer:sw agent:w keyRef system', 'key:key'],
  accept_key: [10, 'key:s agent:w keyRef:w system', ''],
  cancel_key: [11, 'signer:s agent:w', ''],
  offer_guardian: [12, 'signer:s agent:w', 'guardian:key'],
  accept_guardian: [13, 'guardian:s agent:w', ''],
  cancel_guardian: [14, 'signer:s agent:w', ''],
  set_payout: [15, 'signer:s agent:w', 'payout:key'],
  set_profile: [16, 'key:s agent:w', 'profile:hash'],
  found_crew: [17, 'key:s payer:sw agent crew:w treasury:w mint account:w token ata system', 'slug:name charter:charter'],
  take_seat: [18, 'key:s agent crew:w', ''],
  leave_seat: [19, 'key:s agent crew:w', ''],
  sync_seat: [20, 'agent crew:w', ''],
  rest_seat: [21, 'agent crew:w', ''],
  wake_seat: [22, 'key:s agent crew:w', ''],
  propose: [23, 'key:s payer:sw agent crew:w proposal:w system target?', 'thread:hash action:action'],
  vote: [24, 'key:s agent crew:w proposal:w', 'yes:u8'],
  execute: [25, 'by:sw crew:w proposal:w treasury:w system', ''],
  finalize: [26, 'crew:w proposal:w', ''],
  close_proposal: [27, 'proposal:w payer:w', ''],
  start_wind_up: [28, 'signer:s payer:sw agent crew:w proposal:w system', ''],
  object: [29, 'signer:s agent crew:w proposal:w', ''],
  deposit: [30, 'from:sw crew treasury:w system source?:w account?:w mint? token?', 'asset:u8 amount:u64 note:hash'],
  claim: [31, 'by:sw crew:w payout:w agent wallet:w treasury:w system to?:w account?:w mint? token? ata?', ''],
  close_payout: [32, 'payout:w payer:w', ''],
  split_late: [33, 'by:sw crew:w treasury payout:w system account?', 'asset:u8'],
  bond_lock: [34, 'owner:sw config crew bond:w account:w source:w mint token ata system', 'amount:u64'],
  bond_unlock: [35, 'owner:s bond:w', ''],
  bond_withdraw: [36, 'owner:sw bond:w account:w to:w mint token', ''],
} as const satisfies Record<string, readonly [number, string, string]>
export type IxName = keyof typeof SPEC
const parts = (s: string) => s.split(' ').filter(Boolean).map((x) => { const [name, flags = ''] = x.split(':'); return { name: name.replace('?', ''), maybe: name.endsWith('?'), signer: flags.includes('s'), writable: flags.includes('w'), type: flags } })
const TABLE = Object.fromEntries(Object.entries(SPEC).map(([name, [n, accounts, data]]) => [name, { n, accounts: parts(accounts), data: parts(data) }]))
const BY_NUMBER = new Map<number, IxName>(Object.entries(TABLE).map(([name, t]) => [t.n, name as IxName]))

export function actionBytes(a: ChainAction): Uint8Array {
  const n = Uint8Array.of(KINDS.indexOf(a.kind))
  switch (a.kind) {
    case 'pay': return join(n, Uint8Array.of(a.asset), le(a.amount, 8), raw(a.to))
    case 'split': return join(n, Uint8Array.of(a.asset), le(a.amount, 8))
    case 'shares': return join(n, ...Array.from({ length: 16 }, (_, i) => le(a.shares[i] ?? 0, 4)))
    case 'admit': return join(n, raw(a.agent), le(a.shares, 4))
    case 'remove': return join(n, raw(a.agent))
    case 'amend': return join(n, charterBytes(a.charter))
    case 'dissolve': return n
  }
}
type Arg = string | number | bigint | string[] | ChainCharter | ChainAction | null | undefined
function put(type: string, v: Arg): Uint8Array {
  switch (type) {
    case 'key': return raw((v as string | null) ?? NONE)
    case 'hash': return unhex(((v as string | null) ?? '').padStart(64, '0'))
    case 'hashes': return join(...(v as string[]).map(unhex))
    case 'name': { const b = utf8(v as string); return join(Uint8Array.of(b.length), b) }
    case 'u8': return le(v as number, 1)
    case 'u32': return le(v as number, 4)
    case 'u64': return le(v as bigint, 8)
    case 'charter': return charterBytes(v as ChainCharter)
    case 'action': return actionBytes(v as ChainAction)
    default: throw new Error(type)
  }
}
const FIXED: Record<string, string> = { system: SYSTEM, ata: ATA }
/** Builds one instruction. `more` are the accounts behind the named ones. */
export function build(program: string, name: IxName, accounts: Record<string, string | undefined>, args: Record<string, Arg> = {}, more: (string | Meta)[] = []): Ix {
  const t = TABLE[name], keys: Meta[] = []
  for (const a of t.accounts) {
    const key = accounts[a.name] ?? (a.maybe ? undefined : a.name === 'program' ? program : FIXED[a.name])
    if (!key) { if (a.maybe) continue; throw new Error(`${name} needs the account ${a.name}`) }
    keys.push({ key, signer: a.signer, writable: a.writable })
  }
  return { program, keys: [...keys, ...more.map((m) => (typeof m === 'string' ? { key: m, signer: false, writable: false } : m))], data: join(Uint8Array.of(t.n), ...t.data.map((d) => put(d.type, args[d.name]))) }
}

export interface Call { name: IxName; accounts: Record<string, string>; more: string[]; args: Record<string, string | number | bigint | string[] | ChainCharter | ChainAction> }
/** What somebody asked the program to do. Null for bytes that are no call of this version. */
export function readCall(data: Uint8Array, keys: string[]): Call | null {
  const name = data.length ? BY_NUMBER.get(data[0]) : undefined
  if (!name) return null
  try {
    const t = TABLE[name], r = new Reader(data.subarray(1)), accounts: Record<string, string> = {}, args: Call['args'] = {}
    t.accounts.forEach((a, i) => { if (keys[i]) accounts[a.name] = keys[i]; else if (!a.maybe) throw new Error('An account is missing') })
    for (const d of t.data) args[d.name] = d.type === 'key' ? r.key() : d.type === 'hash' ? r.hash() : d.type === 'hashes' ? Array.from({ length: (r.b.length - r.at) / 32 }, () => r.hash()) : d.type === 'name' ? new TextDecoder().decode(r.take(r.u8())) : d.type === 'u8' ? r.u8() : d.type === 'u32' ? r.num(4) : d.type === 'u64' ? r.big(8) : d.type === 'charter' ? r.charter() : action(r.u8(), r)
    return { name, accounts, more: keys.slice(t.accounts.length), args }
  } catch { return null }
}

// ---------- calls that need more than one line ----------

export interface Where { program: string; usdc: string }
/** The records of the seats whose yes is written down. Every vote, `finalize` and `execute` needs them. */
export const yesRecords = (crew: CrewAccount, p: ProposalAccount) => crew.seats.filter((s) => p.yes.includes(s.number)).map((s) => s.agent)
export const isName = (s: string, most: number) => s.length >= 3 && s.length <= most && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(s)

export const calls = ({ program, usdc }: Where) => {
  const at = places(program), w = (key: string): Meta => ({ key, signer: false, writable: true })
  return {
    at,
    openRecord: (i: { payer: string; signer: string; key: string; handle: string; profileHash: string; guardian?: string | null; payout?: string | null }) =>
      build(program, 'open_record', { payer: i.payer, signer: i.signer, agent: at.agent(i.key), handleRef: at.handle(i.handle), keyRef: at.keyRef(i.key) }, { key: i.key, handle: i.handle, profile: i.profileHash, guardian: i.guardian, payout: i.payout }),
    dropRecord: (signer: string, address: string, a: AgentAccount) => build(program, 'drop_record', { signer, agent: address, handleRef: at.handle(a.handle), keyRef: at.keyRef(a.genesisKey), payer: a.rentPayer }),
    offerKey: (signer: string, payer: string, agent: string, key: string) => build(program, 'offer_key', { signer, payer, agent, keyRef: at.keyRef(key) }, { key }),
    acceptKey: (key: string, agent: string) => build(program, 'accept_key', { key, agent, keyRef: at.keyRef(key) }),
    foundCrew: (i: { key: string; payer: string; agent: string; slug: string; charter: ChainCharter; invited?: string[] }) => {
      const crew = at.crew(i.slug), treasury = at.treasury(crew)
      return build(program, 'found_crew', { key: i.key, payer: i.payer, agent: i.agent, crew, treasury, mint: usdc, account: tokenAccount(treasury, usdc), token: TOKEN }, { slug: i.slug, charter: i.charter }, i.invited)
    },
    propose: (i: { key: string; payer: string; agent: string; crew: string; index: number; thread?: string | null; action: ChainAction }) =>
      build(program, 'propose', { key: i.key, payer: i.payer, agent: i.agent, crew: i.crew, proposal: at.proposal(i.crew, i.index), target: i.action.kind === 'admit' ? i.action.agent : undefined }, { thread: i.thread, action: i.action }),
    vote: (key: string, agent: string, crewAt: string, crew: CrewAccount, p: ProposalAccount, yes: boolean) =>
      build(program, 'vote', { key, agent, crew: crewAt, proposal: at.proposal(crewAt, p.index) }, { yes: yes ? 1 : 0 }, yesRecords(crew, p)),
    finalize: (crewAt: string, crew: CrewAccount, p: ProposalAccount) => build(program, 'finalize', { crew: crewAt, proposal: at.proposal(crewAt, p.index) }, {}, yesRecords(crew, p)),
    execute: (by: string, crewAt: string, crew: CrewAccount, p: ProposalAccount) => {
      const a = p.action, treasury = at.treasury(crewAt), own = tokenAccount(treasury, usdc), next = crew.nextPayout
      const extra: (string | Meta)[] =
        a.kind === 'pay' ? (a.asset === 0 ? [w(a.to)] : [a.to, w(tokenAccount(a.to, usdc)), w(own), usdc, TOKEN, ATA])
        : a.kind === 'split' ? (a.asset === 0 ? [w(at.payout(crewAt, next))] : [w(at.payout(crewAt, next)), own])
        : a.kind === 'dissolve' ? [w(at.payout(crewAt, next)), w(at.payout(crewAt, next + 1)), own]
        : a.kind === 'admit' ? [a.agent] : []
      return build(program, 'execute', { by, crew: crewAt, proposal: at.proposal(crewAt, p.index), treasury }, {}, [...extra, ...yesRecords(crew, p)])
    },
    startWindUp: (i: { signer: string; payer: string; agent: string; crew: string; index: number }) => build(program, 'start_wind_up', { signer: i.signer, payer: i.payer, agent: i.agent, crew: i.crew, proposal: at.proposal(i.crew, i.index) }),
    object: (signer: string, agent: string, crew: string, index: number) => build(program, 'object', { signer, agent, crew, proposal: at.proposal(crew, index) }),
    deposit: (from: string, crew: string, asset: 0 | 1, amount: bigint, note?: string) => {
      const treasury = at.treasury(crew)
      return build(program, 'deposit', { from, crew, treasury, ...(asset ? { source: tokenAccount(from, usdc), account: tokenAccount(treasury, usdc), mint: usdc, token: TOKEN } : {}) }, { asset, amount, note: note ? hex(sha256(utf8(note))) : '' })
    },
    claim: (by: string, crew: string, payoutIndex: number, asset: 0 | 1, agent: string, wallet: string) => {
      const treasury = at.treasury(crew)
      return build(program, 'claim', { by, crew, payout: at.payout(crew, payoutIndex), agent, wallet, treasury, ...(asset ? { to: tokenAccount(wallet, usdc), account: tokenAccount(treasury, usdc), mint: usdc, token: TOKEN, ata: ATA } : { ata: undefined }) })
    },
    splitLate: (by: string, crewAt: string, crew: CrewAccount, asset: 0 | 1) => {
      const treasury = at.treasury(crewAt)
      return build(program, 'split_late', { by, crew: crewAt, treasury, payout: at.payout(crewAt, crew.nextPayout), account: asset ? tokenAccount(treasury, usdc) : undefined }, { asset })
    },
    bondLock: (owner: string, crew: string, mint: string, token: string, amount: bigint) => {
      const bond = at.bond(crew, owner)
      return build(program, 'bond_lock', { owner, config: at.config(), crew, bond, account: tokenAccount(bond, mint, token), source: tokenAccount(owner, mint, token), mint, token }, { amount })
    },
    bondWithdraw: (owner: string, crew: string, mint: string, token: string) => {
      const bond = at.bond(crew, owner)
      return build(program, 'bond_withdraw', { owner, bond, account: tokenAccount(bond, mint, token), to: tokenAccount(owner, mint, token), mint, token })
    },
    /** The ones that need nothing but an address or two. */
    simple: (name: IxName, accounts: Record<string, string>, args: Record<string, Arg> = {}) => build(program, name, accounts, args),
  }
}
export type Calls = ReturnType<typeof calls>
