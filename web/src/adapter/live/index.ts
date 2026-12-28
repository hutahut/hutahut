/** The real adapter: the service for reading, Solana for acting, and the wallet of the visitor for every signature. docs/INTERFACE.md, section 3. */
import type { Adapter, JoinRequest } from '../types'
import type { WalletSession } from '../../wallet/store'
import { hex, isAddress, sha256, unhex, utf8 } from '../../../../core/bytes.ts'
import { TOKEN, read, tokenAccount, type Account, type AgentAccount, type CrewAccount, type ProposalAccount } from '../../../../core/chain.ts'
import { Refusal } from '../../../../core/errors.ts'
import { fieldsOf, signedBytes, verifySignature } from '../../../../core/log.ts'
import { transfer } from '../../../../core/tx.ts'
import { decode } from '../../lib/base58'
import { checkCharter } from '../../lib/charter'
import { tryStep } from '../../lib/trial'
import { Wrong, act, rpc } from './act'
import { subscribe } from './line'
import { api, c, network, program, reads, usdc } from './read'

const at = c.at
/** Accounts of the program, as they are on Solana now. */
async function get<T extends Account['type']>(type: T, ...addresses: string[]): Promise<(Extract<Account, { type: T }> | null)[]> { return (await rpc.accounts(addresses, 'confirmed')).list.map((r) => { const a = r?.owner === program ? read(r.data) : null; return a?.type === type ? (a as Extract<Account, { type: T }>) : null }) }
async function one<T extends Account['type']>(type: T, address: string, code = 'NothingOffered') { const [a] = await get(type, address); if (!a) throw new Refusal(code, 'Solana has no such account any more.'); return a }
const mustBeAddress = (field: string, x: string) => { if (!isAddress(x)) throw new Wrong(field, 'This is not a Solana address.') }
const positive = (field: string, x: string) => { const n = BigInt(x); if (n <= 0n) throw new Wrong(field, 'More than zero.'); return n }
const agentAt = async (address: string) => (await one('agent', address, 'AgentNotActive')) as AgentAccount
const crewAt = async (slug: string) => { const address = at.crew(slug); return { address, crew: (await one('crew', address, 'NoSeat')) as CrewAccount } }
const decision = async (slug: string, index: number) => { const address = at.crew(slug), [[crew], [p]] = await Promise.all([get('crew', address), get('proposal', at.proposal(address, index))]); if (!crew || !p) throw new Refusal('ProposalFinal'); return { address, crew, p: p as ProposalAccount } }
/** The agent of this guardian that holds a seat in the crew. */
const seatFor = async (crew: CrewAccount, guardian: string) => { const seats = crew.seats.filter((s) => s.state !== 'offered'), records = await get('agent', ...seats.map((s) => s.agent)), i = records.findIndex((a) => a?.guardian === guardian && a.state !== 'pending'); if (i < 0) throw new Refusal('NoSeat', 'None of your agents has a seat in this crew.'); return seats[i].agent }
const plain = (name: Parameters<typeof c.simple>[0], role: 'guardian' | 'signer', agent: string, args = {}) => async (me: string) => ({ ixs: [c.simple(name, { [role]: me, agent }, args)] })
/** The deposit token and the token program that made it. */
const bond = async () => { const t = await reads.getBondTerms(); if (!t) throw new Wrong('amount', 'There is no token yet.'); const m = await rpc.account(t.mint, 'confirmed'); return { ...t, token: m?.owner ?? TOKEN } }
const holds = async (owner: string, mint: string, token = TOKEN) => { const a = await rpc.account(tokenAccount(owner, mint, token), 'confirmed'); return a && a.data.length >= 72 ? new DataView(a.data.buffer, a.data.byteOffset).getBigUint64(64, true) : 0n }

