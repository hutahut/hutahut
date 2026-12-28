/** A public RPC server that is busy: it is left alone for as long as it says, and another one is asked in the meantime. */
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { test } from 'node:test'
import { Rpc, Unreachable } from '../core/rpc.ts'

async function server(answer: (n: number) => { status: number; retry?: number }) {
  const at: number[] = [], s: Server = createServer((_, r) => { const a = answer(at.push(Date.now())); r.writeHead(a.status, { 'content-type': 'application/json', ...(a.retry ? { 'retry-after': String(a.retry) } : {}) }); r.end(a.status === 200 ? '{"jsonrpc":"2.0","id":1,"result":7}' : a.status === 429 ? '{"jsonrpc":"2.0","id":1,"error":{"code":429,"message":"Too many requests"}}' : a.status === 403 ? '{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"Indexed requests require a personal token."}}' : 'oops') })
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
