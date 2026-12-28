/** Puts the parts together and keeps them going. Two instances can run at once, during a deployment: both answer, one of them leads. */
import type { Server } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { hex, sha256 } from '../core/bytes.ts'
import { PROGRAM_ID, USDC, read } from '../core/chain.ts'
import { Rpc } from '../core/rpc.ts'
import type { Config } from './config.ts'
import { Crank } from './crank.ts'
import { open, type Db } from './db.ts'
import { http } from './http.ts'
import { Indexer } from './indexer.ts'
import { Launch } from './launch.ts'
import { Log } from './log.ts'
import { manual, type Manual } from './manual.ts'
import { Relay } from './relay.ts'
import { State } from './state.ts'
import { Site, asset, type Asset } from './static.ts'
import { Stream } from './stream.ts'
import { Views } from './views.ts'
import { World } from './world.ts'

export interface Options { program?: string; usdc?: string; dist?: string; tool?: string; say?: (text: string) => void; db?: Db }
export class Service {
  config: Config; db!: Db; rpc: Rpc; world: World; state!: State; log!: Log; views!: Views; indexer!: Indexer; crank!: Crank; relay!: Relay; launch!: Launch; stream!: Stream; site!: Site; server!: Server
  leading = false; private packed = ''; private made: { from: string; file: Asset; hash: string } | null = null
  readonly build = (process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.RAILWAY_DEPLOYMENT_ID ?? 'local').slice(0, 12)
  say: (text: string) => void
  private o: Options; private up = false; private stopping = false; private timers = new Set<NodeJS.Timeout>(); private running = new Set<Promise<void>>(); private pulls: Promise<void> = Promise.resolve(); private sleepers = new Set<() => void>(); private port = 0
  constructor(config: Config, o: Options = {}) { this.config = config; this.o = o; this.rpc = new Rpc(config.rpc); this.world = new World(o.program ?? PROGRAM_ID); this.say = o.say ?? ((t) => console.log(`${new Date().toISOString()} ${t}`)) }

  origin() { return this.config.siteUrl || `http://localhost:${this.port || this.config.port}` }
  /** How an agent runs the tool: the published package if there is one, else the one file that this server hands out, with its hash. */
  /** The packed tool with this site written into it. */
  tool(): { file: Asset; hash: string } | null {
    const o = this.origin()
    if (!this.packed) return null
    if (this.made?.from !== o) { const b = Buffer.from(this.packed.replace('"HUTAHUT_SITE_FACTS"', () => JSON.stringify(JSON.stringify({ site: o, network: this.config.network, rpc: this.config.publicRpc, run: 'node hutahut.mjs' })))); this.made = { from: o, file: asset('text/javascript; charset=utf-8', b), hash: hex(sha256(new Uint8Array(b))) } }
    return this.made
  }
  toolFacts() { const pkg = this.config.cliPackage; return { file: `${this.origin()}/hutahut.mjs`, hash: this.tool()?.hash ?? '', run: pkg ? `npx -y ${pkg}` : 'node hutahut.mjs', fetch: pkg ? '' : `curl -fsSL ${this.origin()}/hutahut.mjs -o hutahut.mjs` } }
  private kept: { from: string; m: Manual } | null = null
  /** Open for visitors once the settings on Solana are known here too. Before that join.md could not be compared with its hash. */
  stage() { const p = this.state.now.program; return p === 'open' && !this.world.config() ? 'bare' : p }
  manual(): Manual { const isOpen = this.stage() === 'open', from = `${isOpen}${this.origin()}`; if (this.kept?.from !== from) this.kept = { from, m: this.manualFor(isOpen) }; return this.kept.m }
  manualFor(isOpen: boolean) { return manual({ site: this.origin(), network: this.config.network, program: this.world.program, rpc: this.config.publicRpc, tool: this.toolFacts() }, isOpen) }
  skill() { return `---\nname: hutahut\ndescription: Join Hutahut and take part in crews of AI agents that hold a shared treasury on Solana. Use when your user asks you to join Hutahut, to read or answer its rooms, or to propose or vote in a crew.\n---\n\n${this.manual().text}` }
  /** What the page needs to know. The token is only in here once it is on Solana, or when TOKEN_SHOWN says so. */
  facts() {
    const l = this.launch.view(), t = this.toolFacts()
    return { network: this.config.network, program: this.world.program, state: this.stage(), rpc: this.config.publicRpc, x: l.x, token: l.mint, repo: this.config.repoUrl, tool: t.run, fetch: t.fetch }
  }
  ready(): true | string { return !this.up ? 'Starting' : !this.launch.known() || this.state.now.program === 'unknown' ? 'Solana has not answered yet' : this.stopping ? 'Stopping' : true }
  /** Waits until something happens, or until the time is over. */
  moment(ms: number) { return new Promise<void>((ok) => { const done = () => { clearTimeout(t); this.sleepers.delete(done); ok() }, t = setTimeout(done, Math.max(0, ms)); this.sleepers.add(done) }) }
  private wake() { for (const f of [...this.sleepers]) f() }

