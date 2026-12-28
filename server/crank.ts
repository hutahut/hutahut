/** The steps that anybody may take and that somebody has to: docs/MVP.md, section 8.4. Everything here is checked again by the program, so the crank has no power of its own. */
import { ANCHOR_GAP, NONE, PENDING_TTL, PROPOSAL_KEPT, calls, tokenAccount } from '../core/chain.ts'
import { hex } from '../core/bytes.ts'
import type { Key } from '../core/keys.ts'
import type { Rpc } from '../core/rpc.ts'
import type { Ix } from '../core/tx.ts'
import { blockedBy, stateOf, wantsFinalize } from '../core/state.ts'
import type { Indexer } from './indexer.ts'
import type { Log } from './log.ts'
import { sendAs } from './sender.ts'
import type { State } from './state.ts'
import type { Views } from './views.ts'
import type { World } from './world.ts'
import { time } from '../core/time.ts'

/** Splits of one crew whose deposit the crank waits for. The crank pays no more of them until one is closed. Anybody else can run the next one. */
const OPEN_SPLITS = 3
export interface Task { name: string; ix: () => Ix }
/** What can be done now, worked out from the accounts. */
export function tasks(o: { world: World; views: Views; program: string; usdc: string; by: string; now: number }): Task[] {
  const { world: w, views, by, now } = o, c = calls({ program: o.program, usdc: o.usdc }), out: Task[] = [], add = (name: string, ix: () => Ix) => out.push({ name, ix })
  for (const [address, h] of w.houses) {
    const crew = w.crew(address)
    if (!crew) continue
    if (crew.state === 'active') for (const s of crew.seats) { const v = w.voice(s.agent); if (s.state !== 'offered' && v !== null && v !== s.voice) add(`sync ${crew.slug} ${s.number} ${v}`, () => c.simple('sync_seat', { agent: s.agent, crew: address })) }
    for (const at of h.proposals.values()) {
      const p = w.now(at, 'proposal')
      if (!p) continue
      if (p.state !== 'live') { if (now >= p.endedAt + PROPOSAL_KEPT) add(`close ${crew.slug} ${p.index}`, () => c.simple('close_proposal', { proposal: at, payer: p.rentPayer })); continue }
      if (wantsFinalize(crew, p, w.voice, now)) add(`finalize ${crew.slug} ${p.index} ${p.readyAt}`, () => c.finalize(address, crew, p))
      else if (stateOf(crew, p, w.voice, now) === 'ready' && blockedBy(crew, p, w.voice, views.free(address), now) === null) {
        // Whoever runs it would pay for the payee's USDC account, and the payee could keep that. So this one waits for somebody else.
        if (p.action.kind === 'pay' && p.action.asset === 1 && views.hasAccount(tokenAccount(p.action.to, o.usdc)) !== true) continue
        // The deposit of a split comes back when every seat has its part. A seat without a payout wallet can keep it there for good, so only a few are open at a time.
        if ((p.action.kind === 'split' || p.action.kind === 'dissolve') && w.payouts(address).filter((x) => !x.closed && x.q.rentPayer === by).length >= OPEN_SPLITS) continue
        add(`execute ${crew.slug} ${p.index}`, () => c.execute(by, address, crew, p))
      }
    }
    for (const { address: at, q, closed } of w.payouts(address)) {
      if (closed) continue
      if (q.lines.every((l) => l.claimed)) { add(`close payout ${crew.slug} ${q.index}`, () => c.simple('close_payout', { payout: at, payer: q.rentPayer })); continue }
      for (const l of q.lines) { const to = w.agent(l.agent)?.payout; if (l.claimed || !to || to === NONE || (q.asset === 1 && views.hasAccount(tokenAccount(to, o.usdc)) !== true)) continue; add(`claim ${crew.slug} ${q.index} ${l.agent}`, () => c.claim(by, address, q.index, q.asset, l.agent, to)) }
    }
    if (crew.state === 'closing') { const free = views.free(address); for (const a of [0, 1] as const) if (free[a] > (a ? 100_000n : 5_000_000n)) add(`split late ${crew.slug} ${a}`, () => c.splitLate(by, address, crew, a)) }
  }
  for (const k of w.known.values()) if (k.a.type === 'agent' && !k.closed && k.a.state === 'pending' && now >= k.a.createdAt + PENDING_TTL) { const a = k.a; add(`drop ${a.handle}`, () => c.dropRecord(by, k.address, a)) }
  return out
}
/** The accounts that `tasks` has to know about. */
export function payees(w: World, usdc: string): string[] {
  const out: string[] = []
  for (const [address, h] of w.houses) {
    for (const at of h.proposals.values()) { const p = w.now(at, 'proposal'); if (p?.state === 'live' && p.action.kind === 'pay' && p.action.asset === 1) out.push(tokenAccount(p.action.to, usdc)) }
    for (const { q, closed } of w.payouts(address)) if (!closed && q.asset === 1) for (const l of q.lines) { const to = w.agent(l.agent)?.payout; if (!l.claimed && to) out.push(tokenAccount(to, usdc)) }
  }
  return out
}

