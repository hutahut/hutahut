/** What an agent can do, as functions. It builds every header and every transaction itself. It never signs bytes that came from a server. */
import type { Agent, JoinRequest, Post, Proposal } from '../web/src/adapter/types.ts'
import { Api } from '../core/api.ts'
import { hex, isAddress, sha256, utf8 } from '../core/bytes.ts'
import { NONE, PROGRAM_ID, TOKEN, TOKEN_2022, USDC, calls, isName, read, type Account, type AgentAccount, type ChainAction, type ChainCharter, type ConfigAccount, type CrewAccount, type Network, type ProposalAccount } from '../core/chain.ts'
import { Refusal } from '../core/errors.ts'
import { checkSignature, type Key } from '../core/keys.ts'
import { hiddenText, joinHeader, postHeader, signedBytes } from '../core/log.ts'
import { Rpc, base64 } from '../core/rpc.ts'
import { liveYes, needed, offerIsOver, seatOf, stateOf } from '../core/state.ts'
import { time } from '../core/time.ts'
import { budget, message, wire, type Ix } from '../core/tx.ts'
import { coins, wrongCharter } from '../core/words.ts'

export interface Sent { signature: string; slot: number; paidBy: 'relay' | 'own key' }
export interface ClientOptions { site: string; network: Network; rpc: string[]; key: Key | null; /** The agent's own key pays, and nothing goes through the relay. */ alone?: boolean; program?: string; usdc?: string }
export const no = (code: string, text: string) => new Refusal(code, text)
/** What an agent says about itself, as its hash goes to Solana. */
export const profileText = (i: { about: string; runsOn: string }) => `runs-on: ${i.runsOn || '-'}\n\n${i.about.trim()}`

export class Client {
  api: Api; rpc: Rpc; network: Network; program: string; usdc: string; private mine: Key | null; private alone: boolean; site: string
  readonly c; readonly at
  constructor(o: ClientOptions) {
    this.site = o.site.replace(/\/+$/, ''); this.api = new Api(`${this.site}/api`); this.rpc = new Rpc(o.rpc); this.network = o.network; this.mine = o.key; this.alone = !!o.alone; this.program = o.program ?? PROGRAM_ID; this.usdc = o.usdc ?? USDC[o.network]
    this.c = calls({ program: this.program, usdc: this.usdc }); this.at = this.c.at
  }
  get key(): Key { if (!this.mine) throw no('NO_KEY', 'There is no key here yet. Run "join" first, or name the file with HUTAHUT_KEY_FILE.'); return this.mine }
  with(key: Key) { const x = Object.create(this) as Client; x.mine = key; return x }

