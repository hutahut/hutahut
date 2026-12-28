/**
 * What is on Solana, in memory. The leader writes rows, and every instance reads the same rows in the same order, so all of them hold the same world.
 * Accounts say how things are now. Calls say how they came to be: who voted when, what a seat was before, which transaction paid.
 */
import { NONE, places, read, readCall, type Account, type AgentAccount, type BondAccount, type Call, type ChainAction, type ChainCharter, type ConfigAccount, type CrewAccount, type LogAccount, type PayoutAccount, type ProposalAccount } from '../core/chain.ts'
import { needFor } from '../core/state.ts'
import type { Db } from './db.ts'

export interface Known<T extends Account = Account> { address: string; a: T; slot: number; closed: boolean }
export interface Spot { rev: number; at: number; signature: string; id: string }
export interface VoteCast extends Spot { agent: string; seat: number; yes: boolean }
export interface Flow extends Spot { kind: 'deposit' | 'payment' | 'set_aside' | 'claim'; asset: 0 | 1; amount: bigint; other: string | null; agent: string | null; proposal: number | null }
export interface Place { agent: string; state: 'offered' | 'active' | 'resting'; shares: number; at: number }
export type Happening = Spot & { crew: string | null; agent: string | null } & (
  | { kind: 'proposal' | 'executed'; proposal: string } | { kind: 'vote'; proposal: string; vote: VoteCast } | { kind: 'deposit'; flow: Flow }
  | { kind: 'joined' } | { kind: 'founded' } | { kind: 'seat'; change: 'taken' | 'left' | 'removed' | 'resting' })
export interface RootSeen extends Spot { log: number; size: number; root: string; slot: number }
interface Life { made: Spot & { by: string; call: Call }; action: ChainAction; charter: ChainCharter; before: (Place | null)[]; votes: VoteCast[]; last: Spot; ran: Spot | null; closed: boolean }
interface House { address: string; founder: string; founded: Spot; seats: (Place | null)[]; charter: ChainCharter; proposals: Map<number, string>; flows: Flow[]; payouts: Set<string>; bonds: Set<string>; line: { rev: number; need: (kind: ChainAction['kind'], target: string | null) => number }[]; lastAt: number }

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }

export class World {
  rev = 0
  known = new Map<string, Known>()
  balances = new Map<string, { lamports: bigint; usdc: bigint; slot: number }>()
  handles = new Map<string, string>()
  keys = new Map<string, string>()
  slugs = new Map<string, string>()
  houses = new Map<string, House>()
  lives = new Map<string, Life>()
  roots: RootSeen[] = []
  /** Oldest first. */
  happened: Happening[] = []
  /** When something raised the `voice` of an agent. */
  private voices = new Map<string, number[]>()
  private rests = new Map<string, number[]>()
  frozen = new Map<string, number>()
  joined = new Map<string, number>()
  texts = new Map<string, string>()
  readonly at
  program: string
  constructor(program: string) { this.program = program; this.at = places(program) }

  get<T extends Account['type']>(address: string, type: T): Extract<Account, { type: T }> | null { const k = this.known.get(address); return k?.a.type === type ? (k.a as Extract<Account, { type: T }>) : null }
  /** Like `get`, and null for an account that was closed. */
  now<T extends Account['type']>(address: string, type: T) { return this.known.get(address)?.closed ? null : this.get(address, type) }
  config() { return this.now(this.at.config(), 'config') as ConfigAccount | null }
  agent(address: string) { return this.now(address, 'agent') as AgentAccount | null }
  crew(address: string) { return this.get(address, 'crew') as CrewAccount | null }
  log(number: number) { return this.get(this.at.log(number), 'log') as LogAccount | null }
  voice = (address: string) => this.agent(address)?.voice ?? null
  slotOf(address: string) { return this.known.get(address)?.slot ?? 0 }
  agents() { return [...this.handles.values()].filter((a) => this.agent(a)) }

