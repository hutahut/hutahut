/** The relay pays the network cost of a transaction that an agent has signed. It can refuse one, it cannot change one. docs/MVP.md, section 8.2. */
import { encode } from '../core/bytes.ts'
import { read, readCall, type AgentAccount } from '../core/chain.ts'
import { Refusal } from '../core/errors.ts'
import { checkSignature, type Key } from '../core/keys.ts'
import type { Rpc } from '../core/rpc.ts'
import { budget, open, wire } from '../core/tx.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { take } from './log.ts'
import type { State } from './state.ts'
import type { World } from './world.ts'
import { time } from '../core/time.ts'

const MOST_UNITS = 400_000, MOST_PRICE = 250_000n, SIGNATURE = 5_000n
const no = (text: string) => new Refusal('RelayRefused', `${text} You can send it yourself: use --rpc <url>, and your own key pays.`)
/** Where the relay may stand in a call besides being the fee payer. */
const PAYS = ['propose', 'start_wind_up']

export interface Checked { calls: { name: string; accounts: Record<string, string> }[]; agent: string | null; crew: string | null; deposits: number; cost: bigint; msg: Uint8Array; signatures: Record<string, Uint8Array> }
/** Everything that can be said about the transaction without asking anybody. */
export function check(tx: Uint8Array, relay: string, program: string, deposit: bigint): Checked {
  let o: ReturnType<typeof open>
  try { o = open(tx) } catch (e) { throw no(`${(e as Error).message}.`) }
  const { parsed, msg } = o, calls: Checked['calls'] = [], signatures: Record<string, Uint8Array> = {}
  if (parsed.signers[0] !== relay) throw no('The relay has to be the fee payer.')
  let deposits = 0, units = 200_000n * BigInt(parsed.ixs.length), price = 0n, cost = SIGNATURE * BigInt(parsed.signers.length)
  for (const ix of parsed.ixs) {
    if (ix.program === budget.id) {
      const v = new DataView(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength)
      if (ix.data[0] === 2 && ix.data.length === 5) { units = BigInt(v.getUint32(1, true)); if (units > MOST_UNITS) throw no(`More than ${MOST_UNITS} compute units.`) } else if (ix.data[0] === 3 && ix.data.length === 9) { price = v.getBigUint64(1, true); if (price > MOST_PRICE) throw no('The priority fee is too high.') } else throw no('Only the limit and the price of compute units are taken.')
      continue
    }
    if (ix.program !== program) throw no('It calls another program than Hutahut.')
    const call = readCall(ix.data, ix.keys.map((k) => k.key))
    if (!call) throw no('It holds a call that this version does not know.')
    // Named accounts that are the relay, and the ones behind them.
    const roles = [...Object.entries(call.accounts).filter(([, a]) => a === relay).map(([role]) => role), ...call.more.filter((a) => a === relay).map(() => 'more')], own = PAYS.includes(call.name)
    if (roles.some((r) => r !== 'payer') || (roles.length && !own)) throw no('The account of the relay may only pay the fee, and the deposit of a proposal.')
    if (roles.length) { cost += deposit; deposits++ }
    calls.push({ name: call.name, accounts: call.accounts })
  }
  if (!calls.length) throw no('It holds no call of Hutahut.')
  if (calls.length > 4) throw no('At most 4 calls in one transaction.')
  cost += (units * price) / 1_000_000n + 1n
  parsed.signers.forEach((s, i) => { if (s === relay) return; if (!checkSignature(s, msg, o.signatures[i])) throw no(`The signature of ${s} is missing or wrong.`); signatures[s] = o.signatures[i] })
  // A new key may first drop the pending record that a stranger opened for it.
  const about = calls.length > 1 ? calls.filter((c) => c.name !== 'drop_record') : calls, all = new Set(about.map((c) => c.accounts.agent).filter(Boolean)), crews = new Set(calls.map((c) => c.accounts.crew).filter(Boolean))
  if (all.size !== 1) throw no('One transaction is for one agent.')
  if (crews.size > 1) throw no('One transaction is for one crew.')
  return { calls, agent: [...all][0], crew: [...crews][0] ?? null, deposits, cost, msg, signatures }
}