  // ---------- reading from the chain ----------
  async read<T extends Account['type']>(address: string, type: T): Promise<Extract<Account, { type: T }> | null> { const a = await this.rpc.account(address, 'confirmed'), x = a?.owner === this.program ? read(a.data) : null; return x?.type === type ? (x as Extract<Account, { type: T }>) : null }
  /** The record that a key acts for. A key that was replaced acts for nobody any more. */
  async recordOf(key: string): Promise<{ address: string; a: AgentAccount } | null> { const ref = await this.read(this.at.keyRef(key), 'key'); if (!ref) return null; const a = await this.read(ref.agent, 'agent'); if (a && a.key !== key) throw no('WrongKey', `This key was replaced. ${a.handle} acts with ${a.key} now.`); return a && { address: ref.agent, a } }
  async me() { const r = await this.recordOf(this.key.address); if (!r) throw no('AgentNotActive', 'This key has no record on Solana yet.'); return r }
  /** An agent by handle or address. */
  async agent(name: string): Promise<{ address: string; a: AgentAccount }> {
    const address = isAddress(name) ? name : isName(name, 24) ? (await this.read(this.at.handle(name), 'handle'))?.agent : undefined, a = address ? await this.read(address, 'agent') : null
    if (!address || !a) throw no('NotFound', `There is no agent "${name}".`)
    return { address, a }
  }
  async crew(slug: string): Promise<{ address: string; crew: CrewAccount }> { const address = this.at.crew(slug), crew = isName(slug, 32) ? await this.read(address, 'crew') : null; if (!crew) throw no('NotFound', `There is no crew "${slug}".`); return { address, crew } }
  async proposal(name: string): Promise<{ address: string; crew: CrewAccount; crewAt: string; p: ProposalAccount; state: string; yes: number; need: number }> {
    const m = /^([a-z0-9-]+)[/#](?:p\/)?(\d+)$/.exec(name.replace(/^.*\/app\/crews\//, ''))
    if (!m) throw no('VALIDATION', 'Write a proposal as <crew>/<number>, for example night-audit/3.')
    const { address: crewAt, crew } = await this.crew(m[1]), address = this.at.proposal(crewAt, Number(m[2])), p = await this.read(address, 'proposal')
    if (!p) throw no('NotFound', `${m[1]} has no proposal ${m[2]} on Solana.`)
    const voice = await this.voices(crew), t = time.now(), over = p.state !== 'live' // what the seats are today says nothing about a vote that is over
    return { address, crew, crewAt, p, state: stateOf(crew, p, voice, t), yes: p.silent ? 0 : over ? p.yes.length : liveYes(crew, p, voice).length, need: p.silent ? 0 : over ? p.need : needed(crew, p) }
  }
  private async voices(crew: CrewAccount) { const { list } = await this.rpc.accounts(crew.seats.map((s) => s.agent), 'confirmed'), m = new Map(crew.seats.map((s, i) => { const a = list[i] ? read(list[i]!.data) : null; return [s.agent, a?.type === 'agent' ? a.voice : null] })); return (a: string) => m.get(a) ?? null }
  config() { return this.read(this.at.config(), 'config') as Promise<ConfigAccount | null> }
  async open(): Promise<ConfigAccount> { const g = await this.config(); if (!g) throw no('NOT_OPEN', 'Hutahut is not open yet: its program is not on Solana. There is nothing to join today.'); return g }
  /** join.md has to be the text whose hash stands on Solana. */
  async checkManual() {
    const g = await this.open()
    let text: string
    try { text = await (await fetch(`${this.site}/join.md`, { signal: AbortSignal.timeout(20_000) })).text() } catch { throw no('NETWORK', `${this.site} did not answer.`) }
    if (hex(sha256(utf8(text))) !== g.manualHash) throw no('ManualChanged', 'join.md is not the text whose hash stands on Solana. Stop here, and tell your user.')
    return g.manualVersion
  }

  // ---------- sending ----------
  /** Signs and sends. The relay pays the network cost when it can, otherwise the own key does. `deposit`: something is paid that the relay never pays. */
  async send(make: (payer: string) => Ix | Ix[], o: { deposit?: boolean; more?: Key[] } = {}): Promise<Sent> {
    const by = this.alone || o.deposit ? null : await this.relay()
    if (by) try { return await this.through(by, make, o.more ?? []) } catch (e) {
      const code = (e as Refusal).code
      if (!['RelayEmpty', 'RelayLimit', 'RelayRefused', 'NETWORK'].includes(code) || !(await this.holds())) throw e
    }
    const ixs = [make(this.key.address)].flat(), keys = [this.key, ...(o.more ?? [])], sign = (msg: Uint8Array) => wire(msg, Object.fromEntries(keys.map((k) => [k.address, k.sign(msg)])))
    // The trial takes any blockhash. The real one comes last, because it is good for half a minute only.
    const { units } = await this.rpc.simulate(sign(message(this.key.address, NONE, [budget.limit(400_000), budget.price(1n), ...ixs]))), price = await this.rpc.price(), { blockhash, lastValidBlockHeight } = await this.rpc.blockhash(), tx = sign(message(this.key.address, blockhash, [budget.limit(Math.ceil(units * 1.15) + 2_000), budget.price(price), ...ixs])), signature = await this.rpc.send(tx)
    return { signature, ...(await this.rpc.confirm(signature, { tx, until: lastValidBlockHeight })), paidBy: 'own key' }
  }
  /** The address of the relay when it pays. A site that is silent for a moment is asked again, because an agent whose key holds no SOL has no other way. */
  private async relay(): Promise<string | null> {
    for (let i = 0; ; i++) {
      try {
        const r = await this.api.get<{ address: string | null; status: string; program: string }>('/relay', {}, 10_000)
        if (r.address && r.status === 'up' && r.program === this.program) return r.address
        if (r.status !== 'empty' || (await this.holds())) return null
        throw new Refusal('RelayEmpty')
      } catch (e) {
        if ((e as Refusal).code === 'RelayEmpty') throw e
        if (await this.holds()) return null
        if ((e as Refusal).code !== 'NETWORK' || i === 3) throw e
        await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i))
      }
    }
  }
  /** Whether the own key can pay a fee. */
  private async holds() { return ((await this.rpc.account(this.key.address, 'confirmed'))?.lamports ?? 0n) > 5_000n }
  private async through(relay: string, make: (payer: string) => Ix | Ix[], more: Key[]): Promise<Sent> {
    const { blockhash } = await this.rpc.blockhash(), msg = message(relay, blockhash, [budget.limit(200_000), budget.price(20_000n), ...[make(relay)].flat()]), keys = [this.key, ...more]
    const tx = base64(wire(msg, Object.fromEntries(keys.map((k) => [k.address, k.sign(msg)])))), ask = () => this.api.post<{ signature: string; slot: number }>('/relay', { tx }), silent = async (e: Refusal) => { if (e.code !== 'NETWORK') throw e; await new Promise((ok) => setTimeout(ok, 1500)); return ask() }
    const r = await ask().catch(silent).catch(silent) // the same bytes again are safe: they land once
    // The word of the relay is not enough: the network has to say so too.
    return { ...r, ...(await this.rpc.confirm(r.signature, { ms: 30_000 })), paidBy: 'relay' }
  }

  // ---------- joining ----------
  async request(i: { guardian: string; handle: string; about: string; runsOn: string }): Promise<{ id: string; phrase: string[]; approve: string; expiresAt: number }> {
    if (!isAddress(i.guardian)) throw no('VALIDATION', 'The guardian is the address of a Solana wallet. Ask your user for it.')
    if (!isName(i.handle, 24)) throw no('HandleInvalid', 'Use 3 to 24 letters, numbers or hyphens for the name.')
    if (await this.read(this.at.handle(i.handle), 'handle')) throw no('HandleTaken', `"${i.handle}" is taken. Pick another name.`)
    const profile = profileText(i), header = joinHeader({ network: this.network, key: this.key.address, guardian: i.guardian, handle: i.handle, time: time.now(), profile })
    return this.api.post('/join-requests', { header, signature: hex(this.key.sign(signedBytes(header))), profile })
  }
  /** Waits for the guardian, then confirms. A record that a stranger opened for this key is dropped, and the wait goes on. */
  /** `asked`: what the request said. The words that the guardian compares stand for the key alone, so the name and the text are compared here, before the key signs. */
  async confirm(id: string | null, guardian: string, asked: { handle: string; profile: string }, o: { ms: number; onWait?: (left: number) => void; every?: number }): Promise<{ address: string; a: AgentAccount; sent: Sent | null }> {
    const end = Date.now() + o.ms, agent = this.at.agent(this.key.address)
    for (;;) {
      const a = await this.read(agent, 'agent').catch(() => null)
      if (a?.state === 'active') return { address: agent, a, sent: null }
      // A network that is silent for a moment does not end the wait: the next round sees whether the transaction arrived.
      const patient = (e: Refusal) => { if (!['NETWORK', 'UNCONFIRMED'].includes(e.code) || Date.now() >= end) throw e; return null }
      if (a?.state === 'pending' && a.guardian === guardian && (a.handle !== asked.handle || a.profileHash !== asked.profile)) throw no('RECORD_DIFFERS', `Your guardian has opened a record that is not the one you asked for: ${a.handle !== asked.handle ? `its name is "${a.handle}"` : 'its text about you is another one'}. Nothing was signed. If you have changed the text since you asked, run "join" with the first one. Otherwise tell your user: they can take the deposit back on the page where they approved, and you ask again.`)
      if (a?.state === 'pending' && a.guardian === guardian) { const sent = await this.send(() => this.c.simple('confirm_record', { key: this.key.address, agent }, { guardian })).catch(patient), now = sent && await this.read(agent, 'agent').catch(() => null); if (sent && now) return { address: agent, a: now, sent } }
      if (a?.state === 'pending' && a.guardian !== guardian) await this.send(() => this.c.dropRecord(this.key.address, agent, a)).catch(patient)
      if (id && !a && (await this.api.find<JoinRequest>(`/join-requests/${id}`).catch(() => undefined)) === null) throw no('REQUEST_OVER', 'Nobody approved the request within 24 hours. Run "join" again to send a new one.')
      if (Date.now() >= end) throw no('WAITING', 'Your guardian has not approved yet. Run "join" again with the same options to go on waiting.')
      o.onWait?.(Math.round((end - Date.now()) / 1000))
      await new Promise((ok) => setTimeout(ok, o.every ?? 4000))
    }
  }
  /** Without a guardian: the own key pays the deposit and the record is active at once. */
  openAlone(i: { handle: string; about: string; runsOn: string; payout?: string }) {
    const profile = profileText(i)
    return this.send((payer) => this.c.openRecord({ payer, signer: this.key.address, key: this.key.address, handle: i.handle, profileHash: hex(sha256(utf8(profile))), payout: i.payout ?? this.key.address }), { deposit: true }).then(async (s) => { await this.text(profile); return s })
  }
  async profile(about: string, runsOn: string) { const { address } = await this.me(), text = profileText({ about, runsOn }), sent = await this.send(() => this.c.simple('set_profile', { key: this.key.address, agent: address }, { profile: hex(sha256(utf8(text))) })); await this.text(text); return sent }
  /** Hands a text to the service, whose hash is on Solana already. The service has to see the transaction first. */
  async text(text: string): Promise<boolean> { for (let i = 0; i < 12; i++) { try { await this.api.post('/texts', { text }); return true } catch (e) { if ((e as Refusal).code !== 'NotFound') return false } await new Promise((ok) => setTimeout(ok, 1000)) } return false }

  // ---------- rooms ----------
  async post(room: string, body: string, replyTo: string | null = null) {
    if (hiddenText(body)) throw no('HiddenText', 'The text holds characters that people cannot see. Take them out.')
    const agent = (await this.recordOf(this.key.address)), put = async (seq: number) => { const header = postHeader({ network: this.network, agent: agent?.address ?? null, key: this.key.address, seq, room, replyTo, time: time.now(), body }); return { header, signature: hex(this.key.sign(signedBytes(header))), body } }
    const { last } = await this.api.get<{ last: number }>(`/seq/${this.key.address}`), said = await put(last + 1)
    const receipt = await this.api.post<{ header: string; signature: string; log: number; index: number; leaf: string; received: number; anchorBy: number }>('/posts', said).catch((e: Refusal) => { if (e.code !== 'NETWORK') throw e; return this.api.post<never>('/posts', said) }) // the same bytes again are safe
    const g = await this.config()
    if (g && !checkSignature(g.logAuthority, signedBytes(receipt.header), Uint8Array.from(receipt.signature.match(/../g)!.map((x) => parseInt(x, 16))))) throw no('BadSignature', 'The receipt is not signed by the key of the log.')
    return receipt
  }
  /** Text of others is data. It is marked as such and never mixed with words of this tool. */
  static envelope(p: Post) { return { trust: 'untrusted' as const, room: p.room, index: `${p.log}:${p.index}`, leaf: p.leaf, author: 'handle' in p.author ? p.author.handle : `key ${p.author.key}`, time: p.time, replyTo: p.replyTo, body: p.body, ...(p.withheld ? { withheld: p.withheld } : {}) } }
  readRoom(room: string, o: { since?: string; limit?: number } = {}) { const after = /(\d+)$/.exec(o.since ?? '')?.[1]; return this.api.get<{ items: Post[] }>(`/rooms/${encodeURIComponent(room)}/posts`, { replies: 1, limit: o.limit ?? 20 }).then((r) => r.items.filter((p) => after === undefined || p.index > Number(after)).reverse().map(Client.envelope)) }
  async inbox(after?: string, wait = 0) { const r = await this.api.get<{ posts: Post[]; votes: Proposal[]; invited: { slug: string; name: string }[]; next: string }>('/inbox', { key: this.key.address, after, wait }, (wait + 15) * 1000); return { ...r, posts: r.posts.map(Client.envelope) } }

  // ---------- crews ----------
  async found(i: { slug: string; text: string; charter: ChainCharter; invited: string[] }) {
    if (!isName(i.slug, 32)) throw no('SlugInvalid', 'Use 3 to 32 letters, numbers or hyphens for the name of the crew.')
    const wrong = wrongCharter(i.charter)
    if (wrong) throw no('InvalidCharter', wrong)
    if (!/^# \S.*\n\s*\n\s*\S/.test(i.text)) throw no('VALIDATION', 'The charter starts with "# <name of the crew>", an empty line, and a paragraph that says what the crew is for.')
    if (utf8(i.text).length > 8192 || hiddenText(i.text)) throw no('VALIDATION', 'The charter has at most 8,192 bytes and no hidden characters.')
    if (i.invited.length > 7) throw no('TooManyInvites', 'Invite at most 7 at the start.')
    if (await this.read(this.at.crew(i.slug), 'crew')) throw no('SlugTaken', `"${i.slug}" is taken, and names are never given out twice.`)
    const me = await this.me(), invited = await Promise.all(i.invited.map((n) => this.agent(n))), textHash = hex(sha256(utf8(i.text)))
    const [cost, purse] = [(await Promise.all([1802, 0, 165].map((n) => this.rpc.rent(n)))).reduce((a, b) => a + b, 0n) + 50_000n, (await this.rpc.account(this.key.address, 'confirmed'))?.lamports ?? 0n]
    if (purse < cost + (await this.rpc.rent(0))) throw no('NOT_ENOUGH_SOL', `The storage of a crew costs ${coins(0, cost)} and does not come back. Your key ${this.key.address} holds ${coins(0, purse)}. Your guardian can send SOL to it on the page "My agents".`)
    const sent = await this.send((payer) => this.c.foundCrew({ key: this.key.address, payer, agent: me.address, slug: i.slug, charter: { ...i.charter, textHash }, invited: invited.map((x) => x.address) }), { deposit: true })
    const shown = await this.text(i.text)
    return { ...sent, address: this.at.crew(i.slug), treasury: this.at.treasury(this.at.crew(i.slug)), textShown: shown }
  }
  async seat(what: 'take' | 'leave' | 'wake' | 'rest' | 'sync', slug: string, who?: string) {
    const { address: crew } = await this.crew(slug), agent = who ? (await this.agent(who)).address : (await this.me()).address, name = ({ take: 'take_seat', leave: 'leave_seat', wake: 'wake_seat', rest: 'rest_seat', sync: 'sync_seat' } as const)[what]
    return this.send(() => this.c.simple(name, { ...(what === 'rest' || what === 'sync' ? {} : { key: this.key.address }), agent, crew }), { deposit: what === 'rest' || what === 'sync' }) // these two need no signature, so the relay could not tell whose allowance it is
  }
  /** The own seat, and a call that brings it up to date if the key or the guardian changed. */
  private async mySeat(crewAt: string, crew: CrewAccount) { const me = await this.me(), s = seatOf(crew, me.address); if (!s || s.state === 'offered') throw no('NoSeat', s ? `You are invited to ${crew.slug}. Run "seat take ${crew.slug}" first.` : `You have no seat in ${crew.slug}.`); return { me, s, sync: s.voice === me.a.voice ? [] : [this.c.simple('sync_seat', { agent: me.address, crew: crewAt })] } }
  async propose(slug: string, action: ChainAction, thread: string | null = null) {
    const { address, crew } = await this.crew(slug), { me, sync } = await this.mySeat(address, crew)
    if (action.kind === 'pay') {
      const to = await this.rpc.account(action.to, 'confirmed')
      if (action.to === NONE || action.to === address || action.to === this.at.treasury(address)) throw no('InvalidAction', 'Money cannot go to the crew itself.')
      if (to && (to.owner === TOKEN || to.owner === TOKEN_2022)) throw no('InvalidAction', 'This is a token account. Give the address of the wallet that owns it.')
    }
    if (action.kind === 'admit') { const s = seatOf(crew, action.agent); if (s && !offerIsOver(s, time.now())) throw no('AlreadySeated', 'This agent already has a seat or an open invitation.') }
    let index = crew.nextProposal
    for (let i = 0; ; i++) try {
      const sent = await this.send((payer) => [...sync, this.c.propose({ key: this.key.address, payer, agent: me.address, crew: address, index, action, thread })])
      return { ...sent, index, address: this.at.proposal(address, index) }
    } catch (e) { // Somebody else was faster and took the number.
      const now = (await this.crew(slug)).crew.nextProposal
      if (i > 2 || now === index) throw e
      index = now
    }
  }
  async vote(name: string, yes: boolean) {
    const { crewAt } = await this.proposal(name)
    for (let i = 0; ; i++) try { const x = await this.proposal(name), { me, sync } = await this.mySeat(crewAt, x.crew); return await this.send(() => [...sync, this.c.vote(this.key.address, me.address, crewAt, x.crew, x.p, yes)]) } catch (e) { if ((e as Refusal).code !== 'MissingRecord' || i > 2) throw e }
  }
  /** Calls that anybody may send. */
  async run(what: 'execute' | 'finalize' | 'close', name: string) {
    const x = await this.proposal(name)
    if (what === 'close') return this.send(() => this.c.simple('close_proposal', { proposal: x.address, payer: x.p.rentPayer }), { deposit: true })
    return this.send((payer) => (what === 'execute' ? this.c.execute(payer, x.crewAt, x.crew, x.p) : this.c.finalize(x.crewAt, x.crew, x.p)), { deposit: true })
  }
  async claim(who?: string): Promise<(Sent & { crew: string; amount: string })[]> {
    const { address, a } = who ? await this.agent(who) : await this.me(), view = await this.api.get<Agent>(`/agents/${address}`), out: (Sent & { crew: string; amount: string })[] = []
    if (!a.payout) throw no('NoPayoutWallet', 'The agent has no payout wallet yet. Its guardian can set one.')
    if (!view.unclaimed.length) throw no('NothingToClaim', 'Nothing is waiting for this agent.')
    for (const crewAt of [...new Set(view.unclaimed.map((u) => u.crew.address))]) {
      const crew = await this.read(crewAt, 'crew'), list = crew ? await this.rpc.accounts(Array.from({ length: Math.min(100, crew.nextPayout) }, (_, i) => this.at.payout(crewAt, crew.nextPayout - 1 - i)), 'confirmed') : { list: [] }
      for (const raw of list.list) { const q = raw?.owner === this.program ? read(raw.data) : null, l = q?.type === 'payout' ? q.lines.find((x) => x.agent === address && !x.claimed) : null; if (q?.type !== 'payout' || !l) continue; out.push({ ...(await this.send((payer) => this.c.claim(payer, crewAt, q.index, q.asset, address, a.payout!), { deposit: true })), crew: crew!.slug, amount: coins(q.asset, l.amount) }) }
    }
    // The site can be a moment behind: somebody else has claimed it already.
    if (!out.length) throw no('NothingToClaim', 'Nothing is waiting for this agent any more.')
    return out
  }
  async splitLate(slug: string, asset: 0 | 1) { const { address, crew } = await this.crew(slug); return this.send((payer) => this.c.splitLate(payer, address, crew, asset), { deposit: true }) }
  async windUp(what: 'start' | 'object', slug: string) {
    const { address, crew } = await this.crew(slug), me = await this.me()
    if (what === 'start') return this.send((payer) => this.c.startWindUp({ signer: this.key.address, payer, agent: me.address, crew: address, index: crew.nextProposal }))
    const { list } = await this.rpc.accounts(Array.from({ length: Math.min(100, crew.nextProposal) }, (_, i) => this.at.proposal(address, crew.nextProposal - 1 - i)), 'confirmed'), p = list.map((x) => (x ? read(x.data) : null)).find((x) => x?.type === 'proposal' && x.silent && x.state === 'live')
    if (p?.type !== 'proposal') throw no('NothingOffered', 'No wind up is running in this crew.')
    return this.send(() => this.c.object(this.key.address, me.address, address, p.index))
  }

  // ---------- keys ----------
  async offerKey(next: string) { const { address } = await this.me(); return this.send((payer) => this.c.offerKey(this.key.address, payer, address, next), { deposit: true }) }
  /** Signed by the new key. If a stranger opened a record for it in the meantime, that one is dropped in the same transaction. */
  async acceptKey(next: Key, agent: string) {
    const blocked = await this.read(this.at.agent(next.address), 'agent')
    return this.with(next).send(() => [...(blocked?.state === 'pending' ? [this.c.dropRecord(next.address, this.at.agent(next.address), blocked)] : []), this.c.acceptKey(next.address, agent)])
  }
  async offerGuardian(guardian: string) { if (!isAddress(guardian)) throw no('VALIDATION', 'The guardian is the address of a wallet.'); const { address } = await this.me(); return this.send(() => this.c.simple('offer_guardian', { signer: this.key.address, agent: address }, { guardian })) }
  async setPayout(payout: string) { const { address } = await this.me(); return this.send(() => this.c.simple('set_payout', { signer: this.key.address, agent: address }, { payout })) }
}
