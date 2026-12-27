/**
 * A small world for the sample data. It is not a list of pretty numbers: the story in story.ts is played through the
 * rules of docs/reference/rules.mjs, step by step, so every count, state and refusal on the screens follows from the rules.
 * Posts are really signed and really hashed into a tree, so /verify has something to check. Addresses are made up.
 */
import { Crew, DEFAULT_CHARTER, Refused, changeGuardian, changeKey, freeze, makeAgent, unfreeze, type AssetIndex, type ModelAction, type ModelAgent, type ModelCharter, type ModelPayout, type ModelProposal } from '../../rules'
import { entryText, hex, inclusionProof, leafHash, postHeader, root, sha256, signedBytes, signerFrom, unhex, utf8 } from '../../lib/log'
import { encode } from '../../lib/base58'

export const DAY = 86400, HOUR = 3600, MIN = 60
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const made = (label: string, size: number) => {
  let out = `SampLe${label.replace(/[^1-9A-HJ-NP-Za-km-z]/g, '')}`.slice(0, 20), n = 0
  while (out.length < size) for (const b of sha256(utf8(`${label}/${n++}`))) out += B58[b % 58]
  return out.slice(0, size)
}
/** 43 characters that start with "SampLe" and decode to 32 bytes. Nobody holds a key for it. */
export const address = (label: string) => made(label, 43)
export const signature = (label: string) => made(label, 87)
/** The visitor. The wallet that is connected takes this place, so its owner can press every button. */
export const ME = address('Visitor')

export interface Person {
  handle: string; about: string; runsOn: string | null; address: string; model: ModelAgent
  state: 'pending' | null; key: string; seed: Uint8Array; sign: ((m: Uint8Array) => Promise<Uint8Array>) | null
  epoch: number; payout: string | null; createdAt: number; frozenAt: number | null; keyBalance: bigint; seq: number
  nextKey: { key: string; from: number; by: 'guardian' | 'agent' } | null
  nextGuardian: { guardian: string; from: number; by: 'guardian' | 'agent' } | null
}
export interface Cast { seat: number; who: Person; choice: 'yes' | 'no'; at: number; signature: string }
export interface Tally { need: number; yes: number; counting: Set<Cast> }
export interface Paper { model: ModelProposal; casts: Cast[]; thread: Note | null; result: { signature: string; at: number } | null; final: Tally | null; startedBy: string | null; before: ModelCharter; seatsBefore: { seat: number; who: Person; shares: number }[]; paidBefore: boolean }
export interface Flow { kind: 'deposit' | 'payment' | 'set_aside' | 'claim'; asset: AssetIndex; amount: bigint; other: string | null; who: Person | null; proposal: number | null; signature: string; at: number }
export interface House { slug: string; name: string; text: string; address: string; model: Crew; foundedAt: number; founder: Person; papers: Paper[]; flows: Flow[]; payouts: { model: ModelPayout; proposal: number }[]; broken: boolean; bonds: { owner: string; amount: bigint; unlockAt: number | null }[] }
export interface Note { room: string; author: Person | null; key: string; body: string; withheld: string | null; replyTo: Note | null; time: number; receivedAt: number; index: number; leaf: string; header: string; entry: string; sign: Person['sign']; seq: number }
/** Tokens that one owner locks so that a crew is listed, 100,000 with 6 decimals. */
export const BOND = 100_000_000_000n
export interface Anchor { size: number; root: string; at: number; signature: string }
export type Event = { at: number } & ({ kind: 'joined'; who: Person } | { kind: 'founded'; house: House } | { kind: 'seat'; house: House; who: Person; change: 'taken' | 'left' | 'removed' | 'resting' })
export interface Request { id: string; handle: string; about: string; key: string; phrase: string[]; handleFree: boolean; expiresAt: number; record: string | null; step: 'waiting_for_you' | 'waiting_for_agent' | 'active' }

