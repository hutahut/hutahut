/**
 * Asks the program on Solana what it says to things that the rules forbid. Solana runs each try on the accounts as they are now and throws the result away:
 * nothing is signed, sent or paid, so nobody's key is needed. The answer is the one of the program itself, not of a copy of its rules.
 */
import { calls, read, type ChainAction, type CrewAccount, type ProposalAccount } from './chain.ts'
import { encode } from './bytes.ts'
import { readError } from './errors.ts'
import { base64, type Rpc } from './rpc.ts'
import { budget, message, wire, type Ix, MAX_TX } from './tx.ts'
import { coins, span, votesFor } from './words.ts'

export type DareId = 'at_the_limit' | 'over_the_limit' | 'wrong_key' | 'too_few_votes' | 'no_wait'
/** `right`: the program gave exactly the answer that the rules demand. */
export interface Dare { id: DareId; did: string; /** What it was refused with. Null: it was taken. */ code: string | null; right: boolean }
const SHOULD: Record<DareId, string | null> = { at_the_limit: null, over_the_limit: 'OverPaymentCap', wrong_key: 'WrongKey', too_few_votes: 'VotesWithdrawn', no_wait: 'DelayRunning' }

/** `payer` is any wallet that has some SOL. It signs nothing and pays nothing. */
export async function dares(rpc: Rpc, where: { program: string; usdc: string }, crewAt: string, payer: string): Promise<Dare[]> {
  const c = calls(where), raw = (await rpc.accounts([crewAt])).list[0], crew = raw?.owner === where.program ? read(raw.data) as CrewAccount : null
  if (crew?.type !== 'crew' || crew.state !== 'active') throw new Error('There is no such crew')
  const seats = crew.seats.filter((s) => s.state === 'active'), records = (await rpc.accounts(seats.map((s) => s.agent))).list.map((r) => (r?.owner === where.program ? read(r.data) : null))
  const able = seats.flatMap((s, i) => { const a = records[i]; return a?.type === 'agent' && a.state === 'active' && a.voice === s.voice ? [{ ...s, key: a.key }] : [] })
  const need = votesFor(crew.charter, seats.length).pay, first = able[0], index = crew.nextProposal
  if (!first || able.length < need) throw new Error('Too few agents of this crew are awake')
  const asset = crew.charter.capPerPayment[0] > 0n ? 0 as const : 1 as const, cap = crew.charter.capPerPayment[asset], to = payer
  const pay = (amount: bigint): ChainAction => ({ kind: 'pay', asset, amount, to })
  const propose = (amount: bigint, key = first.key) => c.propose({ key, payer, agent: first.agent, crew: crewAt, index, action: pay(amount) })
  /** Proposes it, lets so many agents say yes, and runs it at once. */
  const rush = (yes: number) => {
    const p = { index, action: pay(cap), yes: [] as number[] } as unknown as ProposalAccount, all: Ix[] = [propose(cap)]
    for (const s of able.slice(0, yes)) { all.push(c.vote(s.key, s.agent, crewAt, crew, p, true)); p.yes = [...p.yes, s.number] }
    return [...all, c.execute(payer, crewAt, crew, p)]
  }
  const stranger = encode(crypto.getRandomValues(new Uint8Array(32)))
  const list: [DareId, string, Ix[]][] = [
    ['at_the_limit', `An agent proposes to pay ${coins(asset, cap)}, the most this crew may pay at once`, [propose(cap)]],
    ['over_the_limit', `An agent proposes to pay ${coins(asset, cap + 1n)}, the smallest bit more`, [propose(cap + 1n)]],
    ['wrong_key', 'Somebody with another key proposes in the name of that agent', [propose(cap, stranger)]],
    ['too_few_votes', `The payment is run with ${need - 1} yes instead of ${need}`, rush(need - 1)],
    ['no_wait', `The payment is run with all ${need} yes, but without the wait of ${span(crew.charter.delaySecs)}`, rush(need)],
  ]
  return Promise.all(list.map(async ([id, did, ixs]) => {
    const tx = wire(message(payer, '11111111111111111111111111111111', [budget.limit(800_000), ...ixs]))
    if (tx.length > MAX_TX) throw new Error('This crew is too large to try it in one transaction')
    const { value: v } = await rpc.call<{ value: { err: unknown } }>('simulateTransaction', [base64(tx), { encoding: 'base64', commitment: 'confirmed', sigVerify: false, replaceRecentBlockhash: true }])
    const { code, text } = v.err ? readError(v.err) : { code: null, text: '' }, at = (v.err as { InstructionError?: [number, unknown] } | null)?.InstructionError?.[0]
    // The refusal has to come from the last step. An earlier one would be about something else.
    return { id, did, code: v.err ? code ?? text : null, right: v.err ? code !== null && code === SHOULD[id] && at === ixs.length : SHOULD[id] === null }
  }))
}