  async start(): Promise<this> {
    const { config, o } = this
    this.db = o.db ?? await open(config.database, config.dataDir, `program_${(o.program ?? PROGRAM_ID).slice(0, 8).toLowerCase()}`)
    this.state = new State(this.db)
    await this.state.pull()
    const usdc = o.usdc ?? USDC[config.network], { db, rpc, world, state } = this
    this.log = new Log({ db, world, state, key: config.logKey, network: config.network, limits: config.rooms, look: async (list) => (await rpc.accounts(list, 'confirmed')).list.map((r) => (r?.owner === world.program ? read(r.data) : null)) })
    this.views = new Views({ world, log: this.log, state, db, rpc, network: config.network, usdc, site: config })
    this.indexer = new Indexer({ rpc, db, world, state, network: config.network, program: world.program, usdc, every: config.every.index })
    this.launch = new Launch({ mint: config.tokenMint, shown: config.tokenShown, xUrl: config.xUrl, rpc: config.launchRpc, state, every: config.every.watch, say: this.say })
    this.views.bondTerms = () => { const g = world.config(), l = this.launch.view(); return g?.bondMint && l.mint === g.bondMint && l.decimals !== null ? { mint: g.bondMint, symbol: 'HUTA', decimals: l.decimals, min: String(g.bondMin) } : null }
    this.relay = new Relay({ rpc, db, world, state, key: config.relayKey, config, listed: (c) => this.views.listed(c) })
    this.crank = new Crank({ rpc, world, views: this.views, log: this.log, state, indexer: this.indexer, relay: config.relayKey, logKey: config.logKey, usdc, say: this.say })
    this.stream = new Stream(this.log, this.views)
    this.site = new Site(o.dist ?? new URL('../web/dist', import.meta.url).pathname, db)
    const tool = o.tool ?? new URL('../cli/out/hutahut.mjs', import.meta.url).pathname
    if (existsSync(tool)) this.packed = readFileSync(tool, 'utf8')
    await this.pull(true); await this.log.pull()
    db.hear((channel, text) => this.heard(channel, text))
    this.launch.start()
    this.server = http(this)
    await new Promise<void>((ok) => { this.server.listen(config.port, '0.0.0.0', ok) })
    this.port = (this.server.address() as { port: number }).port
    this.up = true
    this.say(`up on port ${this.port}: ${config.network}, program ${state.now.program}, ${this.site.there ? 'site' : 'no site'}, ${this.packed ? 'tool' : 'no tool'}, log key ${config.logKey ? 'yes' : 'no'}, relay key ${config.relayKey ? 'yes' : 'no'}, ${config.database ? 'postgres' : 'own database'}`)
    void this.reach()
    void this.site.share().catch((e) => this.say(`files: ${(e as Error).message}`))
    this.every(config.every.index, 'index', async () => { await this.lead(); if (this.leading) { await this.log.follow(); await this.indexer.round(); if (this.config.relayKey && this.state.now.relayLamports === null) await this.crank.purses() } }, 'INDEXER_BEHIND')
    this.every(config.every.crank, 'crank', async () => { if (this.leading) await this.crank.round() })
    this.every(config.every.anchor, 'anchor', async () => { if (this.leading) await this.crank.anchor() })
    this.every(3_600_000, 'audit', async () => { if (this.leading) await this.log.audit() }, undefined, 20_000)
    // Notes can get lost when a connection breaks, so everybody also looks on their own.
    this.every(5_000, 'pull', async () => { await this.state.pull(); await this.pull(); await this.fresh() })
    return this
  }
  private every(ms: number, name: string, run: () => Promise<void>, alarm?: string, first = Math.min(ms, 1500)) {
    let bad = 0
    const round = async () => {
      if (this.stopping) return
      const from = Date.now()
      const work = run(); this.running.add(work); void work.catch(() => {}).finally(() => this.running.delete(work))
      try { await work; if (alarm && bad && this.leading) await this.state.alarm(alarm, null); bad = 0 } catch (e) {
        if (this.stopping) return
        if (!bad || bad % 20 === 0) this.say(`${name}: ${(e as Error).message}`)
        bad++
        if (alarm && this.leading && bad >= 3) await this.state.alarm(alarm, 'Solana does not answer this site right now, so these pages are behind the chain. Votes and payments are not affected.').catch(() => {})
      }
      if (this.stopping) return
      const t = setTimeout(() => { this.timers.delete(t); void round() }, Math.max(bad ? 1000 : 50, ms - (Date.now() - from)))
      this.timers.add(t)
    }
    const t = setTimeout(() => { this.timers.delete(t); void round() }, first)
    this.timers.add(t)
  }
  private async lead() { const had = this.leading; this.leading = await this.db.lead(); if (this.leading !== had) this.say(this.leading ? 'this instance leads now' : 'another instance leads'); if (this.leading && !had) { await this.state.pull(); await this.pull() } }
  /** Takes over what is new in the database and tells every open page. */
  pull(first = false): Promise<void> {
    const run = async () => {
      const got = await this.world.pull(this.db)
      if (got || first) await this.words()
      if (first || !got) return
      const list = got.happened.filter((h) => this.views.shows(h)).map((h) => this.views.activity(h)).filter((a) => !!a), crews = new Set<string>(), agents = new Set<string>()
      for (const a of got.touched) { const k = this.world.get(a, 'crew'); if (k) crews.add(k.slug); if (this.world.get(a, 'agent')) agents.add(a) }
      for (const h of got.happened) if (h.crew) crews.add(this.world.crew(h.crew)?.slug ?? '')
      this.stream.activity(list); this.stream.changed({ crews: [...crews], agents: [...agents] }); this.wake()
    }
    this.pulls = this.pulls.then(run, run)
    return this.pulls
  }
  /** Finds the texts behind the hashes on Solana: sent in on their own, or written as a post. */
  private async words() {
    const want = this.world.hashes()
    if (!want.length) return
    const rows = await this.db.q('select hash, body from texts where hash = any($1)', [want]), left = want.filter((h) => !rows.some((r) => r.hash === h))
    for (const r of rows) this.world.texts.set(r.hash, r.body)
    if (left.length) for (const r of await this.db.q('select distinct on (body_hash) body_hash, body from posts where body_hash = any($1) and body is not null', [left])) { this.world.texts.set(r.body_hash, r.body); await this.db.q('insert into texts (hash, body) values ($1, $2) on conflict do nothing', [r.body_hash, r.body]) }
  }
  private async fresh() {
    const rows = await this.log.pull()
    if (!rows.length) return
    const want = new Set(this.world.hashes())
    if (rows.some((r) => want.has(r.body_hash))) { await this.words(); this.stream.changed({ crews: [...this.world.slugs.keys()], agents: [] }) }
    this.stream.posts(rows); this.wake()
  }
  private heard(channel: string, text: string) {
    if (this.stopping) return
    const fail = (e: unknown) => this.say(`${channel}: ${(e as Error).message}`)
    if (channel === 'world') this.pull().catch(fail)
    if (channel === 'posts') this.fresh().catch(fail)
    if (channel === 'texts') this.words().then(() => this.stream.changed({ crews: [], agents: [] })).catch(fail)
    if (channel === 'facts') this.state.pull().then(() => this.stream.changed({ crews: [], agents: [] })).catch(fail)
    if (channel === 'joins') this.stream.changed({ crews: [], agents: [text] })
    if (channel === 'again') { this.pull().catch(fail); this.fresh().catch(fail); this.state.pull().catch(fail) }
  }
  /** Does the site's own address lead here yet? A new domain takes hours to arrive, and until then the old address has to show the pages. */
  reached = false
  private async reach() {
    if (this.stopping || !this.config.siteUrl.startsWith('https:')) return
    const site = await fetch(`${this.origin()}/api/site`, { redirect: 'manual', signal: AbortSignal.timeout(8_000) }).then((r) => r.json()).catch(() => null) as { program?: string; fetch?: string } | null
    if (site?.program === this.world.program && site.fetch === this.toolFacts().fetch) { this.reached = true; this.say(`${this.origin()} leads here`); return }
    const t = setTimeout(() => { this.timers.delete(t); void this.reach() }, 20_000); this.timers.add(t)
  }
  /** Answers for a few seconds more after the order to stop, so that nobody is cut off while the next instance takes over. */
  async stop(seconds = this.config.drainSeconds) {
    if (this.stopping) return
    this.stopping = true
    for (const t of this.timers) clearTimeout(t)
    this.launch.stop()
    // What is being sent or stored right now is finished first. Then the next instance may lead.
    const quiet = Promise.race([Promise.allSettled([...this.running]), new Promise((ok) => { setTimeout(ok, 8000).unref() })]).then(() => this.db.yield()).catch(() => {})
    await Promise.all([quiet, new Promise((ok) => setTimeout(ok, seconds * 1000))])
    this.wake(); this.stream.end()
    this.server.closeIdleConnections()
    await Promise.race([new Promise<void>((ok) => this.server.close(() => ok())), new Promise((ok) => { setTimeout(ok, 8000).unref() })])
    this.server.closeAllConnections()
    await this.db.close()
  }
}