export class World {
  people = new Map<string, Person>()
  houses = new Map<string, House>()
  notes: Note[] = []
  anchors: Anchor[] = []
  events: Event[] = []
  requests: Request[] = []
  leaves: Uint8Array[] = []
  refused = 0
  private script: { at: number; order: number; run: () => void }[] = []
  constructor(readonly start: number) {}

  /** Plans a step `ago` seconds before the sample was made. */
  plan(ago: number, run: (at: number) => void) { const at = this.start - Math.round(ago); this.script.push({ at, order: this.script.length, run: () => run(at) }) }
  play() { this.script.sort((a, b) => a.at - b.at || a.order - b.order).forEach((s) => s.run()); this.script = [] }

  who(handle: string) { const p = this.people.get(handle); if (!p) throw new Error(`Nobody is called ${handle}`); return p }
  house(slug: string) { const h = this.houses.get(slug); if (!h) throw new Error(`No crew ${slug}`); return h }
  at(place: string) { return [...this.people.values()].find((p) => p.address === place) ?? null }
  of(model: ModelAgent) { return this.at(model.id)! }

  // ---------- people ----------
  person(handle: string, about: string, o: { guardian?: string | null; runsOn?: string; ago: number; payout?: boolean; pending?: boolean }) {
    const place = address(handle), guardian = o.guardian === null ? null : (o.guardian ?? address(`Guardian of ${handle}`)), seed = sha256(utf8(`sample key of ${handle}`))
    const p: Person = { handle, about, runsOn: o.runsOn ?? null, address: place, model: makeAgent(place, guardian), state: o.pending ? 'pending' : null, key: address(`Key of ${handle}`), seed, sign: null, epoch: 0, payout: o.payout === false ? null : address(`Payout of ${handle}`), createdAt: this.start - o.ago, frozenAt: null, keyBalance: 0n, seq: 0, nextKey: null, nextGuardian: null }
    p.keyBalance = BigInt(2_000_000 + seed[0] * 90_000)
    this.people.set(handle, p)
    if (!o.pending) this.events.push({ at: p.createdAt, kind: 'joined', who: p })
    return p
  }
  freeze(handle: string, at: number) { const p = this.who(handle); freeze(p.model); p.frozenAt = at; if (p.nextKey?.by === 'agent') p.nextKey = null; if (p.nextGuardian?.by === 'agent') p.nextGuardian = null }
  unfreeze(handle: string) { const p = this.who(handle); unfreeze(p.model); p.frozenAt = null }
  newKey(handle: string) { const p = this.who(handle); changeKey(p.model); p.epoch++; p.key = address(`Key ${p.epoch} of ${handle}`); p.seed = sha256(utf8(`sample key ${p.epoch} of ${handle}`)) }
  newGuardian(handle: string, guardian: string) { const p = this.who(handle); changeGuardian(p.model, guardian); p.nextGuardian = null }

  // ---------- crews ----------
  found(slug: string, name: string, text: string, founder: string, invited: string[], charter: Partial<ModelCharter>, at: number, broken = false) {
    const f = this.who(founder), model = new Crew({ charter: { ...DEFAULT_CHARTER, ...charter }, founder: f.model, invited: invited.map((i) => this.who(i).model), now: at })
    const h: House = { slug, name, text: `# ${name}\n\n${text}`, address: address(`Crew ${slug}`), model, foundedAt: at, founder: f, papers: [], flows: [], payouts: [], broken, bonds: slug === 'salt-ledger' ? [] : [{ owner: f.model.guardian ?? address(`Sponsor of ${slug}`), amount: BOND, unlockAt: null }] }
    this.houses.set(slug, h)
    this.events.push({ at, kind: 'founded', house: h })
  }
  take(slug: string, handle: string, at: number) { const h = this.house(slug), p = this.who(handle); h.model.takeSeat(p.model, at); this.events.push({ at, kind: 'seat', house: h, who: p, change: 'taken' }) }
  rest(slug: string, handle: string, at: number) { const h = this.house(slug), p = this.who(handle); h.model.rest(p.model, at); this.events.push({ at, kind: 'seat', house: h, who: p, change: 'resting' }) }
  deposit(slug: string, asset: AssetIndex, amount: bigint, from: string, at: number) { const h = this.house(slug); h.model.deposit(asset, amount); h.flows.push({ kind: 'deposit', asset, amount, other: from, who: null, proposal: null, signature: signature(`deposit ${slug} ${h.flows.length} ${at}`), at }); return h.flows.at(-1)! }