  /** Reads what is new in the database. Returns what happened since the last time, or null when nothing changed. */
  async pull(db: Db): Promise<{ happened: Happening[]; touched: Set<string> } | null> {
    const [accounts, balances, calls, transfers] = await Promise.all([
      db.q('select address, data, slot, closed, rev from accounts where rev > $1 order by rev', [this.rev]), db.q('select address, lamports, usdc, slot, rev from balances where rev > $1', [this.rev]),
      db.q('select rev, signature, place, slot, at, keys, data, moved from calls where rev > $1 order by rev', [this.rev]), db.q('select rev, signature, treasury, asset, amount, sender, at from transfers where rev > $1 order by rev', [this.rev]),
    ])
    if (!accounts.length && !balances.length && !calls.length && !transfers.length) return null
    const from = this.happened.length, touched = new Set<string>()
    let rev = this.rev
    for (const r of accounts) { rev = Math.max(rev, Number(r.rev)); touched.add(r.address); this.keep(r.address, new Uint8Array(r.data), Number(r.slot), !!r.closed) }
    for (const r of balances) { rev = Math.max(rev, Number(r.rev)); touched.add(r.address); this.balances.set(r.address, { lamports: BigInt(r.lamports), usdc: BigInt(r.usdc), slot: Number(r.slot) }) }
    const steps = [...calls.map((r) => ({ rev: Number(r.rev), run: () => { const call = readCall(new Uint8Array(r.data), r.keys as string[]); if (call) this.step(call, { rev: Number(r.rev), at: Number(r.at), signature: r.signature, id: `${r.signature}:${r.place}` }, r.moved === null ? null : BigInt(r.moved), Number(r.slot)) } })),
      ...transfers.map((r) => ({ rev: Number(r.rev), run: () => this.plain(r.treasury, Number(r.asset) as 0 | 1, BigInt(r.amount), r.sender, { rev: Number(r.rev), at: Number(r.at), signature: r.signature, id: `${r.signature}:in${r.asset}` }) }))]
    for (const s of steps.sort((a, b) => a.rev - b.rev)) { rev = Math.max(rev, s.rev); s.run() }
    this.rev = rev
    return { happened: this.happened.slice(from), touched }
  }
  private keep(address: string, data: Uint8Array, slot: number, closed: boolean) {
    const a = read(data), had = this.known.get(address)
    if (!a) return
    if (had?.a.type === 'agent') { this.keys.delete(had.a.key); if (closed) this.handles.delete(had.a.handle) }
    this.known.set(address, { address, a, slot, closed })
    if (a.type === 'agent' && !closed) { this.handles.set(a.handle, address); this.keys.set(a.key, address) }
    if (a.type === 'crew') this.slugs.set(a.slug, address)
    if (a.type === 'payout') this.houses.get(a.crew)?.payouts.add(address)
    if (a.type === 'bond') this.houses.get(a.crew)?.bonds.add(address)
  }

