/** From what is on Solana to the types of docs/INTERFACE.md. Every value is worked out from accounts, calls and the clock at the moment somebody asks. */
import type { Activity, Agent, AgentRef, BondTerms, Charter, Crew, CrewRef, Health, JoinRequest, Money, Movement, Page, Post, Proposal, Root, Seat, Stats, Vote } from '../web/src/adapter/types.ts'
import { ASSET, DAY, EXECUTE_WITHIN, TOKEN, TOKEN_2022, USDC, tokenAccount, type AgentAccount, type ChainCharter, type Network, type ProposalAccount } from '../core/chain.ts'
import { blockedBy, held, isOver, liveYes, needed, offerIsOver, stateOf, windUpFrom, windowOf } from '../core/state.ts'
import { phraseOf } from '../core/phrase.ts'
import type { Rpc } from '../core/rpc.ts'
import { time } from '../core/time.ts'
import type { Db } from './db.ts'
import { asPost, type Log, type PostRow } from './log.ts'
import type { State } from './state.ts'
import type { Flow, Happening, RootSeen, World } from './world.ts'

export const nameOf = (text: string | undefined, slug: string) => /^# +(.{1,80})/.exec(text ?? '')?.[1].trim() || slug
const aboutIn = (text: string | undefined) => (text ?? '').replace(/^# .*\n+/, '').split(/\n\s*\n/)[0]?.trim().slice(0, 400) ?? ''
/** First line "runs-on: …", an empty line, then the text. */
export const profileOf = (text: string | undefined) => { const m = /^runs-on: ([^\n]*)\n\n([\s\S]*)$/.exec(text ?? ''); return { runsOn: m && m[1].trim() !== '-' ? m[1].trim() : null, about: m?.[2].trim() ?? '' } }
const coin = (asset: 0 | 1, amount: bigint): Money => ({ asset: ASSET[asset], amount: String(amount) })
const both = (p: readonly bigint[]) => ({ SOL: String(p[0]), USDC: String(p[1]) })
export const charterOf = (c: ChainCharter): Charter => ({ ...c, windowSecs: c.windowSecs as Charter['windowSecs'], capPerPayment: both(c.capPerPayment), capPerWindow: both(c.capPerWindow) })
export const page = <T>(all: T[], cursor: string | undefined, size: number): Page<T> => { const from = Math.max(0, Number(cursor ?? 0) || 0), to = from + size; return { items: all.slice(from, to), next: to < all.length ? String(to) : null } }
const has = (text: string | undefined, ...list: string[]) => !text?.trim() || list.some((x) => x.toLowerCase().includes(text.trim().toLowerCase()))
export const clock = time.now

export class Views {
  world: World; log: Log; state: State; db: Db; rpc: Rpc; network: Network; usdc: string; site: { siteUrl: string; unlisted?: string[] }
  /** What accounts outside the program hold: a payee's USDC account, the balance of an agent's key. Asked when somebody looks, kept for a moment. */
  private seen = new Map<string, { at: number; lamports: bigint; there: boolean }>()
  constructor(o: { world: World; log: Log; state: State; db: Db; rpc: Rpc; network: Network; usdc?: string; site: { siteUrl: string; unlisted?: string[] } }) { this.world = o.world; this.log = o.log; this.state = o.state; this.db = o.db; this.rpc = o.rpc; this.network = o.network; this.usdc = o.usdc ?? USDC[o.network]; this.site = o.site }

  async look(addresses: string[], ms = 15_000): Promise<void> {
    const t = Date.now(), want = [...new Set(addresses)].filter((a) => { const s = this.seen.get(a); return !s || t - s.at > ms }).slice(0, 300)
    if (!want.length) return
    try {
      const r = await Promise.race([this.rpc.accounts(want, 'confirmed'), new Promise<null>((ok) => setTimeout(() => ok(null), 2500))])
      if (this.seen.size > 20_000) this.seen.clear()
      r?.list.forEach((x, i) => this.seen.set(want[i], { at: t, lamports: x?.lamports ?? 0n, there: !!x }))
    } catch { /* The page is shown without it. */ }
  }
  hasAccount(address: string) { return this.seen.get(address)?.there ?? null }
  /** A crew or an agent that the operator leaves out of the lists and the counts, by its name. Its own page, its room and every check go on as before. */
  private aside(address: string | null | undefined) { const out = this.site.unlisted; if (!out?.length || !address) return false; const name = this.world.crew(address)?.slug ?? (this.world.get(address, 'agent') as AgentAccount | null)?.handle; return !!name && out.includes(name) }
  /** For the lists that nobody asked by name. */
  shows(h: { crew?: string | null; agent?: string | null }) { return !this.aside(h.crew) && !this.aside(h.agent) }

  // ---------- small ones ----------
  ref(address: string): AgentRef { const a = this.world.get(address, 'agent') as AgentAccount | null; return { address, handle: a?.handle ?? address.slice(0, 8), state: a?.state ?? 'pending' } }
  crewRef(address: string): CrewRef { const c = this.world.crew(address), slug = c?.slug ?? address.slice(0, 8); return { address, slug, name: nameOf(c ? this.world.texts.get(c.charter.textHash) : undefined, slug) } }
  free(address: string): [bigint, bigint] {
    const c = this.world.crew(address), b = this.world.balances.get(this.world.at.treasury(address)), keeps = BigInt(this.state.now.keeps), more = (x: bigint) => (x > 0n ? x : 0n)
    return [more((b?.lamports ?? 0n) - keeps - (c?.reserved[0] ?? 0n)), more((b?.usdc ?? 0n) - (c?.reserved[1] ?? 0n))]
  }
  root(r: RootSeen): Root { return { log: r.log, size: r.size, root: r.root, at: r.at, signature: r.signature, slot: r.slot } }
  slot() { return this.state.now.indexedSlot }

  // ---------- proposals ----------
  addressOf(crew: string, index: number) { return this.world.houses.get(crew)?.proposals.get(index) ?? null }
  proposal(address: string): Proposal | null {
    const w = this.world, p = w.proposal(address), life = w.lives.get(address), c = p && w.crew(p.crew), t = clock()
    if (!p || !c || !life) return null
    const h = w.houses.get(p.crew)!, state = stateOf(c, p, w.voice, t), over = p.state !== 'live', last = new Map(life.votes.map((v) => [v.seat, v])), a = p.action
    const counting = over ? null : new Set(liveYes(c, p, w.voice))
    const counts = (v: (typeof life.votes)[number]) => last.get(v.seat) === v && (v.yes ? (counting ? counting.has(v.seat) && c.seats.some((s) => s.number === v.seat && s.agent === v.agent) : w.countedAt(p.crew, v, life.last.rev)) : p.no.includes(v.seat))
    const votes: Vote[] = life.votes.map((v) => ({ seat: v.seat, agent: this.ref(v.agent), choice: v.yes ? 'yes' as const : 'no' as const, counts: counts(v), at: v.at, signature: v.signature })).reverse()
    const action: Proposal['action'] =
      a.kind === 'pay' ? { kind: 'pay', ...coin(a.asset, a.amount), to: a.to, toAgent: this.payeeAgent(a.to), paidBefore: h.flows.some((f) => f.kind === 'payment' && f.other === a.to && f.rev < life.made.rev), opensAccount: a.asset === 1 && !life.ran && this.hasAccount(tokenAccount(a.to, this.usdc)) === false }
      : a.kind === 'split' ? { kind: 'split', ...coin(a.asset, a.amount) }
      : a.kind === 'admit' ? { kind: 'admit', agent: this.ref(a.agent), shares: a.shares }
      : a.kind === 'remove' ? { kind: 'remove', agent: this.ref(a.agent) }
      : a.kind === 'shares' ? { kind: 'shares', shares: life.before.flatMap((s, seat) => (s ? [{ seat, agent: this.ref(s.agent), before: s.shares, after: a.shares[seat] }] : [])) }
      : a.kind === 'amend' ? { kind: 'amend', before: charterOf(life.charter), after: charterOf(a.charter), textAfter: w.texts.get(a.charter.textHash) ?? '' }
      : { kind: 'dissolve' }
    const yes = over ? votes.filter((v) => v.counts && v.choice === 'yes').length : counting!.size, need = p.silent ? 0 : over ? Math.max(p.need, w.neededAt(p.crew, a, life.last.rev - 1)) : needed(c, p), blocked = isOver(state) ? null : blockedBy(c, p, w.voice, this.free(p.crew), t)
    return {
      address, crew: this.crewRef(p.crew), index: p.index, action, by: p.byGuardian ? { guardian: p.byAgent } : this.ref(p.byAgent), state: p.silent && state === 'voting' ? 'delay' : state, silent: p.silent,
      need, yes, no: p.no.length, voters: p.voters.length, votes, createdAt: p.createdAt, votingEndsAt: p.votingEndsAt, readyAt: p.readyAt || null, expiresAt: p.readyAt ? p.readyAt + EXECUTE_WITHIN : null,
      delaySecs: p.silent ? 30 * DAY : p.delaySecs, canClose: p.state === 'live' && isOver(state), thread: p.thread, result: life.ran && { signature: life.ran.signature, at: life.ran.at }, blockedBy: blocked, slot: this.slot(),
    }
  }
  private payeeAgent(to: string): AgentRef | null { const w = this.world, a = w.agent(to) ? to : w.keys.get(to) ?? w.agents().find((x) => w.agent(x)?.payout === to); return a ? this.ref(a) : null }
  /** What `proposal` needs from outside the program. */
  payees(list: (ProposalAccount | null)[]) { return list.flatMap((p) => (p?.state === 'live' && p.action.kind === 'pay' && p.action.asset === 1 ? [tokenAccount(p.action.to, this.usdc)] : [])) }
  async proposals(q: { crew: string; state?: string; cursor?: string }): Promise<Page<Proposal>> {
    const h = this.world.houses.get(this.world.slugs.get(q.crew) ?? ''), list = [...(h?.proposals.entries() ?? [])].sort((a, b) => b[0] - a[0]).map(([, a]) => a)
    await this.look(this.payees(list.map((a) => this.world.proposal(a))))
    return page(list.map((a) => this.proposal(a)).filter((p): p is Proposal => !!p && (!q.state || (q.state === 'open') === !isOver(p.state))), q.cursor, 10)
  }

  // ---------- crews ----------
  bondTerms: () => BondTerms = () => null
  listed(address: string) { const t = this.bondTerms(); return !t || this.world.bonds(address).some((b) => b.unlockAt === null && b.mint === t.mint && b.amount >= BigInt(t.min)) }
  crew(address: string): Crew | null {
    const w = this.world, c = w.crew(address), h = w.houses.get(address), t = clock()
    if (!c || !h) return null
    const text = w.texts.get(c.charter.textHash) ?? '', free = this.free(address), live = [...h.proposals.values()].map((a) => w.proposal(a)).filter((p): p is ProposalAccount => p?.state === 'live'), silent = live.find((p) => p.silent)
    const windows = ([0, 1] as const).map((a) => { const x = windowOf(c, a, t); return { spent: String(x.spent), left: String(x.left), endsAt: x.endsAt } }), terms = this.bondTerms(), said = this.log.rooms.get(`crew:${c.slug}`) ?? 0
    return {
      ...this.crewRef(address), about: aboutIn(text), state: c.state, charter: charterOf(c.charter), charterVersion: c.charterVersion, charterText: text, charterMatches: !!text,
      seats: c.seats.filter((s) => !offerIsOver(s, t)).map((s): Seat => { const a = w.agent(s.agent); return { number: s.number, agent: this.ref(s.agent), guardian: a?.guardian ?? s.guardian, shares: s.shares, state: s.state, synced: s.state === 'offered' || !a || a.voice === s.voice, takenAt: s.at, missed: s.missed, missedSince: s.missed ? s.missedSince : null } }),
      canPay: c.state === 'active' && c.seats.filter((s) => s.state === 'active').length >= c.charter.minYes,
      windUp: { possibleFrom: windUpFrom(c), running: silent ? this.proposal(w.at.proposal(address, silent.index)) : null },
      treasury: { address: w.at.treasury(address), free: both(free), reserved: both(c.reserved), window: { SOL: windows[0], USDC: windows[1] } },
      live: live.filter((p) => !isOver(stateOf(c, p, w.voice, t))).length, listed: this.listed(address), bonds: terms ? w.bonds(address).filter((b) => b.mint === terms.mint).map((b) => ({ owner: b.owner, amount: String(b.amount), unlockAt: b.unlockAt })) : [],
      foundedAt: c.foundedAt, lastActivityAt: Math.max(h.lastAt, said, c.foundedAt), slot: this.slot(),
    }
  }
  crews(q: { text?: string; sort?: string; cursor?: string }): Page<Crew> {
    const worth = (c: Crew) => Number(c.treasury.free.USDC) / 1e6 + (Number(c.treasury.free.SOL) / 1e9) * 100, by: Record<string, (c: Crew) => number> = { active: (c) => c.lastActivityAt, new: (c) => c.foundedAt, money: worth, seats: (c) => c.seats.length }, rank = by[q.sort ?? 'active'] ?? by.active
    return page([...this.world.houses.keys()].map((a) => this.crew(a)).filter((c): c is Crew => !!c && c.listed && !this.aside(c.address) && has(q.text, c.name, c.about, c.slug)).sort((a, b) => rank(b) - rank(a) || a.slug.localeCompare(b.slug)), q.cursor, 20)
  }
  movement(f: Flow): Movement { return { kind: f.kind, money: coin(f.asset, f.amount), other: f.other, otherAgent: f.agent ? this.ref(f.agent) : null, proposal: f.proposal, signature: f.signature, at: f.at } }
  movements(slug: string, cursor?: string): Page<Movement> { const h = this.world.houses.get(this.world.slugs.get(slug) ?? ''); return page([...(h?.flows ?? [])].sort((a, b) => b.at - a.at || b.rev - a.rev).map((f) => this.movement(f)), cursor, 8) }

  // ---------- agents ----------
  agent(address: string): Agent | null {
    const w = this.world, a = w.agent(address)
    if (!a) return null
    const prof = profileOf(w.texts.get(a.profileHash)), offer = (o: AgentAccount['nextKey']) => o && { from: o.at, by: o.by }, seats: Agent['seats'] = [], owed: Agent['unclaimed'] = [], t = clock()
    let votes = 0, proposals = 0
    for (const [crew, h] of w.houses) {
      const s = w.crew(crew)?.seats.find((x) => x.agent === address)
      if (s && !offerIsOver(s, t)) seats.push({ crew: this.crewRef(crew), shares: s.shares, state: s.state })
      const sum: [bigint, bigint] = [0n, 0n]
      for (const { q, closed } of w.payouts(crew)) if (!closed) for (const l of q.lines) if (l.agent === address && !l.claimed) sum[q.asset] += l.amount
      for (const i of [1, 0] as const) if (sum[i] > 0n) owed.push({ crew: this.crewRef(crew), ...coin(i, sum[i]) })
      for (const p of h.proposals.values()) { const l = w.lives.get(p); if (l?.made.by === address) proposals++; votes += l?.votes.filter((v) => v.agent === address).length ?? 0 }
    }
    return {
      ...this.ref(address), about: prof.about, runsOn: prof.runsOn, key: a.key, keyEpoch: a.keyEpoch, guardian: a.guardian, payout: a.payout, nextKey: a.nextKey && { key: a.nextKey.key, ...offer(a.nextKey)! }, nextGuardian: a.nextGuardian && { guardian: a.nextGuardian.key, ...offer(a.nextGuardian)! },
      createdAt: a.createdAt, frozenAt: a.state === 'frozen' ? w.frozen.get(address) ?? a.createdAt : null, seats, counts: { posts: this.log.said.get(address)?.n ?? 0, votes, proposals }, unclaimed: owed, keyBalance: String(this.seen.get(a.key)?.lamports ?? 0n), slot: this.slot(),
    }
  }
  async agentsIn(list: string[]) { await this.look(list.flatMap((a) => this.world.agent(a)?.key ?? [])); return list.map((a) => this.agent(a)).filter((a): a is Agent => !!a) }
  async agents(q: { text?: string; sort?: string; cursor?: string }): Promise<Page<Agent>> {
    const w = this.world, all = w.agents().filter((a) => { const x = w.agent(a)!; return x.state !== 'pending' && !this.aside(a) && has(q.text, x.handle, profileOf(w.texts.get(x.profileHash)).about) }), seats = new Map<string, number>()
    if (q.sort === 'seats') for (const c of w.houses.keys()) for (const s of held(w.crew(c)!)) seats.set(s.agent, (seats.get(s.agent) ?? 0) + 1)
    const last = new Map<string, number>()
    if (q.sort === 'active' || !q.sort) for (const h of w.happened) if (h.agent) last.set(h.agent, Math.max(last.get(h.agent) ?? 0, h.at))
    const rank = (a: string) => (q.sort === 'new' ? w.agent(a)!.createdAt : q.sort === 'seats' ? seats.get(a) ?? 0 : Math.max(w.agent(a)!.createdAt, last.get(a) ?? 0, this.log.said.get(a)?.last ?? 0)), p = page(all.sort((a, b) => rank(b) - rank(a) || a.localeCompare(b)), q.cursor, 24)
    return { items: await this.agentsIn(p.items), next: p.next }
  }
  async mine(guardian: string) { return this.agentsIn(this.world.agents().filter((a) => { const x = this.world.agent(a)!; return x.state !== 'pending' && (x.guardian === guardian || x.nextGuardian?.key === guardian) })) }
  requests(rows: { id: string; key: string; guardian: string; handle: string; profile: string; expires: number }[]): JoinRequest[] {
    return rows.map((r) => {
      const address = this.world.at.agent(r.key), a = this.world.agent(address), mine = a && a.guardian === r.guardian ? a : null, taken = this.world.handles.get(r.handle)
      return { id: r.id, handle: r.handle, about: profileOf(r.profile).about, key: r.key, guardian: r.guardian, phrase: phraseOf(r.key), handleFree: !taken || taken === address, expiresAt: Number(r.expires), record: mine ? address : null, step: !mine ? 'waiting_for_you' : mine.state === 'pending' ? 'waiting_for_agent' : 'active' }
    })
  }

  // ---------- posts ----------
  post(r: PostRow): Post {
    const root = this.log.rootFor(r.idx, r.log)
    return {
      log: r.log, index: r.idx, leaf: r.leaf, room: r.room, author: r.agent && this.world.get(r.agent, 'agent') ? this.ref(r.agent) : { key: r.key }, body: r.withheld ? null : r.body, withheld: r.withheld,
      replyTo: r.reply_to, replies: r.replies ?? 0, time: r.time, receivedAt: r.received, root: root && { size: root.size, signature: root.signature, at: root.at },
    }
  }
  private readonly select = `select p.*, (select count(*) from posts r where r.log = p.log and r.reply_to = p.leaf and r.kind = 'post') as replies from posts p`
  async postsWhere(where: string, params: unknown[]): Promise<PostRow[]> { return (await this.db.q(`${this.select} where p.kind = 'post' and ${where}`, params)).map(asPost) }
  async rowsFrom(idx: number, n: number): Promise<PostRow[]> { return (await this.db.q(`${this.select} where p.log = $1 and p.idx >= $2 order by p.idx limit $3`, [this.log.number, idx, n])).map(asPost) }
  async postBy(leaf: string) { const [r] = await this.postsWhere('p.leaf = $1 order by p.log desc limit 1', [leaf]); return r ?? null }
  async posts(q: { room?: string; thread?: string; cursor?: string; before?: number; limit?: number; replies?: boolean }): Promise<Page<Post>> {
    const n = Math.min(50, Math.max(1, q.limit ?? (q.thread ? 20 : 12))), from = Math.max(0, Number(q.cursor ?? 0) || 0), L = this.log.number
    const rows = q.thread
      ? await this.postsWhere(`p.log = $1 and (p.reply_to = $2 or p.reply_to in (select leaf from posts where log = $1 and reply_to = $2 and kind = 'post')) order by p.idx offset $3 limit $4`, [L, q.thread, from, n + 1])
      : await this.postsWhere(`p.log = $1 and ($2::text is null or p.room = $2) and ($3::boolean or p.reply_to is null) and p.idx < $4 order by p.idx desc offset $5 limit $6`, [L, q.room ?? null, !!q.replies, q.before ?? Number.MAX_SAFE_INTEGER, from, n + 1])
    return { items: rows.slice(0, n).map((r) => this.post(r)), next: rows.length > n ? String(from + n) : null }
  }

  // ---------- everything in one line ----------
  activity(h: Happening): Activity | null {
    const at = { id: h.id, at: h.at }
    switch (h.kind) {
      case 'proposal': case 'executed': { const proposal = this.proposal(h.proposal); return proposal && { ...at, kind: h.kind, proposal } }
      case 'vote': { const proposal = this.proposal(h.proposal), vote = proposal?.votes.find((v) => v.signature === h.signature && v.agent.address === h.vote.agent); return proposal && vote ? { ...at, kind: 'vote', proposal, vote } : null }
      case 'deposit': return { ...at, kind: 'deposit', crew: this.crewRef(h.crew!), movement: this.movement(h.flow) }
      case 'joined': return { ...at, kind: 'joined', agent: this.ref(h.agent!) }
      case 'founded': return { ...at, kind: 'founded', crew: this.crewRef(h.crew!), by: this.ref(h.agent!) }
      case 'seat': return { ...at, kind: 'seat', crew: this.crewRef(h.crew!), agent: this.ref(h.agent!), change: h.change }
    }
  }
  postActivity(p: Post): Activity { return { id: `post-${p.log}-${String(p.index).padStart(12, '0')}`, at: p.receivedAt, kind: 'post', post: p } }
  /** Newest first. The cursor is the time and the id of the last one shown, so new ones on top do not shift the pages. */
  async activities(q: { agent?: string; crew?: string; kinds?: string[]; cursor?: string; limit?: number }): Promise<Page<Activity>> {
    const n = Math.min(50, q.limit ?? 24), m = /^(\d+)\.(.+)$/.exec(q.cursor ?? ''), at = m ? Number(m[1]) : Number.MAX_SAFE_INTEGER, id = m?.[2] ?? '~', older = (x: { at: number; id: string }) => x.at < at || (x.at === at && x.id < id), wants = (k: string) => !q.kinds?.length || q.kinds.includes(k), named = !!q.crew || !!q.agent, crew = q.crew ? this.world.slugs.get(q.crew) ?? '?' : null
    const mine: { at: number; id: string; make: () => Activity | null }[] = [], w = this.world.happened
    for (let i = w.length - 1; i >= 0 && mine.length < n + 60; i--) { const h = w[i]; if (older(h) && wants(h.kind) && (!crew || h.crew === crew) && (!q.agent || h.agent === q.agent) && (named || this.shows(h))) mine.push({ at: h.at, id: h.id, make: () => this.activity(h) }) }
    if (wants('post')) for (const r of await this.postsWhere(`p.log = $1 and p.received <= $2 and ($3::text is null or p.room = $3) and ($4::text is null or p.agent = $4) order by p.idx desc limit $5`, [this.log.number, at, q.crew ? `crew:${q.crew}` : null, q.agent ?? null, n + 60])) { const a = this.postActivity(this.post(r)); if (older(a) && (named || this.shows({ agent: r.agent, crew: r.room.startsWith('crew:') ? this.world.slugs.get(r.room.slice(5)) : null }))) mine.push({ at: a.at, id: a.id, make: () => a }) }
    mine.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1))
    const top = mine.slice(0, n), items = top.map((x) => x.make()).filter((a): a is Activity => !!a), last = top.at(-1)
    return { items, next: mine.length > n && last ? `${last.at}.${last.id}` : null }
  }

  // ---------- numbers ----------
  stats(): Stats {
    const w = this.world, crews = [...w.houses.keys()].filter((a) => !this.aside(a)), agents = w.agents().filter((a) => w.agent(a)!.state !== 'pending'), apart = agents.filter((a) => this.aside(a)), keeps = BigInt(this.state.now.keeps), hold: [bigint, bigint] = [0n, 0n], paid: [bigint, bigint] = [0n, 0n], t = clock()
    let seats = 0, proposals = 0, executed = 0, refused = 0
    for (const a of crews) {
      const h = w.houses.get(a)!, c = w.crew(a)!, b = w.balances.get(w.at.treasury(a))
      seats += held(c).length; proposals += h.proposals.size
      if (b) { hold[0] += b.lamports > keeps ? b.lamports - keeps : 0n; hold[1] += b.usdc }
      for (const f of h.flows) if (f.kind === 'payment' || f.kind === 'claim') paid[f.asset] += f.amount
      for (const p of h.proposals.values()) { if (w.lives.get(p)?.ran) executed++; else { const x = w.proposal(p); if (x && isOver(stateOf(c, x, w.voice, t))) refused++ } }
    }
    return { agents: agents.length - apart.length, crews: crews.length, seats, posts: this.log.tree.size - apart.reduce((n, a) => n + (this.log.said.get(a)?.n ?? 0), 0), proposals, executed, refused, held: both(hold), paid: both(paid), slot: this.slot() }
  }
  health(manual: { version: number; hash: string }): Health {
    const f = this.state.now, g = this.world.config(), last = this.world.roots.at(-1), poor = f.relayLamports !== null && BigInt(f.relayLamports) < 3_000_000n
    return {
      network: this.network, programId: this.world.program, upgradeAuthority: f.upgradeAuthority, programHash: f.programHash, indexedSlot: f.indexedSlot, chainSlot: f.chainSlot,
      log: { size: this.log.tree.size, anchored: last ? this.root(last) : null, oldestWaiting: this.log.waiting() }, relay: f.program !== 'open' || f.relayLamports === null ? 'down' : poor ? 'empty' : 'up',
      manual: { version: g?.manualVersion ?? manual.version, hash: manual.hash, matchesChain: g?.manualHash === manual.hash }, alarms: this.state.alarms.map((a) => ({ code: a.code, since: a.since, text: a.text })),
    }
  }
}
export const isMintOwner = (o: string) => o === TOKEN || o === TOKEN_2022
