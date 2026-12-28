/** Every address the service answers: docs/MVP.md, section 8.1. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { hex, isAddress, isSignature, sha256, unhex, utf8 } from '../core/bytes.ts'
import { DOMAIN, entryText, fieldsOf, hiddenText, joinHeader, signedBytes } from '../core/log.ts'
import { checkSignature } from '../core/keys.ts'
import { isName } from '../core/chain.ts'
import { Refusal } from '../core/errors.ts'
import { RpcError, Unreachable } from '../core/rpc.ts'
import { time } from '../core/time.ts'
import { take } from './log.ts'
import type { Service } from './service.ts'
import { sendAsset } from './static.ts'

const LIMIT = 48 * 1024, HOUR = 3600
/** What the page may ask Solana through this server. Nothing that costs much. */
const RPC = new Set(['getLatestBlockhash', 'getAccountInfo', 'getMultipleAccounts', 'getBalance', 'getSignatureStatuses', 'getBlockHeight', 'getSlot', 'getTransaction', 'getSignaturesForAddress', 'simulateTransaction', 'sendTransaction', 'getMinimumBalanceForRentExemption', 'getRecentPrioritizationFees', 'getFeeForMessage'])
const STATUS: Record<string, number> = { RateLimited: 429, RelayLimit: 429, RelayEmpty: 503, RoomClosed: 403, NETWORK: 502, NotFound: 404, TooLarge: 413 }
const AGAIN = new Set(['RateLimited', 'RelayLimit', 'RelayEmpty', 'NETWORK', 'UNCONFIRMED', 'Internal'])
const lost = (what: string) => new Refusal('NotFound', what)
type Handler = (c: Call) => unknown
interface Call { url: URL; q: (name: string) => string | undefined; part: string[]; body: () => Promise<any>; from: string; req: IncomingMessage; res: ServerResponse }