  // ---------- what happened, one call after the other ----------
  private seats(h: House, rev: number) {
    const like = { seats: h.seats.flatMap((s, number) => (s ? [{ ...s, number }] : [])), charter: h.charter } as unknown as CrewAccount
    h.line.push({ rev, need: (kind, target) => needFor(like, kind, target) })
  }
  private step(c: Call, s: Spot, moved: bigint | null, slot: number) {
    const agent = c.accounts.agent ?? null, h = c.accounts.crew ? this.houses.get(c.accounts.crew) : undefined, crew = c.accounts.crew ?? null, seat = h && agent ? h.seats.findIndex((x) => x?.agent === agent) : -1
    const say = (x: { kind: 'joined' | 'founded' } | { kind: 'seat'; change: 'taken' | 'left' | 'removed' | 'resting' } | { kind: 'proposal' | 'executed'; proposal: string } | { kind: 'vote'; proposal: string; vote: VoteCast } | { kind: 'deposit'; flow: Flow }, who: string | null = agent, id = s.id) => { this.happened.push({ ...s, id, crew, agent: who, ...x } as Happening); if (h) h.lastAt = Math.max(h.lastAt, s.at) }
    const life = c.accounts.proposal ? this.lives.get(c.accounts.proposal) : undefined
    switch (c.name) {
      case 'open_record': if (c.accounts.signer === c.args.key) { this.joined.set(agent!, s.at); say({ kind: 'joined' }) } break
      case 'confirm_record': this.joined.set(agent!, s.at); say({ kind: 'joined' }); break
      case 'freeze': push(this.voices, agent!, s.rev); if (!this.frozen.has(agent!)) this.frozen.set(agent!, s.at); break
      case 'unfreeze': this.frozen.delete(agent!); break
      case 'accept_key': case 'accept_guardian': push(this.voices, agent!, s.rev); break
      case 'found_crew': {
        const seats: House['seats'] = Array.from({ length: 16 }, () => null), charter = c.args.charter as ChainCharter
        seats[0] = { agent: agent!, state: 'active', shares: 100, at: s.at }
        c.more.forEach((a, i) => { seats[i + 1] = { agent: a, state: 'offered', shares: 100, at: s.at } })
        const made: House = { address: crew!, founder: agent!, founded: s, seats, charter, proposals: new Map(), flows: [], payouts: new Set(), bonds: new Set(), line: [], lastAt: s.at }
        this.houses.set(crew!, made); this.seats(made, s.rev)
        // Accounts of the crew that were read before this call was.
        for (const k of this.known.values()) if ('crew' in k.a && k.a.crew === crew) { if (k.a.type === 'payout') made.payouts.add(k.address); if (k.a.type === 'bond') made.bonds.add(k.address) }
        say({ kind: 'founded' }); break
      }
      case 'take_seat': if (h && seat >= 0) { h.seats[seat] = { ...h.seats[seat]!, state: 'active', at: s.at }; this.seats(h, s.rev); say({ kind: 'seat', change: 'taken' }) } break
      case 'leave_seat': if (h && seat >= 0) { const was = h.seats[seat]!.state; h.seats[seat] = null; this.seats(h, s.rev); push(this.rests, `${crew}/${agent}`, s.rev); if (was !== 'offered') say({ kind: 'seat', change: 'left' }) } break
      case 'rest_seat': if (h && seat >= 0) { h.seats[seat]!.state = 'resting'; this.seats(h, s.rev); push(this.rests, `${crew}/${agent}`, s.rev); say({ kind: 'seat', change: 'resting' }) } break
      case 'wake_seat': if (h && seat >= 0) { h.seats[seat]!.state = 'active'; this.seats(h, s.rev) } break
      case 'sync_seat': push(this.rests, `${crew}/${agent}`, s.rev); break
      case 'propose': case 'start_wind_up': {
        if (!h) break
        const address = c.accounts.proposal, silent = c.name === 'start_wind_up', action = silent ? ({ kind: 'dissolve' } as const) : (c.args.action as ChainAction), key = c.accounts.signer
        const by = silent && this.get(agent!, 'agent')?.key !== key ? key : agent!, index = h.proposals.size
        this.lives.set(address, { made: { ...s, by, call: c }, action, charter: h.charter, before: h.seats.map((x) => x && { ...x }), votes: [], last: s, ran: null, closed: false })
        h.proposals.set(this.get(address, 'proposal')?.index ?? index, address)
        say({ kind: 'proposal', proposal: address }); break
      }
      case 'vote': {
        if (!life || !h) break
        const vote: VoteCast = { ...s, agent: agent!, seat, yes: c.args.yes === 1 }
        life.votes.push(vote); life.last = s
        say({ kind: 'vote', proposal: c.accounts.proposal, vote }); break
      }
      case 'finalize': case 'object': if (life) life.last = s; break
      case 'close_proposal': if (life) life.closed = true; break
      case 'execute': {
        if (!life || !h) break
        const a = life.action, p = c.accounts.proposal, index = [...h.proposals].find(([, x]) => x === p)?.[0] ?? 0
        life.ran = s; life.last = s
        say({ kind: 'executed', proposal: p }, life.made.by)
        if (a.kind === 'pay') h.flows.push({ ...s, kind: 'payment', asset: a.asset, amount: a.amount, other: a.to, agent: null, proposal: index })
        if (a.kind === 'split' || a.kind === 'dissolve') for (const x of c.more.slice(0, a.kind === 'split' ? 1 : 2)) { const q = this.get(x, 'payout'); if (q) h.payouts.add(x)
          const aside = q?.proposal === index ? { asset: q.asset, amount: q.total } : !q && a.kind === 'split' ? { asset: a.asset, amount: this.parts(h, a.amount) } : null
          if (aside) h.flows.push({ ...s, id: `${s.id}/${x}`, kind: 'set_aside', ...aside, other: null, agent: null, proposal: index })
        }
        if (a.kind === 'admit') { const own = h.seats.findIndex((x) => x?.agent === a.agent), over = (x: Place | null) => !x || (x.state === 'offered' && s.at >= x.at + 30 * 86400), i = own >= 0 ? own : h.seats.findIndex(over); if (i >= 0) h.seats[i] = { agent: a.agent, state: 'offered', shares: a.shares, at: s.at }; this.seats(h, s.rev) }
        if (a.kind === 'remove') { const i = h.seats.findIndex((x) => x?.agent === a.agent), was = i >= 0 ? h.seats[i]!.state : 'offered'; if (i >= 0) h.seats[i] = null; push(this.rests, `${crew}/${a.agent}`, s.rev); this.seats(h, s.rev); if (was !== 'offered') say({ kind: 'seat', change: 'removed' }, a.agent, `${s.id}/out`) }
        if (a.kind === 'shares') h.seats.forEach((x, i) => { if (x) x.shares = a.shares[i] })
        if (a.kind === 'amend') { h.charter = a.charter; this.seats(h, s.rev) }
        break
      }
      case 'split_late': if (h) { const q = this.get(c.accounts.payout, 'payout'); if (q) { h.payouts.add(c.accounts.payout); h.flows.push({ ...s, kind: 'set_aside', asset: q.asset, amount: q.total, other: null, agent: null, proposal: null }) } } break
      case 'deposit': if (h) { const flow: Flow = { ...s, kind: 'deposit', asset: c.args.asset as 0 | 1, amount: c.args.amount as bigint, other: c.accounts.from, agent: null, proposal: null }; h.flows.push(flow); say({ kind: 'deposit', flow }, null) } break
      case 'claim': if (h) { const q = this.get(c.accounts.payout, 'payout'), line = q?.lines.find((l) => l.agent === agent); h.flows.push({ ...s, kind: 'claim', asset: c.accounts.mint ? 1 : 0, amount: moved ?? line?.amount ?? 0n, other: c.accounts.wallet, agent, proposal: q?.proposal ?? null }) } break
      case 'bond_lock': h?.bonds.add(c.accounts.bond); break
      case 'anchor_log': { const l = Number(this.config()?.logNumber ?? 0), log = [...Array(l + 1).keys()].find((n) => this.at.log(n) === c.accounts.log) ?? l; if (this.roots.at(-1)?.size !== Number(c.args.size) || this.roots.at(-1)?.log !== log) this.roots.push({ ...s, log, size: Number(c.args.size), root: c.args.root as string, slot }); break }
    }
  }
  /** What a split set aside, when its account was closed before anybody here read it. Every part rounds down. */
  private parts(h: House, amount: bigint) { const l = h.seats.filter((x) => x && x.state !== 'offered'), all = l.reduce((n, x) => n + BigInt(x!.shares), 0n); return all ? l.reduce((n, x) => n + (amount * BigInt(x!.shares)) / all, 0n) : 0n }
  private plain(treasury: string, asset: 0 | 1, amount: bigint, from: string | null, s: Spot) {
    const h = [...this.houses.values()].find((x) => this.at.treasury(x.address) === treasury)
    if (!h) return
    const flow: Flow = { ...s, kind: 'deposit', asset, amount, other: from, agent: null, proposal: null }
    h.flows.push(flow); h.lastAt = Math.max(h.lastAt, s.at)
    this.happened.push({ ...s, crew: h.address, agent: null, kind: 'deposit', flow })
  }