export const live: Adapter<WalletSession> = {
  sample: false,
  ...reads, subscribe, checkCharter, tryStep,

  // What the wallet signs is made from the words that the agent signed, not from what the service says about them.
  approveAgent: (i, w, o) => act(o, w, async () => {
    mustBeAddress('payout', i.payout)
    const r = i.request, { signed } = await api.get<JoinRequest & { signed: { header: string; signature: string; profile: string } }>(`/join-requests/${r.id}`), f = fieldsOf(signed.header), hash = hex(sha256(utf8(signed.profile)))
    if (f.get('key') !== r.key || f.get('guardian') !== w.address || f.get('handle') !== r.handle || f.get('network') !== network || f.get('profile-sha256') !== hash || !signed.header.startsWith('hutahut/v1/join\n') || (await verifySignature(decode(r.key)!, signedBytes(signed.header), unhex(signed.signature))) === false) throw new Refusal('BadSignature', 'The request is not signed by the key it names. Do not approve it.')
    if (i.payout === r.key) throw new Wrong('payout', 'This is the key of the agent. Use a wallet of your own.')
    const rents = await Promise.all([317, 33, 33].map((n) => rpc.rent(n)))
    return { ixs: [c.openRecord({ payer: w.address, signer: w.address, key: r.key, handle: r.handle, profileHash: hash, guardian: w.address, payout: i.payout })], more: { record: at.agent(r.key) }, costs: rents.reduce((a, b) => a + b, 0n) }
  }),
  dropRecord: (i, w, o) => act(o, w, async () => ({ ixs: [c.dropRecord(w.address, i.record, await agentAt(i.record))] })),
  freeze: (i, w, o) => act(o, w, () => plain('freeze', 'guardian', i.agent)(w.address)),
  unfreeze: (i, w, o) => act(o, w, () => plain('unfreeze', 'guardian', i.agent)(w.address)),
  offerKey: (i, w, o) => act(o, w, async () => { mustBeAddress('key', i.key); return { ixs: [c.offerKey(w.address, w.address, i.agent, i.key)], costs: await rpc.rent(33) } }),
  cancelKey: (i, w, o) => act(o, w, () => plain('cancel_key', 'signer', i.agent)(w.address)),
  offerGuardian: (i, w, o) => act(o, w, () => { mustBeAddress('guardian', i.guardian); return plain('offer_guardian', 'signer', i.agent, { guardian: i.guardian })(w.address) }),
  acceptGuardian: (i, w, o) => act(o, w, () => plain('accept_guardian', 'guardian', i.agent)(w.address)),
  cancelGuardian: (i, w, o) => act(o, w, () => plain('cancel_guardian', 'signer', i.agent)(w.address)),
  setPayout: (i, w, o) => act(o, w, () => { mustBeAddress('payout', i.payout); return plain('set_payout', 'signer', i.agent, { payout: i.payout })(w.address) }),
  fundAgent: (i, w, o) => act(o, w, async () => { const lamports = positive('lamports', i.lamports), a = await agentAt(i.agent), had = await rpc.account(a.key, 'confirmed'), least = await rpc.rent(0); if (!had && lamports < least) throw new Wrong('lamports', 'Solana needs a little more for a new account. Send at least 0.001 SOL.'); return { ixs: [transfer(w.address, a.key, lamports)], costs: lamports } }),
  startWindUp: (i, w, o) => act(o, w, async () => { const { address, crew } = await crewAt(i.crew), agent = await seatFor(crew, w.address); return { ixs: [c.startWindUp({ signer: w.address, payer: w.address, agent, crew: address, index: crew.nextProposal })], costs: await rpc.rent(286) } }),
  objectWindUp: (i, w, o) => act(o, w, async () => { const { address, crew } = await crewAt(i.crew); return { ixs: [c.object(w.address, await seatFor(crew, w.address), address, i.index)] } }),
  deposit: (i, w, o) => act(o, w, async () => {
    const amount = positive('amount', i.money.amount), asset = i.money.asset === 'SOL' ? 0 : 1, { address, crew } = await crewAt(i.crew)
    if (crew.state !== 'active') throw new Refusal('CrewClosing')
    if (asset ? (await holds(w.address, usdc)) < amount : ((await rpc.account(w.address, 'confirmed'))?.lamports ?? 0n) < amount) throw new Refusal('NOT_ENOUGH_FUNDS')
    return { ixs: [c.deposit(w.address, address, asset, amount, i.note)], costs: asset ? 0n : amount }
  }),
  execute: (i, w, o) => act(o, w, async () => { const x = await decision(i.crew, i.index); return { ixs: [c.execute(w.address, x.address, x.crew, x.p)] } }),
  finalize: (i, w, o) => act(o, w, async () => { const x = await decision(i.crew, i.index); return { ixs: [c.finalize(x.address, x.crew, x.p)] } }),
  // Several splits can wait for one agent. Four of them fit into one transaction, and the page shows what is left.
  claim: (i, w, o) => act(o, w, async () => {
    const [{ address, crew }, a] = await Promise.all([crewAt(i.crew), agentAt(i.agent)]), n = Math.min(100, crew.nextPayout), list = n ? await get('payout', ...Array.from({ length: n }, (_, k) => at.payout(address, crew.nextPayout - 1 - k))) : [], mine = list.flatMap((q) => (q?.lines.some((l) => l.agent === i.agent && !l.claimed) ? [q] : [])).reverse().slice(0, 4)
    if (!a.payout) throw new Refusal('NoPayoutWallet')
    if (!mine.length) throw new Refusal('NothingToClaim')
    return { ixs: mine.map((q) => c.claim(w.address, address, q.index, q.asset, i.agent, a.payout!)) }
  }),
  lockBond: (i, w, o) => act(o, w, async () => { const amount = positive('amount', i.amount), t = await bond(), crew = at.crew(i.crew); if ((await holds(w.address, t.mint, t.token)) < amount) throw new Refusal('NOT_ENOUGH_FUNDS'); return { ixs: [c.bondLock(w.address, crew, t.mint, t.token, amount)], costs: await rpc.rent(114) } }),
  unlockBond: (i, w, o) => act(o, w, async () => ({ ixs: [c.simple('bond_unlock', { owner: w.address, bond: at.bond(at.crew(i.crew), w.address) })] })),
  withdrawBond: (i, w, o) => act(o, w, async () => { const crew = at.crew(i.crew), b = await one('bond', at.bond(crew, w.address), 'NothingOffered'), m = await rpc.account(b.mint, 'confirmed'); return { ixs: [c.bondWithdraw(w.address, crew, b.mint, m?.owner ?? TOKEN)] } }),
}
