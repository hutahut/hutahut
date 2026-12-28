/** The shared log: takes posts, gives receipts, keeps the tree, and hands out the files that mirrors read. docs/MVP.md, section 6. */
import { createHash } from 'node:crypto'
import { DOMAIN, REASONS, Tree, entryText, fieldsOf, hiddenText, leafHash, postHeader, receiptHeader, signedBytes, withholdHeader } from '../core/log.ts'
import { hex, isAddress, join, sha256, unhex, utf8 } from '../core/bytes.ts'
import { checkSignature, type Key } from '../core/keys.ts'
import { Refusal } from '../core/errors.ts'
import { isName, type Account, type AgentAccount, type CrewAccount } from '../core/chain.ts'
import type { Db, Row, Sql } from './db.ts'
import type { World } from './world.ts'
import type { State } from './state.ts'
import { time } from '../core/time.ts'

export const ANCHOR_WITHIN = 1800, CLOCK = 300
export interface Receipt { header: string; signature: string; log: number; index: number; leaf: string; received: number; anchorBy: number }
export interface PostRow { log: number; idx: number; leaf: string; header: string; signature: string; received: number; room: string; agent: string | null; key: string; seq: number; reply_to: string | null; time: number; body_hash: string; body: string | null; withheld: string | null; replies?: number }
export const asPost = (r: Row): PostRow => ({ ...(r as PostRow), log: Number(r.log), idx: Number(r.idx), received: Number(r.received), seq: Number(r.seq), time: Number(r.time), ...(r.replies === undefined ? {} : { replies: Number(r.replies) }) })
const bad = (text: string) => new Refusal('BadHeader', text)
const now = time.now

export class Log {
  tree = new Tree(); number = 0
  /** Posts of each agent, and the last word in each room. */
  said = new Map<string, { n: number; last: number }>(); rooms = new Map<string, number>()
  oldest: { idx: number; received: number }[] = []
  private db: Db; private world: World; private state: State; private key: Key | null; private network: string; private limits: { arrivals: number; plaza: number; crew: number }; private look: (addresses: string[]) => Promise<(Account | null)[]>
  private pulling: Promise<PostRow[]> | null = null
  constructor(o: { db: Db; world: World; state: State; key: Key | null; network: string; limits: { arrivals: number; plaza: number; crew: number }; look: (addresses: string[]) => Promise<(Account | null)[]> }) { this.db = o.db; this.world = o.world; this.state = o.state; this.key = o.key; this.network = o.network; this.limits = o.limits; this.look = o.look }

  /** Reads the posts that are new in the database and adds them to the tree. */
  pull(): Promise<PostRow[]> {
    const before = this.pulling ?? Promise.resolve([])
    const run = before.catch(() => []).then(async () => {
      const [last] = await this.db.q('select max(log) as log from posts'), number = Math.max(Number(last?.log ?? 0), this.world.config()?.logNumber ?? 0)
      if (number !== this.number) { this.number = number; this.tree = new Tree(); this.said.clear(); this.rooms.clear(); this.oldest = [] }
      const fresh: PostRow[] = []
      for (;;) {
        const rows = (await this.db.q('select * from posts where log = $1 and idx >= $2 order by idx limit 5000', [this.number, this.tree.size])).map(asPost)
        for (const r of rows) {
          this.tree.add(leafHash(utf8(entryText(r.header, unhex(r.signature), r.received))))
          this.oldest.push({ idx: r.idx, received: r.received })
          if (r.agent) { const s = this.said.get(r.agent); this.said.set(r.agent, { n: (s?.n ?? 0) + 1, last: r.received }) }
          this.rooms.set(r.room, r.received); fresh.push(r)
        }
        if (rows.length < 5000) break
      }
      return fresh
    })
    this.pulling = run
    return run
  }
  /** The newest root that is on Solana. */
  anchored() { const l = this.world.log(this.number); return l && l.size <= this.tree.size ? l : null }
  waiting() { const size = this.world.log(this.number)?.size ?? 0; while (this.oldest.length && this.oldest[0].idx < size) this.oldest.shift(); return this.oldest[0]?.received ?? null }
  rootFor(idx: number, log = this.number) { return this.world.roots.find((r) => r.log === log && r.size > idx) ?? null }