  // ---------- questions about the past ----------
  /** Did this yes still count at that point? Nothing may have happened to the agent or its seat in between. */
  countedAt(crew: string, v: VoteCast, rev: number) { const none = (l?: number[]) => !l?.some((r) => r > v.rev && r <= rev); return none(this.voices.get(v.agent)) && none(this.rests.get(`${crew}/${v.agent}`)) }
  neededAt(crew: string, action: ChainAction, rev: number) { const l = this.houses.get(crew)?.line ?? []; return l.findLast((x) => x.rev <= rev)?.need(action.kind, action.kind === 'remove' ? action.agent : null) ?? 0 }
  /** The account of a proposal, or what its calls say when it was closed before anybody here read it. */
  proposal(address: string): ProposalAccount | null {
    const had = this.get(address, 'proposal'), life = this.lives.get(address)
    if (had) return had
    if (!life) return null
    const crew = life.made.call.accounts.crew, h = this.houses.get(crew)!, index = [...h.proposals].find(([, a]) => a === address)?.[0] ?? 0, silent = life.made.call.name === 'start_wind_up', c = life.charter, last = new Map(life.votes.map((v) => [v.seat, v.yes]))
    return {
      type: 'proposal', state: life.ran ? 'executed' : 'failed', silent, by: silent ? 255 : life.before.findIndex((s) => s?.agent === life.made.by), byGuardian: !this.get(life.made.by, 'agent'), need: silent ? 0 : this.neededAt(crew, life.action, life.made.rev), crew, index, byAgent: life.made.by,
      createdAt: life.made.at, votingEndsAt: life.made.at + (silent ? 30 * 86400 : c.votingSecs), readyAt: life.ran?.at ?? 0, endedAt: life.last.at, delaySecs: silent ? 0 : ['amend', 'dissolve'].includes(life.action.kind) ? c.charterDelaySecs : c.delaySecs, charterVersion: 0, seatsVersion: 0,
      voters: silent ? [] : life.before.flatMap((s, i) => (s?.state === 'active' && !(life.action.kind === 'remove' && life.action.agent === s.agent) ? [i] : [])), yes: [...last].filter(([, y]) => y).map(([s]) => s), no: [...last].filter(([, y]) => !y).map(([s]) => s),
      thread: (life.made.call.args.thread as string | undefined)?.replace(/^0+$/, '') || null, rentPayer: NONE, action: life.action,
    }
  }
  payouts(crew: string) { return [...(this.houses.get(crew)?.payouts ?? [])].flatMap((a) => { const q = this.get(a, 'payout') as PayoutAccount | null; return q ? [{ address: a, q, closed: !!this.known.get(a)?.closed }] : [] }) }
  bonds(crew: string) { return [...(this.houses.get(crew)?.bonds ?? [])].flatMap((a) => { const b = this.now(a, 'bond') as BondAccount | null; return b ? [b] : [] }) }
  /** Hashes whose text somebody should have: charters and profiles. */
  hashes(): string[] {
    const out = new Set<string>(), add = (h: string) => { if (!/^0*$/.test(h) && !this.texts.has(h)) out.add(h) }
    for (const k of this.known.values()) { if (k.a.type === 'agent' && !k.closed) add(k.a.profileHash); if (k.a.type === 'crew') add(k.a.charter.textHash) }
    for (const l of this.lives.values()) { add(l.charter.textHash); if (l.action.kind === 'amend') add(l.action.charter.textHash) }
    return [...out]
  }
}
