/** A door to a public RPC server, on this computer only. Public servers count new connections and requests, and refuse whoever is too fast. Everything that goes through here
 *  shares one connection that stays open, keeps a small distance, and waits as long as the server asks for. So an upload of a hundred transactions arrives. */
import http from 'node:http'
import http2 from 'node:http2'
import https from 'node:https'

export interface Door { url: string; asked: () => { sent: number; waited: number }; stop: () => void }
export async function calm(url: string, o: { port?: number; gap?: number; patience?: number } = {}): Promise<Door> {
  const to = new URL(url), kind = to.protocol === 'https:' ? https : http, agent = new kind.Agent({ keepAlive: true, maxSockets: 1 }), patience = o.patience ?? 25_000
  const least = o.gap ?? 40
  let gap = least, rest = 0, next = 0, sent = 0, waited = 0
  interface Said { status: number; body: Buffer; retry: number }
  const headers = (body: Buffer) => ({ 'content-type': 'application/json', 'content-length': body.length })
  /** One connection for everything, with HTTP/2. A server without it gets one request after the other. */
  let line: http2.ClientHttp2Session | null = null, old = to.protocol !== 'https:'
  const many = (body: Buffer) => new Promise<Said>((ok, fail) => {
    if (!line || line.closed || line.destroyed) { const l = http2.connect(to.origin); line = l; l.on('error', (e: NodeJS.ErrnoException) => { if (l.alpnProtocol !== 'h2' && /ALPN|NO_APPLICATION_PROTOCOL|HTTP2/.test(`${e.code} ${e.message}`)) old = true }); l.on('close', () => { if (line === l) line = null }); l.on('goaway', () => { if (line === l) line = null }) }
    const q = line.request({ ':method': 'POST', ':path': to.pathname + to.search, ...headers(body) }), parts: Buffer[] = []
    let status = 0, retry = 1
    q.setTimeout(15_000, () => q.close(http2.constants.NGHTTP2_CANCEL)); q.on('error', fail); q.on('response', (h) => { status = Number(h[':status']); retry = Number(h['retry-after']) || 1 }); q.on('data', (d: Buffer) => parts.push(d)); q.on('close', () => (status ? ok({ status, body: Buffer.concat(parts), retry }) : fail(new Error('No answer')))); q.end(body)
  })
  const single = (body: Buffer) => new Promise<Said>((ok, fail) => {
    const q = kind.request(to, { method: 'POST', agent, timeout: 15_000, headers: headers(body) }, (r) => { const parts: Buffer[] = []; r.on('data', (d: Buffer) => parts.push(d)); r.on('error', fail); r.on('end', () => ok({ status: r.statusCode ?? 502, body: Buffer.concat(parts), retry: Number(r.headers['retry-after']) || 1 })) })
    q.on('timeout', () => q.destroy(new Error('No answer in time'))); q.on('error', fail); q.end(body)
  })
  const ask = (body: Buffer) => (old ? single(body) : many(body))
  const answer = async (body: Buffer, gone: () => boolean): Promise<{ status: number; body: Buffer; wait?: number }> => {
    const end = Date.now() + patience
    for (;;) {
      const at = Math.max(Date.now(), rest, next)
      if (at > end) return { status: 429, wait: Math.ceil((at - Date.now()) / 1000), body: Buffer.from('{"jsonrpc":"2.0","id":1,"error":{"code":429,"message":"The RPC server is busy"}}') }
      next = at + gap
      if (at > Date.now()) await new Promise((ok) => setTimeout(ok, at - Date.now()))
      if (gone()) return { status: 499, body: Buffer.alloc(0) } // nobody waits for this answer any more
      sent++
      const r = await ask(body).catch(() => null)
      if (r && r.status !== 429) { gap = Math.max(least, gap * 0.97); return r }
      waited++; gap = Math.min(1_500, Math.max(100, gap) * 1.5); rest = Math.max(rest, Date.now() + Math.min(10, r?.retry ?? 1) * 1000)
    }
  }
  const server = http.createServer((q, s) => { const parts: Buffer[] = []; q.on('data', (d: Buffer) => parts.push(d)); q.on('end', () => void answer(Buffer.concat(parts), () => s.destroyed).then((r) => { if (r.wait) s.setHeader('retry-after', r.wait); s.writeHead(r.status, { 'content-type': 'application/json' }); s.end(r.body) })) })
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(o.port ?? 0, '127.0.0.1', ok) }); server.unref()
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, asked: () => ({ sent, waited }), stop: () => { server.close(); server.closeAllConnections(); agent.destroy(); line?.destroy() } }
}