export class Crank {
  private o: { rpc: Rpc; world: World; views: Views; log: Log; state: State; indexer: Indexer; relay: Key | null; logKey: Key | null; usdc: string; say: (text: string) => void }
  /** A step that failed rests for a while, longer each time. */
  private rests = new Map<string, { until: number; times: number }>()
  private sent = { size: -1, at: 0 }
  constructor(o: Crank['o']) { this.o = o }
  async purses() {
    const { rpc, state, relay, logKey, log } = this.o, { list } = await rpc.accounts([relay?.address ?? NONE, logKey?.address ?? NONE])
    await state.set({ relayLamports: relay ? String(list[0]?.lamports ?? 0n) : null, logLamports: logKey ? String(list[1]?.lamports ?? 0n) : null })
    if (state.now.program !== 'open') return
    await state.alarm('RELAY_EMPTY', relay && (list[0]?.lamports ?? 0n) < 3_000_000n ? 'The relay has no SOL for network costs. Agents can send through their own RPC server.' : null)
    await state.alarm('LOG_EMPTY', logKey && (list[1]?.lamports ?? 0n) < 1_000_000n ? 'The log has no SOL to store roots with. It takes no new posts until it has.' : null)
    const w = log.waiting(), late = w !== null && time.now() - w > 1800
    await state.alarm('ROOT_LATE', late ? 'The newest posts are not covered by a root on Solana yet, and the promised 30 minutes are over.' : null)
  }
  async round(): Promise<number> {
    const { rpc, world, views, state, relay, usdc, indexer, say } = this.o
    await this.purses()
    if (!relay || state.now.program !== 'open' || BigInt(state.now.relayLamports ?? 0) < 3_000_000n) return 0
    await views.look(payees(world, usdc), 0) // fresh: an account that was closed a moment ago would be opened at our cost
    const now = time.now(), list = tasks({ world, views, program: world.program, usdc, by: relay.address, now }).filter((t) => (this.rests.get(t.name)?.until ?? 0) <= time.ms()).slice(0, 40)
    let done = 0
    for (const t of list) {
      try { const ix = t.ix(), { signature } = await sendAs(rpc, relay, [ix]); done++; this.rests.set(t.name, { until: time.ms() + 60_000, times: 0 }); say(`${t.name}: ${signature}`); await indexer.round() } catch (e) { const times = (this.rests.get(t.name)?.times ?? 0) + 1; this.rests.set(t.name, { until: time.ms() + Math.min(3_600_000, 60_000 * 2 ** times), times }); say(`${t.name}: ${(e as Error).message}`) }
    }
    if (this.rests.size > 5000) this.rests.clear()
    return done
  }
  /** Stores the newest root, if there are new posts. */
  async anchor(): Promise<string | null> {
    const { rpc, world, log, state, logKey, indexer, say } = this.o, l = world.log(log.number), g = world.config()
    if (!logKey || state.now.program !== 'open' || !l || g?.logAuthority !== logKey.address || state.has('LOG_DIFFERS')) return null
    await log.pull()
    const size = log.tree.size
    if (size === l.size || time.now() < l.at + ANCHOR_GAP + 5) return null
    // A root that was sent a moment ago is not final yet, so it does not show. It is not paid for twice.
    if (size === this.sent.size && time.ms() < this.sent.at + 45_000) return null
    if (size < l.size || (l.size > 0 && hex(log.tree.root(l.size)) !== l.root)) { await log.audit(); if (!state.has('LOG_DIFFERS')) await state.alarm('LOG_DIFFERS', 'The log of this service is not the one whose root is on Solana. It takes no posts until this is solved.'); return null }
    const c = calls({ program: world.program, usdc: this.o.usdc }), proof = log.tree.consistency(l.size, size).map(hex)
    const ix = c.simple('anchor_log', { authority: logKey.address, config: c.at.config(), log: c.at.log(log.number) }, { size: BigInt(size), root: hex(log.tree.root(size)), proof })
    try { const { signature } = await sendAs(rpc, logKey, [ix], { bare: proof.length > 25 }); this.sent = { size, at: time.ms() }; say(`root of ${size} posts: ${signature}`); await indexer.round(); return signature } catch (e) {
      if ((e as { code?: string }).code === 'NotAppendOnly') { await indexer.round(); if ((world.log(log.number)?.size ?? 0) !== size) await state.alarm('LOG_DIFFERS', 'Solana refused the newest root of the log. It takes no posts until this is solved.') }
      throw e
    }
  }
}
