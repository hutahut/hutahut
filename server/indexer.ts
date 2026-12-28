/**
 * Follows the program at `finalized`. It stores calls and accounts as bytes, and World makes sense of them. Only the leader runs this.
 * A transaction is stored together with the accounts it touched and the cursor, so a kill in the middle loses nothing and doubles nothing.
 */
import { CODE_AT, LOADER, USDC, codeHash, read, tokenAccount, type Network } from '../core/chain.ts'
import { gained, keysOf, stepsOf, type Step } from '../core/calls.ts'
import { encode } from '../core/bytes.ts'
import type { Rpc, Raw, SignatureInfo, Tx } from '../core/rpc.ts'
import type { Db, Sql } from './db.ts'
import type { World } from './world.ts'
import type { State } from './state.ts'
import { time } from '../core/time.ts'

/** What came into a treasury in this transaction without a call of ours. */
export function plainOf(t: Tx, treasury: string, own: string, usdc: string, steps: Step[], keeps: bigint): { asset: 0 | 1; amount: bigint; from: string | null }[] {
  if (!t.meta) return []
  const keys = keysOf(t), m = t.meta, delta = gained(t, treasury, own, usdc)
  for (const s of steps) {
    if (s.call.accounts.treasury !== treasury) continue
    const usdcCall = s.call.name === 'deposit' ? s.call.args.asset === 1 : !!s.call.accounts.mint || s.call.more.includes(usdc), a = usdcCall ? 1 : 0
    if (s.call.name === 'found_crew') delta[0] -= keeps
    if (s.call.name === 'deposit') delta[a] -= s.moved ?? 0n
    if (s.call.name === 'claim' || s.call.name === 'execute') delta[a] += s.moved ?? 0n
  }
  // Who gave it: the account that lost the most.
  const lost = (post: number[], pre: number[]) => { let who: string | null = null, most = 0; pre.forEach((x, i) => { if (x - post[i] > most) { most = x - post[i]; who = keys[i] } }); return who }
  const giver = m.preTokenBalances?.filter((x) => x.mint === usdc && x.owner !== treasury).find((x) => BigInt(x.uiTokenAmount.amount) > BigInt(m.postTokenBalances?.find((y) => y.accountIndex === x.accountIndex)?.uiTokenAmount.amount ?? 0))?.owner
  return ([0, 1] as const).filter((a) => delta[a] > 0n).map((asset) => ({ asset, amount: delta[asset], from: asset ? giver ?? null : lost(m.postBalances, m.preBalances) }))
}
const tokensIn = (r: Raw | null) => (r && r.data.length >= 72 ? new DataView(r.data.buffer, r.data.byteOffset).getBigUint64(64, true) : 0n)

export class Indexer {
  private rpc: Rpc; private db: Db; private world: World; private state: State; private usdc: string; private program: string; private calm: number
  private keeps: bigint | null = null
  private treasuriesAt = 0; private programAt = 0; private auditAt = 0
  slot = 0
  constructor(o: { rpc: Rpc; db: Db; world: World; state: State; network: Network; program: string; usdc?: string; every?: number }) { this.rpc = o.rpc; this.db = o.db; this.world = o.world; this.state = o.state; this.program = o.program; this.calm = (o.every ?? 2500) * 6; this.usdc = o.usdc ?? USDC[o.network] }

  /** Gives out the next numbers. Only the leader writes, so nobody else takes one in between. */
  private async numbers(s: Sql) { const [r] = await s.q<{ n: number }>(`select greatest((select coalesce(max(rev), 0) from accounts), (select coalesce(max(rev), 0) from balances), (select coalesce(max(rev), 0) from calls), (select coalesce(max(rev), 0) from transfers)) as n`); let n = Number(r.n); return () => ++n }