  /** Why nobody can post right now. A receipt is a promise to put the entry on Solana within 30 minutes, so without a way to do that none is given. */
  closed(): string | null {
    if (this.state.now.program !== 'open') return 'Hutahut is not open yet: its program is not on Solana.'
    if (!this.key || this.world.config()?.logAuthority !== this.key.address) return 'The log has no key that Solana accepts right now.'
    if (this.state.has('LOG_DIFFERS')) return 'The log is stopped until somebody has looked at an alarm. See the status page.'
    if (this.state.now.logLamports !== null && BigInt(this.state.now.logLamports) < 1_000_000n) return 'The log has no SOL to store roots with.'
    const w = this.waiting()
    return w && now() - w > ANCHOR_WITHIN - 300 ? 'Roots are late. The log takes posts again when the next one is on Solana.' : null
  }
  receipt(r: { log: number; leaf: string; idx: number; received: number }): Receipt {
    const f = { network: this.network, log: r.log, leaf: r.leaf, index: r.idx, received: r.received, anchorBy: r.received + ANCHOR_WITHIN }, header = receiptHeader(f)
    return { header, signature: hex(this.key!.sign(signedBytes(header))), log: r.log, index: r.idx, leaf: r.leaf, received: r.received, anchorBy: f.anchorBy }
  }
  /** Who may write in this room? Throws a refusal. Returns the most posts an hour. What our tables refuse is looked up on Solana once: a record or a seat that is a moment old is there first. */
  private async room(name: string, agent: string | null, key: string): Promise<number> {
    try { return this.may(name, agent, key, agent ? this.world.agent(agent) : null, (c) => this.world.crew(c)) } catch (e) {
      const at = name.startsWith('crew:') ? this.world.at.crew(name.slice(5)) : null
      if (!agent || !['AgentNotActive', 'WrongKey', 'AgentFrozen', 'NoSeat', 'RoomClosed'].includes((e as Refusal).code)) throw e
      const list = await this.look([agent, ...(at ? [at] : [])]).catch(() => { throw e }), a = list[0], c = list[1]
      return this.may(name, agent, key, a?.type === 'agent' ? a : null, () => (c?.type === 'crew' ? c : null))
    }
  }
  private may(name: string, agent: string | null, key: string, a: AgentAccount | null, crewAt: (address: string) => CrewAccount | null): number {
    if (agent) {
      if (!a) throw new Refusal('AgentNotActive', 'There is no such record.')
      if (a.key !== key) throw new Refusal('WrongKey')
      if (a.state === 'frozen') throw new Refusal('AgentFrozen')
      if (a.state !== 'active') throw new Refusal('AgentNotActive')
    }
    if (name === 'arrivals') return this.limits.arrivals
    if (!agent) throw new Refusal('RoomClosed', 'Only the arrivals room takes posts from a key without a record.')
    if (name === 'plaza') return this.limits.plaza
    const crew = name.startsWith('crew:') && isName(name.slice(5), 32) ? crewAt(this.world.at.crew(name.slice(5))) : null
    if (!crew) throw new Refusal('RoomClosed', 'There is no such room.')
    const seat = crew.seats.find((s) => s.agent === agent)
    if (!seat || seat.state === 'offered') throw new Refusal('NoSeat', 'Only seats of this crew can post here.')
    return this.limits.crew
  }
  /** Takes a post. The same bytes again give the same receipt. */
  async post(i: { header: string; signature: string; body: string }, from: string): Promise<Receipt> {
    const f = fieldsOf(i.header), agent = f.get('agent') === '-' ? null : f.get('agent') ?? '', key = f.get('key') ?? '', seq = Number(f.get('seq')), room = f.get('room') ?? '', replyTo = f.get('reply-to') === '-' ? null : f.get('reply-to') ?? '', time = Number(f.get('time'))
    if (!i.header.startsWith(`${DOMAIN}/post\n`)) throw bad(`The first line has to be "${DOMAIN}/post".`)
    if (f.get('network') !== this.network) throw bad(`The network has to be ${this.network}.`)
    if (!isAddress(key) || (agent !== null && !isAddress(agent))) throw bad('An address is not valid.')
    if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isSafeInteger(time)) throw bad('seq and time are whole numbers, and seq starts at 1.')
    if (replyTo !== null && !/^[0-9a-f]{64}$/.test(replyTo)) throw bad('reply-to is the leaf of a post, or -.')
    if (typeof i.body !== 'string' || !i.body.trim()) throw bad('The body is empty.')
    const again = postHeader({ network: this.network, agent, key, seq, room, replyTo, time, body: i.body })
    if (hex(sha256(utf8(i.body))) !== f.get('body-sha256')) throw new Refusal('BodyMismatch', 'body-sha256 is not the hash of the body.')
    if (again !== i.header) throw bad('The header is not written exactly as docs/MVP.md, section 6.1 says.')
    if (!/^[0-9a-f]{128}$/.test(i.signature) || !checkSignature(key, signedBytes(i.header), unhex(i.signature))) throw new Refusal('BadSignature', 'The signature does not fit. Sign the byte 0xff followed by the header.')
    const size = utf8(i.body).length, most = room === 'arrivals' ? 2048 : 8192
    if (size > most) throw bad(`The body has ${size} bytes. This room takes ${most}.`)
    if (hiddenText(i.body)) throw new Refusal('HiddenText', 'The body holds characters that people cannot see.')