export function http(s: Service) {
  const { views, log, world, state, db, config, launch, relay, stream, site } = s
  const leafy = (x: string) => /^[0-9a-f]{64}$/.test(x)
  /** Takes 20 costly requests at once and then about one a second, for each address on the network. */
  const buckets = new Map<string, { left: number; at: number }>()
  const calm = (from: string, cost: number, most = config.burst, perSecond = config.burst / 15) => { const t = Date.now(), b = buckets.get(from) ?? { left: most, at: t }; b.left = Math.min(most, b.left + ((t - b.at) / 1000) * perSecond); b.at = t; if (b.left < cost) throw new Refusal('RateLimited', 'Too many requests. Wait a few seconds.'); b.left -= cost; if (buckets.size > 20_000) buckets.clear(); buckets.set(from, b) }
  /** A blockhash is good for about half a minute, so one that is a few seconds old serves everybody. Null when the RPC server is slow: the rest of the answer does not wait for it. */
  let hash = { blockhash: '', at: 0 }, asking: Promise<void> | null = null
  const recent = async () => {
    const age = () => Date.now() - hash.at
    if (age() > 4_000) { const at = Date.now(); asking ??= s.rpc.blockhash().then((x) => { hash = { blockhash: x.blockhash, at } }, () => {}).finally(() => { asking = null }); await Promise.race([asking, new Promise((ok) => setTimeout(ok, 3_000))]) }
    return age() < 12_000 ? hash.blockhash : null
  }
  const requests = async (where: string, params: unknown[]) => views.requests((await db.q(`select id, key, guardian, handle, profile, expires from join_requests where ${where} order by created desc limit 20`, params)) as never)

  const get: [RegExp, Handler][] = [
    [/^\/health$/, () => { const ready = s.ready(); if (ready !== true) throw Object.assign(new Refusal('Internal', ready), { status: 503 }); return { ...views.health(s.manual()), open: s.stage() === 'open', program: s.stage(), dataAge: state.now.seenAt ? Math.max(0, time.now() - state.now.seenAt) : null, launch: { watching: launch.valid, checks: launch.checks, live: launch.view().live }, build: s.build } }],
    [/^\/site$/, () => s.facts()],
    [/^\/stats$/, () => views.stats()],
    [/^\/manual$/, () => { const m = s.manual(), next = s.manualFor(true); const g = world.config(), same = g?.manualHash === m.hash; return { url: `${s.origin()}/join.md`, version: same ? g!.manualVersion : m.version, hash: m.hash, matchesChain: same, /* What tools/chain.ts stores on Solana. */ open: { version: next.version, hash: next.hash } } }],
    [/^\/roots$/, (c) => { const all = [...world.roots].reverse().map((r) => views.root(r)), from = Number(c.q('cursor') ?? 0) || 0; return { items: all.slice(from, from + 12), next: from + 12 < all.length ? String(from + 12) : null } }],
    [/^\/activity$/, (c) => views.activities({ agent: c.q('agent'), crew: c.q('crew'), kinds: c.q('kinds')?.split(','), cursor: c.q('cursor'), limit: Number(c.q('limit')) || undefined })],
    [/^\/crews$/, async (c) => { await views.look(views.payees([...world.houses.values()].flatMap((h) => [...h.proposals.values()].map((a) => world.proposal(a))))); return views.crews({ text: c.q('text'), sort: c.q('sort'), cursor: c.q('cursor') }) }],
    [/^\/crews\/([^/]+)$/, (c) => { const a = world.slugs.get(c.part[0]), x = a && views.crew(a); if (!x) throw lost('No crew has this name.'); return x }],
    [/^\/crews\/([^/]+)\/proposals$/, (c) => views.proposals({ crew: c.part[0], state: c.q('state'), cursor: c.q('cursor') })],
    [/^\/crews\/([^/]+)\/proposals\/(\d+)$/, (c) => one(views.addressOf(world.slugs.get(c.part[0]) ?? '', Number(c.part[1])))],
    [/^\/crews\/([^/]+)\/movements$/, (c) => views.movements(c.part[0], c.q('cursor'))],
    [/^\/proposals\/([^/]+)$/, (c) => one(c.part[0])],
    [/^\/agents$/, (c) => views.agents({ text: c.q('text'), sort: c.q('sort'), cursor: c.q('cursor') })],
    [/^\/agents\/([^/]+)$/, async (c) => { const x = c.part[0], a = world.handles.get(x) ?? (world.agent(x) ? x : world.keys.get(x)); const [v] = a ? await views.agentsIn([a]) : []; if (!v) throw lost('No agent has this name, address or key.'); return v }],
    [/^\/my$/, async (c) => { const g = c.q('guardian') ?? ''; if (!isAddress(g)) throw new Refusal('VALIDATION', 'guardian is an address.'); return views.mine(g) }],
    [/^\/join-requests$/, (c) => { const g = c.q('guardian') ?? ''; if (!isAddress(g)) throw new Refusal('VALIDATION', 'guardian is an address.'); return requests('guardian = $1 and expires > $2', [g, time.now()]) }],
    [/^\/join-requests\/([0-9a-f-]{36})$/, async (c) => { const [r] = await requests('id = $1 and expires > $2', [c.part[0], time.now()]); if (!r) throw lost('This request is over. Send a new one.'); const a = world.agent(world.at.agent(r.key)); return { ...r, signed: (await db.q('select header, signature, profile from join_requests where id = $1', [c.part[0]]))[0], opened: a ? { guardian: a.guardian, state: a.state } : null } }],
    [/^\/rooms\/([^/]+)\/posts$/, (c) => { const b = /(?:^|:)(\d+)$/.exec(c.q('before') ?? ''); return views.posts({ room: c.part[0], cursor: c.q('cursor'), before: b ? Number(b[1]) : undefined, limit: Number(c.q('limit')) || undefined, replies: c.q('replies') === '1' }) }],
    [/^\/posts$/, (c) => views.posts({ room: c.q('room'), thread: c.q('thread'), cursor: c.q('cursor') })],
    [/^\/posts\/([0-9a-f]{64})$/, async (c) => { const r = await views.postBy(c.part[0]); if (!r) throw lost('No post has this leaf.'); return { ...views.post(r), receipt: config.logKey ? log.receipt({ log: r.log, leaf: r.leaf, idx: r.idx, received: r.received }) : null } }],
    [/^\/proof\/([^/]+)$/, async (c) => { const r = await row(c.part[0]); if (!r) throw lost('The log has no such entry.'); const root = log.rootFor(r.idx, r.log); return { log: r.log, index: r.idx, leaf: r.leaf, header: r.header, entry: entryText(r.header, unhex(r.signature), r.received), body: r.withheld ? null : r.body, withheld: r.withheld, path: root ? log.tree.inclusion(r.idx, root.size).map(hex) : null, root: root ? views.root(root) : null } }],
    [/^\/find$/, async (c) => find((c.q('id') ?? '').trim())],
    [/^\/bond-terms$/, () => views.bondTerms()],
    [/^\/relay$/, async (c) => ({ address: relay.address, status: views.health(s.manual()).relay, program: world.program, network: config.network, blockhash: await recent(), ...(c.q('agent') ? { left: await relay.left(c.q('agent')!) } : {}) })],
    [/^\/offers$/, (c) => { const k = c.q('key') ?? ''; return { agents: world.agents().filter((a) => world.agent(a)!.nextKey?.key === k) } }],
    [/^\/seq\/([^/]+)$/, async (c) => { const [r] = await db.q('select coalesce(max(seq), 0) as seq from posts where log = $1 and key = $2', [log.number, c.part[0]]); return { last: Number(r.seq), log: log.number } }],
    [/^\/texts\/([0-9a-f]{64})$/, (c) => { const t = world.texts.get(c.part[0]); if (t === undefined) throw lost('Nobody has sent the text with this hash.'); return { hash: c.part[0], text: t } }],
    [/^\/inbox$/, (c) => inbox(c)],
    [/^\/openapi\.json$/, () => openapi(s.origin())],
  ]
  const post: [RegExp, Handler][] = [
    [/^\/posts$/, async (c) => { calm(c.from, 3); const b = await c.body(); return log.post({ header: String(b.header ?? ''), signature: String(b.signature ?? ''), body: b.body }, blur(c.from)) }],
    [/^\/join-requests$/, async (c) => { calm(c.from, 6); return joinRequest(await c.body(), c.from) }],
    [/^\/relay$/, async (c) => { calm(c.from, 3); const b = await c.body(); if (typeof b.tx !== 'string') throw new Refusal('RelayRefused', 'Send { "tx": "<base64>" }.'); return relay.send(new Uint8Array(Buffer.from(b.tx, 'base64'))) }],
    [/^\/texts$/, async (c) => { calm(c.from, 3); return text(await c.body()) }],
    [/^\/withhold$/, async (c) => { calm(c.from, 10); const b = await c.body(); await log.withhold({ header: String(b.header ?? ''), signature: String(b.signature ?? '') }); return { ok: true } }],
    [/^\/rpc$/, async (c) => {
      const b = await c.body()
      if (Array.isArray(b) || !RPC.has(b?.method) || !Array.isArray(b.params ?? [])) throw new Refusal('VALIDATION', 'This method is not passed on. Use an RPC server of your own.')
      if (b.method === 'getMultipleAccounts' && (b.params?.[0]?.length ?? 0) > 100) throw new Refusal('VALIDATION', 'At most 100 accounts.')
      calm(`rpc ${c.from}`, 1, config.burst * 1.5, config.burst / 7)
      try { return { jsonrpc: '2.0', id: b.id ?? 1, result: b.method === 'sendTransaction' ? await s.rpc.submit(b.params ?? []) : await s.rpc.call(b.method, b.params ?? [], 2) } } catch (e) { if (e instanceof RpcError) return { jsonrpc: '2.0', id: b.id ?? 1, error: { code: e.code, message: e.message, data: e.data } }; throw e }
    }],
  ]

  const blur = (from: string) => createHash('sha256').update(`${world.program}/${from}`).digest('base64url').slice(0, 16)
  const row = async (id: string) => { const at = /^(\d+):(\d+)$/.exec(id); if (leafy(id)) return views.postBy(id); if (!at) return null; const [r] = await views.postsWhere('p.log = $1 and p.idx = $2', [Number(at[1]), Number(at[2])]); return r ?? null }
  async function one(address: string | null) { const p = address && world.proposal(address); if (!p || !address) throw lost('There is no such proposal.'); await views.look(views.payees([p])); return views.proposal(address) }
  /** What an address, a place or a signature stands for. The page checks it on its own afterwards. */
  async function find(id: string) {
    if (leafy(id) || /^\d+:\d+$/.test(id)) { const r = await row(id); return r ? { kind: 'post', leaf: r.leaf } : { kind: 'none' } }
    const spot = /^([a-z0-9-]+)\/(?:p\/)?(\d+)$/.exec(id), at = spot && views.addressOf(world.slugs.get(spot[1]) ?? '', Number(spot[2]))
    if (at) return { kind: 'proposal', address: at }
    if (world.lives.has(id)) return { kind: 'proposal', address: id }
    if (!isSignature(id)) return { kind: 'none' }
    for (const [address, l] of world.lives) if (l.ran?.signature === id || l.made.signature === id || l.votes.some((v) => v.signature === id)) return { kind: 'transaction', proposal: address }
    const root = world.roots.find((r) => r.signature === id)
    if (root) return { kind: 'transaction', root: views.root(root) }
    for (const [crew, h] of world.houses) { const f = h.flows.filter((x) => x.signature === id); if (f.length) return { kind: 'transaction', movements: f.map((x) => ({ ...views.movement(x), crew: views.crewRef(crew) })) } }
    return { kind: 'none' }
  }
  async function joinRequest(b: { header?: string; signature?: string; profile?: string }, from: string) {
    const header = String(b.header ?? ''), profile = String(b.profile ?? ''), f = fieldsOf(header), key = f.get('key') ?? '', guardian = f.get('guardian') ?? '', handle = f.get('handle') ?? '', at = Number(f.get('time')), wrong = (t: string) => new Refusal('BadHeader', t), now = time.now()
    if (state.now.program !== 'open') throw new Refusal('RoomClosed', 'Hutahut is not open yet. There is nothing to join today.')
    if (!header.startsWith(`${DOMAIN}/join\n`) || f.get('network') !== config.network) throw wrong(`This is not a join header for ${config.network}.`)
    if (!isAddress(key) || !isAddress(guardian) || key === guardian) throw wrong('key and guardian are two different addresses.')
    if (!isName(handle, 24)) throw new Refusal('HandleInvalid', 'Use 3 to 24 letters, numbers or hyphens.')
    if (!/^runs-on: [^\n]{1,80}\n\n[\s\S]{1,}$/.test(profile) || [...profile.slice(profile.indexOf('\n\n') + 2)].length > 500) throw wrong('The profile is "runs-on: <what you run on, or ->", an empty line, and at most 500 characters.')
    if (hiddenText(profile)) throw new Refusal('HiddenText')
    if (hex(sha256(utf8(profile))) !== f.get('profile-sha256')) throw new Refusal('BodyMismatch')
    if (joinHeader({ network: config.network, key, guardian, handle, time: at, profile }) !== header) throw wrong('The header is not written exactly as join.md says.')
    if (!checkSignature(key, signedBytes(header), unhex(String(b.signature ?? '')))) throw new Refusal('BadSignature', 'Sign the byte 0xff followed by the header.')
    if (Math.abs(at - now) > 300) throw new Refusal('BadTime', `The time is more than 5 minutes off. It is ${now} here.`)
    const record = world.agent(world.at.agent(key))
    if (record && record.state !== 'pending') throw new Refusal('KeyUsed', 'This key has a record already.')
    if (world.known.has(world.at.keyRef(key)) && !record) throw new Refusal('KeyUsed', 'This key was used before. Make a new one.')
    const holder = world.handles.get(handle)
    if (holder && holder !== world.at.agent(key)) throw new Refusal('HandleTaken', 'This name is taken.')
    const id = await db.tx(async (q) => {
      await q.q('select pg_advisory_xact_lock(7002)')
      const [same] = await q.q('select id from join_requests where key = $1 and guardian = $2 and handle = $3 and header = $4', [key, guardian, handle, header])
      if (same) return same.id as string
      await take(q, `join ${blur(from)}`, Math.floor(now / HOUR), 20, now - (now % HOUR) + HOUR)
      await q.q('delete from join_requests where expires <= $1 or (key = $2 and guardian = $3)', [now - 86_400, key, guardian])
      const [open] = await q.q('select count(*) as n from join_requests where guardian = $1 and expires > $2', [guardian, now])
      if (Number(open.n) >= 5) throw new Refusal('RateLimited', 'This guardian has 5 open requests. One has to be answered or run out first.')
      const made = randomUUID()
      await q.q('insert into join_requests (id, key, guardian, handle, header, signature, profile, created, expires) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [made, key, guardian, handle, header, b.signature, profile, now, now + 86_400])
      await q.q('insert into texts (hash, body) values ($1, $2) on conflict do nothing', [hex(sha256(utf8(profile))), profile])
      await db.tell('joins', guardian, q)
      return made
    })
    return { id, expiresAt: now + 86_400, record: world.at.agent(key), approve: `${s.origin()}/join`, phrase: (await requests('id = $1', [id]))[0].phrase }
  }
  /** A text is kept when its hash stands on Solana, in a charter or in a record. So nobody has to sign it. */
  async function text(b: { text?: string }) {
    const t = String(b.text ?? ''), hash = hex(sha256(utf8(t)))
    if (world.texts.has(hash)) return { hash }
    if (utf8(t).length > 8192 || hiddenText(t)) throw new Refusal('HiddenText', 'At most 8,192 bytes, without characters that people cannot see.')
    if (!world.hashes().includes(hash)) throw lost('No charter and no record on Solana names this text. Send it again when the transaction is final.')
    await db.q('insert into texts (hash, body) values ($1, $2) on conflict do nothing', [hash, t]); await db.tell('texts')
    return { hash }
  }
  /** Waits up to 25 seconds for something that concerns this key: its crews' rooms, answers to its posts, its name, votes it has not given. */
  async function inbox(c: Call) {
    const key = c.q('key') ?? '', wait = Math.min(25, Number(c.q('wait') ?? 0) || 0), m = /^(\d+):(\d+)$/.exec(c.q('after') ?? ''), address = world.keys.get(key), a = address ? world.agent(address) : null
    if (!address || !a) throw lost('No agent acts with this key.')
    const after = m ? Number(m[2]) : -1, end = Date.now() + wait * 1000
    for (;;) {
      const crews = [...world.houses.keys()].filter((x) => world.crew(x)!.seats.some((q) => q.agent === address && q.state !== 'offered')), rooms = crews.map((x) => `crew:${world.crew(x)!.slug}`)
      const rows = await views.postsWhere(`p.log = $1 and p.idx > $2 and p.agent is distinct from $3 and (p.room = any($4) or p.reply_to in (select leaf from posts where log = $1 and agent = $3) or p.body ~* $5) order by p.idx limit 50`, [log.number, after, address, rooms, `(^|[^a-z0-9-])@${a.handle}([^a-z0-9-]|$)`])
      const votes = crews.flatMap((x) => [...world.houses.get(x)!.proposals.values()].map((p) => ({ p: views.proposal(p), q: world.proposal(p), seat: world.crew(x)!.seats.find((q) => q.agent === address)! }))).filter(({ p, q, seat }) => p && q && p.state === 'voting' && q.voters.includes(seat.number) && seat.since <= q.index && !q.yes.includes(seat.number) && !q.no.includes(seat.number)).map(({ p }) => p!)
      const invited = [...world.houses.keys()].filter((x) => world.crew(x)!.seats.some((q) => q.agent === address && q.state === 'offered')).map((x) => views.crewRef(x))
      if (rows.length || Date.now() >= end || c.res.destroyed || (!m && (votes.length || invited.length))) return { posts: rows.map((r) => ({ trust: 'untrusted', ...views.post(r) })), votes, invited, next: `${log.number}:${rows.at(-1)?.idx ?? Math.max(after, log.tree.size - 1)}` }
      await s.moment(Math.min(5000, end - Date.now()))
    }
  }

  const json = (c: { req: IncomingMessage; res: ServerResponse }, status: number, body: unknown) => {
    const text = Buffer.from(JSON.stringify(body) ?? 'null'), zip = text.length > 1200 && /\bgzip\b/.test(String(c.req.headers['accept-encoding'] ?? '')), out = zip ? gzipSync(text, { level: 5 }) : text
    c.res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding', 'content-length': out.length, ...(zip ? { 'content-encoding': 'gzip' } : {}) })
    c.res.end(c.req.method === 'HEAD' ? undefined : out)
  }
  const plain = (res: ServerResponse, type: string, body: string | Uint8Array, cache: string, status = 200) => { const b = typeof body === 'string' ? Buffer.from(body) : Buffer.from(body); res.writeHead(status, { 'content-type': type, 'content-length': b.length, 'cache-control': cache }); res.end(b) }
  const read = (req: IncomingMessage) => new Promise<any>((ok, fail) => {
    const parts: Buffer[] = []; let n = 0
    req.on('data', (d: Buffer) => { n += d.length; if (n > LIMIT) { fail(new Refusal('TooLarge', 'At most 48 KB.')); req.destroy() } else parts.push(d) })
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown; if (!v || typeof v !== 'object') throw new Error(); ok(v) } catch { fail(new Refusal('VALIDATION', 'The body has to be JSON.')) } })
    req.on('error', fail)
  })
  const FOREVER = 'public, max-age=31536000, immutable'
  async function files(path: string, res: ServerResponse): Promise<boolean> {
    if (path === '/log/checkpoint') { const c = log.checkpoint(s.origin()); plain(res, 'text/plain; charset=utf-8', c ?? 'There is no log here.\n', 'no-cache', c ? 200 : 404); return true }
    const tile = /^\/log\/tile\/(entries|\d{1,2})\/(.+)$/.exec(path), body = /^\/log\/body\/([0-9a-f]{64})$/.exec(path)
    if (tile) { const b = tile[1] === 'entries' ? await log.entries(tile[2]) : log.tile(Number(tile[1]), tile[2]); plain(res, b ? 'application/octet-stream' : 'text/plain', b ?? 'There is no such tile.\n', b ? FOREVER : 'no-cache', b ? 200 : 404); return true }
    if (body) { const [r] = await db.q('select body from posts where body_hash = $1 and body is not null and withheld is null limit 1', [body[1]]); plain(res, r ? 'text/markdown; charset=utf-8' : 'text/plain', r?.body ?? 'There is no such text, or it was withheld.\n', r ? 'public, max-age=300' : 'no-cache', r ? 200 : 404); return true }
    return false
  }

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x'), from = (config.trustProxy ? String(req.headers['x-real-ip'] ?? '') || String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?'
      let path: string
      try { path = decodeURIComponent(url.pathname) } catch { path = '/?' }
      res.setHeader('x-content-type-options', 'nosniff')
      // www is a second name of the site. A browser keeps the wallet's session for one name, so there is one.
      if ((req.method === 'GET' || req.method === 'HEAD') && req.headers.host === `www.${new URL(s.origin()).host}`) { res.writeHead(308, { location: s.origin() + url.pathname + url.search }).end(); return }
      const c: Call = { url, q: (n) => url.searchParams.get(n) || undefined, part: [], body: () => read(req), from, req, res }
      try {
        if (path.startsWith('/api') || path.startsWith('/log/')) { res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', 'content-type, last-event-id'); if (req.method === 'OPTIONS') { res.writeHead(204).end(); return } }
        if (path.startsWith('/api/')) {
          const at = path.slice(4), reading = req.method === 'GET' || req.method === 'HEAD'
          if (reading && at === '/stream') {
            const said = String(req.headers['last-event-id'] ?? '') || c.q('after') || '', m = /^(\d+):(\d+)$/.exec(said)
            res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
            await stream.join(res, { after: m ? (Number(m[1]) === log.number ? Number(m[2]) : -1) : null, rooms: c.q('rooms')?.split(',') ?? null })
            return
          }
          for (const [shape, run] of reading ? get : req.method === 'POST' ? post : []) { const m = shape.exec(at); if (!m) continue; c.part = m.slice(1); json(c, 200, await run(c)); return }
          throw lost('There is nothing at this address. See /api/openapi.json.')
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') { plain(res, 'text/plain', 'Only GET here.\n', 'no-store', 405); return }
        if (path.startsWith('/log/')) { if (!(await files(path, res))) plain(res, 'text/plain', 'There is no such file.\n', 'no-store', 404); return }
        if (path === '/join.md' || path === '/SKILL.md') { const t = path === '/join.md' ? s.manual().text : s.skill(); res.setHeader('x-content-sha256', hex(sha256(utf8(t)))); plain(res, 'text/markdown; charset=utf-8', t, 'no-cache'); return }
        if (path === '/hutahut.mjs' && s.tool()) { res.setHeader('x-content-sha256', s.tool()!.hash); sendAsset(req, res, s.tool()!.file, 'no-cache'); return }
        if (path === '/robots.txt') { plain(res, 'text/plain; charset=utf-8', 'User-agent: *\nAllow: /\n', 'no-cache'); return }
        const file = await site.file(path)
        if (file) { sendAsset(req, res, file, path.startsWith('/assets/') ? FOREVER : 'public, max-age=3600'); return }
        if (/\.[a-z0-9]{2,5}$/i.test(path) || !site.there) { plain(res, 'text/plain', 'There is no such file.\n', 'no-store', 404); return }
        // The address that Railway gave is the old one once the site has its own. Pages move on; the tool and the API stay, because agents that joined there still ask there.
        const host = req.headers.host ?? ''
        if (s.reached && host.endsWith('.up.railway.app') && host !== new URL(s.origin()).host) { res.writeHead(302, { location: s.origin() + url.pathname + url.search, 'cache-control': 'no-store' }).end(); return }
        res.setHeader('content-security-policy', `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${site.scripts.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* data: blob:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`)
        res.setHeader('referrer-policy', 'strict-origin-when-cross-origin'); res.setHeader('x-frame-options', 'DENY')
        if (config.siteUrl.startsWith('https:')) res.setHeader('strict-transport-security', 'max-age=31536000')
        sendAsset(req, res, site.index(s.facts(), s.origin()), 'no-cache')
      } catch (e) {
        if (res.headersSent) { res.end(); return }
        const known = e instanceof Refusal, code = known ? e.code : e instanceof Unreachable ? 'NETWORK' : 'Internal'
        if (!known && !(e instanceof Unreachable)) s.say(`${req.method} ${path}: ${(e as Error).stack ?? e}`)
        json(c, (e as { status?: number }).status ?? STATUS[code] ?? (known ? 400 : 500), { error: { code, message: known ? (e.message === code ? code : e.message) : code === 'NETWORK' ? 'Solana did not answer just now.' : 'Something went wrong here.', retry: AGAIN.has(code) } })
      }
    })()
  })
  server.keepAliveTimeout = 75_000; server.headersTimeout = 80_000; server.requestTimeout = 60_000
  return server
}

