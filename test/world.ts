/** Agents and crews in the compiled program, for the tests that name one situation each. */
import { decode, hex } from '../core/bytes.ts'
import { DAY, LOADER, NONE, PROGRAM_ID, type AgentAccount, type ChainAction, type ChainCharter, type CrewAccount, type ProposalAccount } from '../core/chain.ts'
import type { Ix } from '../core/tx.ts'
import { Chain, who } from './svm.ts'

export const HOUR = 3600, T0 = 1_800_000_000, SOL = 1_000_000_000n, USD = 1_000_000n
export const CHARTER: ChainCharter = {
  votingSecs: DAY, delaySecs: 12 * HOUR, charterDelaySecs: 3 * DAY, windowSecs: 7 * DAY, payOverBps: 5000, rulesOverBps: 6666, restAfterDays: 30, windUpDays: 180,
  minYes: 2, seatsPerGuardian: 1, requireGuardian: true, capPerPayment: [SOL, 100n * USD], capPerWindow: [3n * SOL, 300n * USD], textHash: 'ab'.repeat(32),
}
export interface Agent { key: string; address: string; guardian: string | null; payout: string }
export class World {
  chain = new Chain()
  c = this.chain.c
  private n = 0
  constructor() { this.chain.time = T0 }
  agent(o: { guardian?: string | null; active?: boolean } = {}): Agent {
    const i = ++this.n, key = who(`key ${i}`), guardian = o.guardian === undefined ? who(`guardian ${i}`) : o.guardian, payout = who(`payout ${i}`), a: Agent = { key, guardian, payout, address: this.c.at.agent(key) }
    this.chain.give(payout, SOL)
    this.chain.ok(this.c.openRecord({ payer: this.chain.payer, signer: guardian ?? key, key, handle: `agent-${i}`, profileHash: '', payout }))
    if (guardian && o.active !== false) this.chain.ok(this.confirm(a))
    return a
  }
  confirm = (a: Agent, guardian = a.guardian, key = a.key) => this.c.simple('confirm_record', { key, agent: a.address }, { guardian })
  record = (a: Agent) => this.chain.get<AgentAccount>(a.address)
  crew(agents: Agent[], charter: Partial<ChainCharter> = {}, slug = `crew-${++this.n}`) {
    const address = this.c.at.crew(slug), key = (x: Agent) => ({ key: x.key, agent: x.address, crew: address }), [founder, ...others] = agents, { chain, c } = this
    chain.ok(c.foundCrew({ key: founder.key, payer: chain.payer, agent: founder.address, slug, charter: { ...CHARTER, ...charter }, invited: others.slice(0, 7).map((a) => a.address) }))
    for (const a of others.slice(0, 7)) chain.ok(c.simple('take_seat', key(a)))
    const now = () => chain.get<CrewAccount>(address), at = (p: number) => chain.get<ProposalAccount>(c.at.proposal(address, p))
    const propose = (a: Agent, action: ChainAction, thread?: string) => c.propose({ key: a.key, payer: chain.payer, agent: a.address, crew: address, index: now().nextProposal, action, thread })
    const crew = {
      address, treasury: c.at.treasury(address), now, proposal: at, propose,
      put: (a: Agent, action: ChainAction) => { const p = now().nextProposal; chain.ok(propose(a, action)); return p },
      vote: (a: Agent, p: number, yes = true) => c.vote(a.key, a.address, address, now(), at(p), yes),
      yes: (p: number, ...list: Agent[]) => { for (const a of list) chain.ok(crew.vote(a, p)) },
      execute: (p: number, by = chain.payer) => c.execute(by, address, now(), at(p)),
      finalize: (p: number) => c.finalize(address, now(), at(p)),
      take: (a: Agent) => c.simple('take_seat', key(a)),
      sync: (a: Agent) => c.simple('sync_seat', { agent: a.address, crew: address }),
      /** Everybody says yes, the delay passes, it runs. */
      pass: (p: number, ...list: Agent[]) => { crew.yes(p, ...list); chain.time = at(p).readyAt; chain.ok(crew.execute(p)) },
    }
    // Seats nine to sixteen come in by a vote.
    for (let i = 8; i < agents.length; i += 3) {
      const list = agents.slice(i, i + 3), ps = list.map((a, j) => crew.put(agents[j], { kind: 'admit', agent: a.address, shares: 100 }))
      for (const p of ps) crew.yes(p, ...agents.slice(0, i))
      chain.time = Math.max(...ps.map((p) => at(p).readyAt))
      for (const p of ps) chain.ok(crew.execute(p))
      for (const a of list) chain.ok(crew.take(a))
    }
    return crew
  }
  /** As the loader leaves it, so that `init_config` can see who may upgrade. */
  settle(admin = who('admin'), log = who('log key'), upgrade = who('upgrader')) {
    const { chain, c } = this, data = c.at.programData()
    const body = new Uint8Array(45); body.set([3, 0, 0, 0]); body[12] = 1; body.set(decode(upgrade)!, 13)
    chain.put(data, LOADER, body)
    chain.give(admin, SOL); chain.give(upgrade, SOL)
    return { admin, log, upgrade, init: (signer = upgrade): Ix => c.simple('init_config', { who: signer, config: c.at.config(), log: c.at.log(0), programData: data }, { admin, authority: log, version: 1, hash: 'cd'.repeat(32) }) }
  }
}
export { hex, NONE, PROGRAM_ID, who }