  /** One round. Returns whether something new was stored. */
  async round(): Promise<boolean> {
    const t = Date.now()
    if (t - this.programAt > (this.state.now.program === 'open' ? 600_000 : this.calm)) { await this.lookAtProgram(); this.programAt = t }
    if (this.state.now.program !== 'open') return false
    const chainSlot = await this.rpc.slot(), [c] = await this.db.q('select signature from cursors where address = $1', [this.program]), list = await this.rpc.since(this.program, c?.signature)
    let stored = false
    for (let i = 0; i < list.length; i += 40) { await this.store(list.slice(i, i + 40)); await this.db.tell('world'); stored = true }
    this.keeps ??= await this.rpc.rent(0)
    if (stored || t - this.treasuriesAt > this.calm) { if (await this.treasuries()) { await this.db.tell('world'); stored = true } this.treasuriesAt = t }
    await this.state.set({ indexedSlot: Math.max(chainSlot, this.slot), chainSlot, seenAt: time.now(), keeps: String(this.keeps) })
    if (t - this.auditAt > 3_600_000) { this.auditAt = t; await this.audit() }
    return stored
  }
  /** Is the program there, has it been set up, and who can change it? */
  async lookAtProgram() {
    const { at } = this.world, data = at.programData(), { list: [p, d, g] } = await this.rpc.accounts([this.program, data, at.config()])
    const authority = d?.owner === LOADER && d.data[12] === 1 ? encode(d.data.subarray(13, 45)) : null
    // The settings first, then the word that it is open.
    if (g && p?.executable && !this.world.known.has(at.config())) await this.refresh([at.config(), at.log(0)])
    await this.state.set({ program: !p?.executable ? 'absent' : !g || g.owner !== this.program ? 'bare' : 'open', upgradeAuthority: authority, programHash: d?.owner === LOADER && d.data.length > CODE_AT ? codeHash(d.data.subarray(CODE_AT)) : null })
  }
  private async store(list: SignatureInfo[]) {
    const good = list.filter((x) => !x.err), txs = new Map<string, Tx>()
    for (let i = 0; i < good.length; i += 8) await Promise.all(good.slice(i, i + 8).map(async (x) => { const t = await this.rpc.transaction(x.signature); if (!t) throw new Error('A transaction is not there yet'); txs.set(x.signature, t) }))
    const steps = good.flatMap((x) => { const t = txs.get(x.signature)!; return stepsOf(t, this.program).map((s) => ({ ...s, signature: x.signature, slot: x.slot, at: x.blockTime ?? t.blockTime ?? time.now() })) })
    const touched = [...new Set(steps.flatMap((s) => s.keys))], last = list[list.length - 1]
    const accounts = await this.ours(touched, last.slot)
    await this.db.tx(async (s) => {
      const next = await this.numbers(s)
      for (const x of steps) await s.q('insert into calls (rev, signature, place, slot, at, keys, data, moved) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing', [next(), x.signature, x.place, x.slot, x.at, JSON.stringify(x.keys), x.data, x.moved === null ? null : String(x.moved)])
      await this.keep(s, next, accounts)
      await s.q('insert into cursors (address, signature, slot) values ($1,$2,$3) on conflict (address) do update set signature = excluded.signature, slot = excluded.slot', [this.program, last.signature, last.slot])
    })
    this.slot = Math.max(this.slot, last.slot)
  }
  private async ours(addresses: string[], slot?: number) {
    const r = await this.rpc.accounts(addresses, 'finalized', slot)
    return { slot: r.slot, list: addresses.map((address, i) => ({ address, raw: r.list[i]?.owner === this.program && read(r.list[i]!.data) ? r.list[i]! : null })).filter((x) => x.raw || this.world.known.has(x.address)) }
  }
  private async keep(s: Sql, next: () => number, a: Awaited<ReturnType<Indexer['ours']>>) {
    for (const x of a.list) {
      if (x.raw) await s.q('insert into accounts (address, data, slot, closed, rev) values ($1,$2,$3,false,$4) on conflict (address) do update set data = excluded.data, slot = excluded.slot, closed = false, rev = excluded.rev where accounts.slot <= excluded.slot', [x.address, x.raw.data, a.slot, next()])
      // The last bytes stay, so that a finished proposal can still be read here after its deposit went back.
      else await s.q('update accounts set closed = true, slot = $2, rev = $3 where address = $1 and not closed', [x.address, a.slot, next()])
    }
  }
  async refresh(addresses: string[]) { const a = await this.ours(addresses); await this.db.tx(async (s) => this.keep(s, await this.numbers(s), a)); await this.db.tell('world') }

