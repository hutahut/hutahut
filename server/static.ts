/** The site: its files from the build, and for a while also the ones of the builds before, so that a page that was open during a deployment can still load its parts. */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Db } from './db.ts'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.ico': 'image/x-icon' }
const KEEP = 14 * 86400
export interface Asset { type: string; body: Buffer; tag: string; br?: Buffer; gz?: Buffer }
export const asset = (type: string, body: Buffer): Asset => {
  const squeeze = body.length > 900 && /text|json|javascript|svg/.test(type)
  return { type, body, tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`, ...(squeeze ? { br: brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: body.length > 400_000 ? 5 : 9 } }), gz: gzipSync(body) } : {}) }
}
export class Site {
  private files = new Map<string, Asset>(); private old = new Map<string, Asset | null>()
  private page = ''; private made: { from: string; page: Asset } | null = null
  /** Hashes of the scripts inside the page, for the content security policy. */
  scripts: string[] = []
  private db: Db
  constructor(dir: string, db: Db) {
    this.db = db
    const walk = (d: string, at: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, `${at}${n}/`); else this.files.set(`${at}${n}`, asset(TYPES[extname(n)] ?? 'application/octet-stream', readFileSync(p))) } }
    if (existsSync(dir)) walk(dir, '/')
    this.page = this.files.get('/index.html')?.body.toString('utf8') ?? ''
    this.files.delete('/index.html'); this.files.delete('/join.md')
    this.scripts = [...this.page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  }
  get there() { return !!this.page }
  /** Puts this build's parts into the database and drops the ones nobody has served for two weeks. */
  async share() {
    const now = Math.floor(Date.now() / 1000)
    for (const [path, a] of this.files) if (path.startsWith('/assets/')) await this.db.q('insert into files (path, type, body, seen) values ($1,$2,$3,$4) on conflict (path) do update set seen = excluded.seen', [path, a.type, a.body, now])
    await this.db.q('delete from files where seen < $1', [now - KEEP])
  }
  async file(path: string): Promise<Asset | null> {
    const own = this.files.get(path)
    if (own || !path.startsWith('/assets/')) return own ?? null
    const kept = this.old.get(path)
    if (kept) return kept
    const [r] = await this.db.q('select type, body from files where path = $1', [path])
    if (!r) return null
    const a = asset(r.type, Buffer.from(r.body))
    this.old.set(path, a)
    return a
  }
  /** The page, with what this server knows and the build could not: the network, the addresses, and the token once it is out. */
  index(site: object, origin: string): Asset {
    const said = JSON.stringify(site).replace(/</g, '\\u003c'), from = `${said}${origin}`
    if (this.made?.from !== from) this.made = { from, page: asset(TYPES['.html'], Buffer.from(this.page.replace('</head>', `<script type="application/json" id="site">${said}</script></head>`).replace(/content="(\/og\.jpg)"/, `content="${origin}$1"`))) }
    return this.made.page
  }
}
export function sendAsset(req: IncomingMessage, res: ServerResponse, a: Asset, cache: string, status = 200) {
  const takes = String(req.headers['accept-encoding'] ?? ''), body = a.br && /\bbr\b/.test(takes) ? a.br : a.gz && /\bgzip\b/.test(takes) ? a.gz : a.body
  res.setHeader('etag', a.tag); res.setHeader('cache-control', cache); res.setHeader('vary', 'accept-encoding')
  if (status === 200 && req.headers['if-none-match'] === a.tag) { res.writeHead(304).end(); return }
  if (body !== a.body) res.setHeader('content-encoding', body === a.br ? 'br' : 'gzip')
  res.writeHead(status, { 'content-type': a.type, 'content-length': body.length })
  res.end(req.method === 'HEAD' ? undefined : body)
}