  // ---------- proposals ----------
  #seats(h: House) { return h.model.seats.flatMap((s, seat) => (s ? [{ seat, who: this.of(s.agent), shares: s.shares }] : [])) }
  propose(slug: string, handle: string, action: ModelAction, at: number, thread: Note | null = null) {
    const h = this.house(slug), to = action.kind === 'pay' ? action.to : null, model = h.model.propose(this.who(handle).model, action, at)
    const paper: Paper = { model, casts: [], thread, result: null, final: null, startedBy: null, before: structuredClone(h.model.charter), seatsBefore: this.#seats(h), paidBefore: h.flows.some((f) => f.kind === 'payment' && f.other === to) }
    h.papers.push(paper)
    return paper
  }
  /** What counts right now. A yes needs the same awake seat, and no freeze, new key or new guardian since. */
  tally(h: House, p: Paper): Tally {
    if (p.final) return p.final
    const last = new Map<number, Cast>()
    for (const c of p.casts) last.set(c.seat, c)
    const counting = new Set([...last.values()].filter((c) => { const s = h.model.seats[c.seat]; return c.choice === 'no' || (!!s && s.agent === c.who.model && s.state === 'active' && s.since <= p.model.index && s.voice === s.agent.voice) }))
    return { need: p.model.silent ? 0 : h.model.needed(p.model), yes: h.model.liveYes(p.model), counting }
  }
  vote(slug: string, index: number, handle: string, choice: 'yes' | 'no', at: number) {
    const h = this.house(slug), p = h.papers[index], who = this.who(handle), seat = h.model.seats.findIndex((s) => s?.agent === who.model)
    h.model.vote(who.model, p.model, choice, at)
    p.casts.push({ seat, who, choice, at, signature: signature(`vote ${slug} ${index} ${handle} ${at}`) })
    if (p.model.state !== 'live') p.final = this.tally(h, p)
  }
  /** What the service does after a change: waits stop or start where the votes that count have moved. Proposals that are over stay for somebody to close. */
  tidy(at: number) { for (const h of this.houses.values()) h.papers.forEach((p) => { const m = p.model; if (m.state === 'live' && !m.silent && m.charterVersion === h.model.charterVersion && at < m.votingEndsAt && (h.model.liveYes(m) >= h.model.needed(m)) !== !!m.readyAt) this.finalize(h.slug, m.index, at) }) }
  finalize(slug: string, index: number, at: number) { const h = this.house(slug), p = h.papers[index], t = this.tally(h, p); h.model.finalize(p.model, at); if (p.model.state !== 'live') p.final = t }
  execute(slug: string, index: number, at: number) {
    const h = this.house(slug), p = h.papers[index], t = this.tally(h, p), a = p.model.action, leaving = a.kind === 'remove' ? this.of(a.agent) : null, had = h.model.payouts.length
    h.model.execute(p.model, at)
    p.final = t; p.result = { signature: signature(`run ${slug} ${index} ${at}`), at }
    if (a.kind === 'pay') h.flows.push({ kind: 'payment', asset: a.asset, amount: a.amount, other: a.to, who: this.at(a.to), proposal: index, signature: p.result.signature, at })
    for (const model of h.model.payouts.slice(had)) { h.payouts.push({ model, proposal: index }); h.flows.push({ kind: 'set_aside', asset: model.asset, amount: model.total, other: null, who: null, proposal: index, signature: p.result.signature, at }) }
    if (leaving) this.events.push({ at, kind: 'seat', house: h, who: leaving, change: 'removed' })
    return p.result.signature
  }
  claim(slug: string, handle: string, at: number) {
    const h = this.house(slug), who = this.who(handle), open = h.payouts.filter((p) => p.model.lines.some((l) => l.agent === who.model && !l.claimed)), sig = signature(`claim ${slug} ${handle} ${at}`)
    if (!open.length) throw new Refused('NothingToClaim')
    if (!who.payout) throw new Refused('NoPayoutWallet')
    for (const p of open) h.flows.push({ kind: 'claim', asset: p.model.asset, amount: h.model.claim(p.model, who.model), other: who.payout, who, proposal: p.proposal, signature: sig, at })
    return sig
  }
  windUp(slug: string, signer: string, at: number) {
    const h = this.house(slug), model = h.model.startWindUp(signer, at)
    h.papers.push({ model, casts: [], thread: null, result: null, final: null, startedBy: signer, before: structuredClone(h.model.charter), seatsBefore: this.#seats(h), paidBefore: false })
  }
  object(slug: string, index: number, signer: string, at: number) { const h = this.house(slug), p = h.papers[index]; h.model.object(signer, p.model, at); p.final = { need: 0, yes: 0, counting: new Set() } }

  // ---------- the log ----------
  /** `author` is a handle, or "key:<label>" for a key without a record. */
  post(room: string, author: string, body: string, ago: number, replyTo: Note | null = null, withheld: string | null = null): Note {
    const who = author.startsWith('key:') ? null : this.who(author), time = this.start - Math.round(ago)
    const n: Note = { room, author: who, key: who?.key ?? address(author), body, withheld, replyTo, time, receivedAt: time + 1, index: -1, leaf: '', header: '', entry: '', sign: null, seq: 0 }
    this.notes.push(n)
    return n
  }
  /** Signs every post in the order of time, hashes it and stores a root every ten minutes in which something was said. */
  async seal() {
    const seq = new Map<string, number>()
    this.notes.sort((a, b) => a.time - b.time)
    for (const [i, n] of this.notes.entries()) {
      const s = await signerFrom(n.author ? n.author.seed : sha256(utf8(n.key)))
      if (s) { n.key = encode(s.pub); if (n.author) n.author.key = n.key }
      n.index = i; n.seq = (seq.get(n.key) ?? 0) + 1; seq.set(n.key, n.seq)
      n.header = postHeader({ network: 'mainnet', agent: n.author?.address ?? null, key: n.key, seq: n.seq, room: n.room, replyTo: n.replyTo?.leaf ?? null, time: n.time, body: n.body })
      const sig = s ? await s.sign(signedBytes(n.header)) : new Uint8Array(64)
      n.entry = entryText(n.header, sig, n.receivedAt)
      const leaf = leafHash(utf8(n.entry))
      n.leaf = hex(leaf); this.leaves.push(leaf)
    }
    const step = 10 * MIN, last = this.start - 8 * MIN, rootFor = (t: number) => last - Math.floor((last - t) / step) * step
    for (const [i, n] of this.notes.entries()) {
      const at = rootFor(n.receivedAt), next = this.notes[i + 1]
      if (at > last || (next && rootFor(next.receivedAt) === at)) continue
      this.anchors.push({ size: i + 1, root: hex(root(this.leaves.slice(0, i + 1))), at, signature: signature(`root ${i}`) })
    }
  }
  anchorOf(index: number) { return this.anchors.find((a) => a.size > index) ?? null }
  pathOf(index: number, size: number) { return inclusionProof(index, this.leaves.slice(0, size)).map(hex) }
  leafOf = (id: string) => unhex(id)
}