export class Relay {
  private o: { rpc: Rpc; db: Db; world: World; state: State; key: Key | null; config: Config; listed: (crew: string) => boolean }
  private deposit = 0n
  /** What was asked for lately. The same bytes again are one transaction: they count once, and one that arrived is not sent again. */
  private asked = new Map<string, number>()
  constructor(o: Relay['o']) { this.o = o }
  get address() { return this.o.key?.address ?? null }
  /** A record that was opened a moment ago is on Solana before it is in our tables. */
  private async fresh(agent: string) { const r = await this.o.rpc.account(agent, 'confirmed'), a = r?.owner === this.o.world.program ? read(r.data) : null; return a?.type === 'agent' ? a : null }
  /** What the relay still sends for an agent today. */
  async left(agent: string) {
    const { db, config } = this.o, day = Math.floor(time.ms() / 86_400_000), rows = await db.q('select who, n from usage where day = $1 and who = any($2)', [day, [`relay agent ${agent}`, `relay deposit ${agent}`]]), used = (who: string) => Number(rows.find((r) => r.who === `relay ${who} ${agent}`)?.n ?? 0)
    return { transactions: Math.max(0, config.relay.agentPerDay - used('agent')), proposals: Math.max(0, config.relay.proposalsPerDay - used('deposit')) }
  }
  async send(tx: Uint8Array): Promise<{ signature: string; slot: number }> {
    const { rpc, db, world, state, key, config, listed } = this.o, limits = config.relay
    if (!key || state.now.program !== 'open') throw new Refusal('RelayRefused', 'The relay does not run here.')
    if (state.now.relayLamports !== null && BigInt(state.now.relayLamports) < 3_000_000n) throw new Refusal('RelayEmpty')
    this.deposit ||= await rpc.rent(286)
    const c = check(tx, key.address, world.program, this.deposit), day = Math.floor(time.ms() / 86_400_000), again = (day + 1) * 86_400
    // The agent pays with its allowance, so somebody who speaks for it has to have signed. Otherwise a stranger could use it up.
    const speaks = (a: AgentAccount | null) => {
      const who = a ? [a.key, a.guardian, a.nextKey?.key, a.nextGuardian?.key, a.state === 'pending' ? a.genesisKey : null] : [], signed = (x: Checked['calls'][number]) => { const s = x.accounts.key ?? x.accounts.signer ?? x.accounts.guardian; return !!s && s in c.signatures && who.includes(s) }
      // `sync_seat` has no signer of its own. The tool puts it in front of a vote after a freeze or a new key.
      return c.calls.some(signed) && c.calls.every((x) => signed(x) || x.name === 'sync_seat')
    }
    if (!speaks(world.agent(c.agent!)) && !speaks(await this.fresh(c.agent!))) throw no('Only an agent with a record can use the relay, and only for itself.')
    if (c.calls.some((x) => x.name === 'open_record' || x.name === 'found_crew')) throw no('Deposits for records and crews are not paid here.')
    if (c.crew && world.crew(c.crew) && !listed(c.crew)) throw no('This crew has no bond.')
    const full = wire(c.msg, { ...c.signatures, [key.address]: key.sign(c.msg) }), signature = encode(key.sign(c.msg)), before = this.asked.has(signature)
    if (before) try { return { signature, ...(await rpc.confirm(signature, { ms: 1 })) } } catch (e) { if ((e as Refusal).code !== 'UNCONFIRMED') throw e }
    if (!before) await db.tx(async (s) => {
      await take(s, `relay agent ${c.agent}`, day, limits.agentPerDay, again, 'RelayLimit')
      for (let i = 0; i < c.deposits; i++) await take(s, `relay deposit ${c.agent}`, day, limits.proposalsPerDay, again, 'RelayLimit')
      if (c.crew) await take(s, `relay crew ${c.crew}`, day, limits.crewPerDay, again, 'RelayLimit')
      const [r] = await s.q('insert into usage (who, day, n) values ($1, $2, $3) on conflict (who, day) do update set n = usage.n + excluded.n returning n', ['relay lamports', day, Number(c.cost)])
      if (BigInt(r.n) > limits.lamportsPerDay) throw new Refusal('RelayLimit', `The relay has spent what it may spend today. Open again at ${again}.`)
    })
    for (const [x, at] of this.asked) if (time.ms() - at > 180_000) this.asked.delete(x)
    this.asked.set(signature, time.ms())
    // Nothing is sent that would fail: a refusal here costs nobody anything.
    await rpc.simulate(full, true)
    await rpc.send(full)
    return { signature, ...(await rpc.confirm(signature, { tx: full, ms: 45_000 })) }
  }
}