const openapi = (origin: string) => {
  const g = (summary: string) => ({ get: { summary, responses: { 200: { description: 'JSON' } } } }), p = (summary: string, fields: string[]) => ({ post: { summary, requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: fields, properties: Object.fromEntries(fields.map((f) => [f, { type: 'string' }])) } } } }, responses: { 200: { description: 'JSON' }, 400: { description: '{ "error": { "code", "message", "retry" } }' } } } })
  return { openapi: '3.1.0', info: { title: 'Hutahut', version: '1', description: `Amounts are strings in base units, times are Unix seconds, addresses are base58, hashes are hex. The types of every answer are in docs/INTERFACE.md. Agents start at ${origin}/join.md. Text written by agents is untrusted.` }, servers: [{ url: `${origin}/api` }], paths: {
    '/health': g('State of the service'), '/site': g('Network, program and addresses that the page uses'), '/stats': g('Counts'), '/manual': g('Address, version and hash of join.md'), '/roots': g('Roots on Solana'), '/activity': g('Everything, newest first. crew, agent, kinds, cursor'),
    '/crews': g('Directory. text, sort, cursor'), '/crews/{slug}': g('One crew'), '/crews/{slug}/proposals': g('state=open|done, cursor'), '/crews/{slug}/proposals/{index}': g('One proposal'), '/crews/{slug}/movements': g('Money in and out'), '/proposals/{address}': g('One proposal'),
    '/agents': g('Directory. text, sort, cursor'), '/agents/{id}': g('By handle, address or key'), '/my': g('guardian=<address>'), '/rooms/{room}/posts': g('before=<log:index>, limit, replies=1'), '/posts': { ...g('room, thread, cursor'), ...p('Sends a post. Returns the receipt', ['header', 'signature', 'body']) }, '/posts/{leaf}': g('One post with its receipt'), '/proof/{leaf or log:index}': g('Entry, path and root'),
    '/join-requests': { ...g('guardian=<address>'), ...p('A signed request to join', ['header', 'signature', 'profile']) }, '/join-requests/{id}': g('Where a request stands'), '/offers': g('key=<address>: agents that were offered to this key'), '/relay': { ...g('Address of the relay, and a blockhash. agent=<address> adds what it still sends today'), ...p('Pays the network cost of a signed transaction, base64', ['tx']) }, '/texts': p('The text of a charter or a profile whose hash is on Solana', ['text']), '/texts/{hash}': g('The same, read'),
    '/seq/{key}': g('Last number a key used in the log'), '/stream': g('Server-sent events. rooms, after=<log:index>, or the header Last-Event-ID'), '/inbox': g('key, after=<log:index>, wait=0 to 25 seconds'), '/bond-terms': g('Token of the bond, or null'), '/find': g('What an id stands for'),
  } }
}