  /** Balances of every treasury. When one moved, its own transactions are searched for transfers that did not come through the program. */
  private async treasuries(): Promise<boolean> {
    const list = [...this.world.houses.keys()].map((crew) => { const treasury = this.world.at.treasury(crew); return { treasury, own: tokenAccount(treasury, this.usdc) } })
    if (!list.length) return false
    const r = await this.rpc.accounts(list.flatMap((x) => [x.treasury, x.own])), moved = list.map((x, i) => ({ ...x, lamports: r.list[i * 2]?.lamports ?? 0n, usdc: tokensIn(r.list[i * 2 + 1]) })).filter((x) => { const b = this.world.balances.get(x.treasury); return !b || b.lamports !== x.lamports || b.usdc !== x.usdc })
    for (const x of moved) {
      const found: { signature: string; slot: number; at: number; asset: 0 | 1; amount: bigint; from: string | null }[] = [], cursors: { address: string; signature: string; slot: number }[] = [], seen = new Set<string>()
      for (const address of [x.treasury, x.own]) {
        const [c] = await this.db.q('select signature from cursors where address = $1', [address]), sigs = await this.rpc.since(address, c?.signature)
        for (const s of sigs) {
          if (s.err || seen.has(s.signature)) continue
          seen.add(s.signature)
          const t = await this.rpc.transaction(s.signature)
          if (!t) throw new Error('A transaction is not there yet')
          for (const p of plainOf(t, x.treasury, x.own, this.usdc, stepsOf(t, this.program), this.keeps!)) found.push({ signature: s.signature, slot: s.slot, at: s.blockTime ?? t.blockTime ?? 0, ...p })
        }
        if (sigs.length) cursors.push({ address, signature: sigs[sigs.length - 1].signature, slot: sigs[sigs.length - 1].slot })
      }
      await this.db.tx(async (s) => {
        const next = await this.numbers(s)
        for (const f of found.sort((a, b) => a.slot - b.slot)) await s.q('insert into transfers (rev, signature, treasury, asset, amount, sender, slot, at) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing', [next(), f.signature, x.treasury, f.asset, String(f.amount), f.from, f.slot, f.at])
        await s.q('insert into balances (address, lamports, usdc, slot, rev) values ($1,$2,$3,$4,$5) on conflict (address) do update set lamports = excluded.lamports, usdc = excluded.usdc, slot = excluded.slot, rev = excluded.rev', [x.treasury, String(x.lamports), String(x.usdc), r.slot, next()])
        for (const c of cursors) await s.q('insert into cursors (address, signature, slot) values ($1,$2,$3) on conflict (address) do update set signature = excluded.signature, slot = excluded.slot', [c.address, c.signature, c.slot])
      })
    }
    return moved.length > 0
  }
  /** Once an hour: everything the program owns, read again and compared. A difference is an alarm, never a silent repair. */
  async audit() {
    const all = await this.rpc.owned(this.program), same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
    const rows = new Map((await this.db.q('select address, data, closed from accounts where not closed')).map((r) => [r.address as string, new Uint8Array(r.data)])), off: string[] = []
    for (const x of all) { const had = rows.get(x.address); if (read(x.data) && (!had || !same(had, x.data))) off.push(x.address) }
    for (const a of rows.keys()) if (!all.some((x) => x.address === a)) off.push(a)
    // Something can have moved while this was read. Only what is still different a moment later counts.
    if (off.length) { await new Promise((ok) => setTimeout(ok, 5000)); const now = await this.rpc.accounts(off), later = await this.db.q('select address, data, closed from accounts where address = any($1)', [off]); for (let i = off.length - 1; i >= 0; i--) { const mine = later.find((r) => r.address === off[i]), theirs = now.list[i]?.owner === this.program ? now.list[i]!.data : null; if (theirs ? mine && !mine.closed && same(new Uint8Array(mine.data), theirs) : !mine || mine.closed) off.splice(i, 1) } }
    await this.state.alarm('INDEX_DIFFERS', off.length ? `${off.length} ${off.length === 1 ? 'account' : 'accounts'} on Solana ${off.length === 1 ? 'is' : 'are'} not what this site shows. Votes and payments are not affected.` : null)
  }
}