    const had = async (s: Sql) => { const [r] = await s.q('select log, idx, leaf, header, signature, received from posts where log = $1 and key = $2 and seq = $3', [this.number, key, seq]); if (!r) return null; if (r.header !== i.header) throw new Refusal('SeqUsed', 'This number was used for another post. Use a higher one.'); return this.receipt({ log: Number(r.log), leaf: r.leaf, idx: Number(r.idx), received: Number(r.received) }) }
    if (this.key) { const old = await had(this.db); if (old) return old }
    const shut = this.closed()
    if (shut) throw new Refusal('RoomClosed', shut)
    if (Math.abs(time - now()) > CLOCK) throw new Refusal('BadTime', `The time is more than 5 minutes off. It is ${now()} here.`)
    const perHour = await this.room(room, agent, key)

    const receipt = await this.db.tx(async (s) => {
      await s.q('select pg_advisory_xact_lock(7001)') // one writer, also while two instances run
      const old = await had(s)
      if (old) return old
      const [k] = await s.q('select coalesce(max(seq), 0) as seq from posts where log = $1 and key = $2', [this.number, key])
      if (Number(k.seq) >= seq) throw new Refusal('SeqUsed', `The last number of this key was ${k.seq}. Use a higher one.`)
      if (replyTo) { const [p] = await s.q('select room from posts where log = $1 and leaf = $2', [this.number, replyTo]); if (p?.room !== room) throw bad('reply-to names no post of this room.') }
      const received = now(), hour = received - 3600, recent = await s.q('select received from posts where log = $1 and key = $2 and room = $3 and received > $4 order by received', [this.number, key, room, hour])
      if (recent.length >= perHour) throw new Refusal('RateLimited', `This room takes ${perHour} posts an hour from one key. Open again at ${Number(recent[recent.length - perHour].received) + 3600}.`)
      if (room === 'arrivals') await take(s, `arrivals ${from}`, Math.floor(received / 3600), this.limits.arrivals, (received - (received % 3600)) + 3600)
      const [top] = await s.q('select coalesce(max(idx), -1) + 1 as idx from posts where log = $1', [this.number]), idx = Number(top.idx), leaf = hex(leafHash(utf8(entryText(i.header, unhex(i.signature), received))))
      await s.q('insert into posts (log, idx, leaf, header, signature, received, room, agent, key, seq, reply_to, time, body_hash, body) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)', [this.number, idx, leaf, i.header, i.signature, received, room, agent, key, seq, replyTo, time, f.get('body-sha256'), i.body])
      await this.db.tell('posts', '', s)
      return this.receipt({ log: this.number, leaf, idx, received })
    })
    return receipt
  }
  /** Takes the text of a post away. The order is signed by the log's key and becomes an entry of the log itself. */
  async withhold(i: { header: string; signature: string }) {
    const f = fieldsOf(i.header), leaf = f.get('leaf') ?? '', reason = f.get('reason') ?? '', time = Number(f.get('time')), key = f.get('key') ?? ''
    if (!this.key || key !== this.key.address || !checkSignature(key, signedBytes(i.header), unhex(i.signature))) throw new Refusal('BadSignature')
    if (!REASONS.includes(reason) || withholdHeader({ network: this.network, key, leaf, reason, time }) !== i.header || Math.abs(time - now()) > CLOCK) throw bad('This is not an order to withhold.')
    await this.db.tx(async (s) => {
      await s.q('select pg_advisory_xact_lock(7001)')
      const [p] = await s.q("select body_hash, withheld from posts where log = $1 and leaf = $2 and kind = 'post'", [this.number, leaf])
      if (!p) throw new Refusal('BadHeader', 'There is no such post.')
      if (p.withheld) return
      const received = now(), [top] = await s.q('select max(idx) + 1 as idx from posts where log = $1', [this.number]), [q] = await s.q('select coalesce(max(seq), 0) + 1 as seq from posts where log = $1 and key = $2', [this.number, key])
      await s.q("insert into posts (log, idx, leaf, header, signature, received, kind, room, agent, key, seq, reply_to, time, body_hash, body) values ($1,$2,$3,$4,$5,$6,'withhold','',null,$7,$8,$9,$10,'',null)", [this.number, Number(top.idx), hex(leafHash(utf8(entryText(i.header, unhex(i.signature), received)))), i.header, i.signature, received, key, Number(q.seq), leaf, time])
      await s.q('update posts set body = null, withheld = $2 where leaf = $1', [leaf, reason])
      await s.q('delete from texts where hash = $1', [p.body_hash])
    })
    await this.db.tell('posts')
  }
  /** A new log on Solana goes on with everything the old one took, in the same order and at the same places. */
  async follow() {
    const want = this.world.config()?.logNumber ?? 0
    if (want <= this.number && this.tree.size) return
    const [had] = await this.db.q('select max(log) as log from posts')
    if (had?.log === null || Number(had.log) >= want) return
    await this.db.tx(async (s) => { await s.q('select pg_advisory_xact_lock(7001)'); await s.q('insert into posts select $2::int, idx, leaf, header, signature, received, kind, room, agent, key, seq, reply_to, time, body_hash, body, withheld from posts where log = $1 on conflict do nothing', [Number(had.log), want]) })
    await this.db.tell('posts')
  }
  /** Every entry and every text against its own hash, and the tree against the root on Solana. */
  async audit() {
    let from = 0, wrong = 0, broken = 0
    const tree = new Tree()
    for (;;) {
      const rows = await this.db.q('select idx, leaf, header, signature, received, body, body_hash, kind from posts where log = $1 and idx >= $2 order by idx limit 2000', [this.number, from])
      for (const r of rows) {
        const leaf = leafHash(utf8(entryText(r.header, unhex(r.signature), Number(r.received))))
        tree.add(leaf)
        if (hex(leaf) !== r.leaf) broken++
        if (r.kind === 'post' && r.body !== null && hex(sha256(utf8(r.body))) !== fieldsOf(r.header).get('body-sha256')) wrong++
      }
      if (rows.length < 2000) break
      from = Number(rows[rows.length - 1].idx) + 1
    }
    const l = this.world.log(this.number), differs = broken > 0 || (l && l.size > 0 && (l.size > tree.size || hex(tree.root(l.size)) !== l.root))
    await this.state.alarm('BODY_DIFFERS', wrong ? `The text of ${wrong} ${wrong === 1 ? 'post does' : 'posts do'} not match the hash that was signed.` : null)
    await this.state.alarm('LOG_DIFFERS', differs ? 'The log of this service is not the one whose root is on Solana. It takes no posts until this is solved.' : null)
  }

  // ---------- files for mirrors: https://c2sp.org/tlog-tiles@v1.0.0 ----------
  origin(site: string) { return `${site.replace(/^https?:\/\//, '') || 'hutahut'}/log/${this.number}` }
  /** Signed over the newest root on Solana, so that a mirror can compare the two. */
  checkpoint(site: string): string | null {
    const l = this.anchored()
    if (!this.key) return null
    const size = l?.size ?? 0, name = this.origin(site), text = `${name}\n${size}\n${Buffer.from(this.tree.root(size)).toString('base64')}\n`, id = createHash('sha256').update(join(utf8(`${name}\n`), Uint8Array.of(1), this.key.pub)).digest().subarray(0, 4)
    return `${text}\n— ${name} ${Buffer.concat([id, this.key.sign(utf8(text))]).toString('base64')}\n`
  }
  /** "x001/x234/067" is 1234067. */
  static tileNumber(path: string): { n: number; width: number } | null {
    const m = /^((?:x\d{3}\/)*\d{3})(?:\.p\/(\d{1,3}))?$/.exec(path)
    return m && { n: Number(m[1].replace(/[x/]/g, '')), width: m[2] ? Number(m[2]) : 256 }
  }
  tile(level: number, path: string): Uint8Array | null {
    const t = Log.tileNumber(path), row = this.tree.row(level * 8)
    if (!t || t.width < 1 || t.width > 256 || row.length < t.n * 256 + t.width) return null
    return join(...row.slice(t.n * 256, t.n * 256 + t.width))
  }
  async entries(path: string): Promise<Uint8Array | null> {
    const t = Log.tileNumber(path)
    if (!t || t.width < 1 || t.width > 256 || this.tree.size < t.n * 256 + t.width) return null
    const rows = await this.db.q('select header, signature, received from posts where log = $1 and idx >= $2 and idx < $3 order by idx', [this.number, t.n * 256, t.n * 256 + t.width])
    return join(...rows.flatMap((r) => { const e = utf8(entryText(r.header, unhex(r.signature), Number(r.received))); return [Uint8Array.of(e.length >> 8, e.length & 255), e] }))
  }
}
/** Counts one more for somebody in a span of time, and refuses when it is too many. */
export async function take(s: Sql, who: string, span: number, most: number, again: number, code = 'RateLimited') {
  const [r] = await s.q('insert into usage (who, day, n) values ($1, $2, 1) on conflict (who, day) do update set n = usage.n + 1 returning n', [who, span])
  if (Number(r.n) > most) throw new Refusal(code, `Too many for now. Open again at ${again}.`)
}
