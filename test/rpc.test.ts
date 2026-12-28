/** A public RPC server that is busy: it is left alone for as long as it says, and another one is asked in the meantime. */
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { test } from 'node:test'
import { Rpc, RpcError, Unreachable } from '../core/rpc.ts'

async function server(answer: (n: number, method: string) => { status: number; retry?: number; error?: number }) {
  const at: number[] = [], s: Server = createServer(async (q, r) => {
    let body = ''; for await (const d of q) body += d
    const a = answer(at.push(Date.now()), JSON.parse(body).method), code = a.error ?? (a.status === 429 || a.status === 403 ? a.status : 0)
    r.writeHead(a.status, { 'content-type': 'application/json', ...(a.retry ? { 'retry-after': String(a.retry) } : {}) }); r.end(code ? JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code, message: 'No' } }) : a.status === 200 ? '{"jsonrpc":"2.0","id":1,"result":7}' : 'broken')
  })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  return { at, url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, stop: () => s.close() }
}
test('one server that is busy is asked again after the time it named, not sooner', async () => {
  const s = await server((n) => (n < 3 ? { status: 429, retry: 1 } : { status: 200 }))
  try { assert.equal(await new Rpc(s.url).call('getSlot'), 7); assert.equal(s.at.length, 3); for (const i of [1, 2]) assert.ok(s.at[i] - s.at[i - 1] >= 950, `${s.at[i] - s.at[i - 1]} ms`) } finally { s.stop() }
})
test('with two servers the other one answers at once, and the busy one is left alone', async () => {
  const a = await server(() => ({ status: 429, retry: 10 })), b = await server(() => ({ status: 200 })), from = Date.now()
  try { const rpc = new Rpc([a.url, b.url]); for (let i = 0; i < 5; i++) assert.equal(await rpc.call('getSlot'), 7); assert.equal(a.at.length, 1); assert.equal(b.at.length, 5); assert.ok(Date.now() - from < 900) } finally { a.stop(); b.stop() }
})
test('a server that does not take a method passes the question on to the next one', async () => {
  const a = await server(() => ({ status: 403 })), b = await server(() => ({ status: 200 }))
  try { assert.equal(await new Rpc([a.url, b.url]).call('getProgramAccounts'), 7); assert.equal(a.at.length, 1); assert.equal(b.at.length, 1) } finally { a.stop(); b.stop() }
})
test('a server that fails without a reason is given up after three tries', async () => {
  const s = await server(() => ({ status: 500 }))
  try { await assert.rejects(new Rpc(s.url).call('getSlot'), Unreachable); assert.equal(s.at.length, 3) } finally { s.stop() }
})
test('a server that does not offer a method is passed over for that method only', async () => {
  for (const code of [-32601, -32602, -32603]) {
    const a = await server((_, method) => (method === 'getProgramAccounts' ? { status: 200, error: code } : { status: 200 })), b = await server(() => ({ status: 200 }))
    try {
      const rpc = new Rpc([a.url, b.url])
      assert.equal(await rpc.call('getProgramAccounts'), 7); assert.equal(await rpc.call('getSlot'), 7); assert.equal(await rpc.call('getSlot'), 7)
      assert.equal(a.at.length, 3); assert.equal(b.at.length, 1, 'everything else stays with the first one')
    } finally { a.stop(); b.stop() }
  }
  const a = await server(() => ({ status: 200, error: -32602 })), b = await server(() => ({ status: 200, error: -32602 }))
  try { await assert.rejects(new Rpc([a.url, b.url]).call('getTransaction'), (e: any) => e instanceof RpcError && e.code === -32602); assert.equal(a.at.length + b.at.length, 2) } finally { a.stop(); b.stop() }
})
test('what the program refuses is an answer, and no other server is asked', async () => {
  const a = await server(() => ({ status: 200, error: -32002 })), b = await server(() => ({ status: 200 }))
  try { await assert.rejects(new Rpc([a.url, b.url]).call('sendTransaction'), RpcError); assert.equal(b.at.length, 0) } finally { a.stop(); b.stop() }
})
test('after a failure the other server goes first for a while, and then the first one again', async (t) => {
  const a = await server((n) => ({ status: n === 1 ? 500 : 200 })), b = await server(() => ({ status: 200 })), real = Date.now
  let ahead = 0
  t.mock.method(Date, 'now', () => real() + ahead)
  try {
    const rpc = new Rpc([a.url, b.url])
    await rpc.call('getSlot'); await rpc.call('getSlot'); assert.deepEqual([a.at.length, b.at.length], [1, 2])
    ahead = 6_000; await rpc.call('getSlot'); await rpc.call('getSlot'); assert.deepEqual([a.at.length, b.at.length], [3, 2])
  } finally { a.stop(); b.stop() }
})
test('when all of them fail it says so, and does not wait for minutes', async () => {
  const a = await server(() => ({ status: 500 })), b = await server(() => ({ status: 500 })), from = Date.now()
  try { const rpc = new Rpc([a.url, b.url]); for (let i = 0; i < 2; i++) await assert.rejects(rpc.call('getSlot'), Unreachable); assert.ok(Date.now() - from < 5_000); assert.ok(a.at.length && b.at.length) } finally { a.stop(); b.stop() }
})
