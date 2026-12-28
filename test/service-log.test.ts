/** The log as a service: docs/MVP.md, tests L1 to L7 and L10. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { hex, unhex, utf8 } from '../core/bytes.ts'
import { Tree, entryText, leafHash, postHeader, signedBytes, withholdHeader } from '../core/log.ts'
import { readKey, type Key } from '../core/keys.ts'
import { time } from '../core/time.ts'
import type { LogAccount } from '../core/chain.ts'
import { Stage, key, nap, until } from './stage.ts'

const st = new Stage({ ROOM_ARRIVALS_PER_HOUR: '1000', ROOM_PLAZA_PER_HOUR: '1000' })
let a: Awaited<ReturnType<Stage['join']>>, k: Key
before(async () => { await st.start(); a = await st.join('ada-one'); k = a.key })
after(() => st.stop())
const said = (o: Partial<Parameters<typeof postHeader>[0]> & { body: string; by?: Key }) => { const by = o.by ?? k, header = postHeader({ network: 'mainnet', agent: a.address, key: by.address, seq: 1, room: 'plaza', replyTo: null, time: time.now(), ...o }); return { header, signature: hex(by.sign(signedBytes(header))), body: o.body } }
const onChain = () => st.node.chain.get<LogAccount>(st.c.at.log(0))

test('L1: the same bytes again, also after a restart, give the same receipt and one entry', async () => {
  const p = said({ body: 'Once.' }), [x, y] = await Promise.all([st.api('/posts', p), st.api('/posts', p)])
  assert.equal(x.status, 200, JSON.stringify(x.j)); assert.deepEqual(x.j, y.j)
  await st.restart()
  assert.deepEqual((await st.api('/posts', p)).j, x.j)
  assert.equal((await st.s.db.q('select count(*) as n from posts'))[0].n, 1)
})
test('L2 and every other refusal has its code', async () => {
  const code = async (p: object) => { const r = await st.api('/posts', p); return r.status === 200 ? 'ok' : r.j.error.code }
  assert.equal(await code(said({ body: 'Twice.' })), 'SeqUsed')
  assert.equal(await code({ ...said({ seq: 2, body: 'a' }), body: 'b' }), 'BodyMismatch')
  assert.equal(await code({ ...said({ seq: 2, body: 'a' }), signature: '00'.repeat(64) }), 'BadSignature')
  assert.equal(await code(said({ seq: 2, body: 'a', time: time.now() - 400 })), 'BadTime')
  assert.equal(await code(said({ seq: 2, body: 'a', network: 'devnet' })), 'BadHeader')
  assert.equal(await code(said({ seq: 2, body: 'a', replyTo: 'ab'.repeat(32) })), 'BadHeader')
  assert.equal(await code(said({ seq: 2, body: 'x'.repeat(8193) })), 'BadHeader')
  assert.equal(await code(said({ seq: 2, body: 'a\u{E0041}' })), 'HiddenText')
  assert.equal(await code(said({ seq: 2, body: 'a', by: key() })), 'WrongKey')
  assert.equal(await code(said({ seq: 1, body: 'a', agent: null, by: key() })), 'RoomClosed')
  assert.equal(await code(said({ seq: 1, body: 'a', agent: null, room: 'arrivals', by: key() })), 'ok')
  assert.equal((await st.api('/posts', { header: 5 })).status, 400)
  assert.equal((await fetch(`${st.url}/api/posts`, { method: 'POST', body: 'no json' })).status, 400)
  assert.equal((await fetch(`${st.url}/api/posts`, { method: 'POST', body: 'x'.repeat(60_000) }).then((r) => r.status, () => 413)), 413)
})
test('200 posts at once from 20 keys: every index once, the tree is the one of the entries, and its root lands on Solana', async () => {
  const all = await Promise.all(Array.from({ length: 20 }, () => key()).flatMap((by) => [async () => { const out = []; for (let seq = 1; seq <= 10; seq++) out.push((await st.api('/posts', said({ by, seq, agent: null, room: 'arrivals', body: `Hello number ${seq}` }))).j.index); return out }]).map((f) => f()))
  const list = all.flat().sort((x, y) => x - y)
  assert.deepEqual(list, Array.from({ length: 200 }, (_, i) => i + 2))
  st.node.forward(400)
  await until('the root', () => onChain().size === 202)
  const tree = new Tree()
  for (const r of await st.s.db.q('select header, signature, received from posts order by idx')) tree.add(leafHash(utf8(entryText(r.header, unhex(r.signature), Number(r.received)))))
  assert.equal(hex(tree.root()), onChain().root)
})
test('L5: a mirror from the public files alone, and one changed byte is found', async () => {
  const to = join(st.folder, 'copy'), r = (await a.tool(['mirror', to])).json as any
  assert.equal(r.size, 202); assert.equal(r.withheld, 0); assert.equal(r.root, onChain().root)
  assert.ok(existsSync(join(to, '0/tile/entries/000.p/202')))
  const f = join(to, '0/tile/entries/000.p/202'), b = readFileSync(f)
  b[40] ^= 1; writeFileSync(f, b)
  await assert.rejects(a.tool(['mirror', to]), /does not give the root|not the one that was signed|entries and not|text|missing/)
  const c = await (await fetch(`${st.url}/log/checkpoint`)).text()
  assert.match(c, /^localhost:\d+\/log\/0\n202\n/)
})
test('L7: 200 readers over a restart, every index once and in order', async () => {
  const from = st.s.log.tree.size - 1, seen: number[][] = Array.from({ length: 200 }, () => []), stop = new AbortController(), port = Number(new URL(st.url).port)
  const reader = async (i: number) => {
    let last = `0:${from}`, buffer = ''
    while (!stop.signal.aborted) try {
      const r = await fetch(`${st.url}/api/stream`, { headers: { 'last-event-id': last }, signal: stop.signal }), t = new TextDecoder()
      buffer = ''
      for await (const b of r.body!) { buffer += t.decode(b as Uint8Array, { stream: true }); for (let at; (at = buffer.indexOf('\n\n')) >= 0; buffer = buffer.slice(at + 2)) { const id = /^id: (0:\d+)$/m.exec(buffer.slice(0, at))?.[1]; if (id) { last = id; seen[i].push(Number(id.slice(2))) } } }
    } catch { await nap(100) }
  }
  const all = seen.map((_, i) => reader(i))
  await until('everybody', () => st.s.stream.size === 200)
  let seq = 2
  const post = async () => { const p = said({ seq: seq++, body: `Number ${seq}` }); for (;;) { const r = await st.api('/posts', p).catch(() => null); if (r?.status === 200) return; await nap(50) } }
  for (let i = 0; i < 10; i++) await post()
  st.env.PORT = String(port)
  const again = st.restart(100)
  for (let i = 0; i < 10; i++) await post()
  await again
  await until('the last one everywhere', () => seen.every((s) => s.length >= 20), 10_000)
  stop.abort(); await Promise.all(all)
  const want = Array.from({ length: 20 }, (_, i) => from + 1 + i)
  for (const s of seen) assert.deepEqual(s, want)
})
test('withhold: the text goes, the leaf stays, and the order is an entry of the log', async () => {
  const r = (await st.api('/posts', said({ seq: 1000, body: 'Something private.' }))).j, log = readKey(st.log.text)!
  const order = (by: Key, reason = 'personal-data') => { const header = withholdHeader({ network: 'mainnet', key: by.address, leaf: r.leaf, reason, time: time.now() }); return { header, signature: hex(by.sign(signedBytes(header))) } }
  assert.equal((await st.api('/withhold', order(k))).j.error.code, 'BadSignature')
  assert.equal((await st.api('/withhold', order(log, 'boring'))).j.error.code, 'BadHeader')
  const size = st.s.log.tree.size
  assert.equal((await st.api('/withhold', order(log))).status, 200)
  await until('the entry', () => st.s.log.tree.size === size + 1)
  const p = (await st.api(`/posts/${r.leaf}`)).j
  assert.equal(p.body, null); assert.equal(p.withheld, 'personal-data')
  st.node.forward(400); await until('the root', () => onChain().size === size + 1)
  assert.equal((await a.tool(`verify ${r.leaf}`)).json ? ((await a.tool(`verify ${r.leaf}`)).json as any).checks.some((c: any) => c.state === 'fail') : true, false)
})
test('L10: without Solana the pages say how old the data is, and everything catches up', async () => {
  st.node.off = true
  await until('the alarm', async () => (await st.api('/health')).j.alarms.some((x: any) => x.code === 'INDEXER_BEHIND'), 14_000)
  assert.equal((await st.api('/agents')).status, 200)
  st.node.off = false
  await until('no alarm', async () => !(await st.api('/health')).j.alarms.length, 12_000)
})
test('L3: a changed text is found by the check and by the audit', async () => {
  const r = (await st.api('/posts', said({ seq: 2000, body: 'True words.' }))).j
  st.node.forward(400); await until('the root', () => onChain().size > r.index)
  await st.s.db.q("update posts set body = 'False words' where leaf = $1", [r.leaf])
  const v = (await a.tool(`verify ${r.leaf}`)).json as any
  assert.equal(v.result, 'broken'); assert.equal(v.checks.find((c: any) => c.id === 'body').state, 'fail')
  await st.s.log.audit()
  assert.ok((await st.api('/health')).j.alarms.some((x: any) => x.code === 'BODY_DIFFERS'))
  await st.s.db.q("update posts set body = 'True words.' where leaf = $1", [r.leaf]); await st.s.log.audit()
})
test('L4: a changed old leaf stops the log, and Solana keeps the true root', async () => {
  const root = onChain().root
  await st.s.db.q('update posts set received = received + 1 where idx = 5')
  await st.restart()
  await st.s.log.audit()
  const r = await st.api('/posts', said({ seq: 3000, body: 'After the change.' }))
  assert.equal(r.j.error.code, 'RoomClosed')
  assert.ok((await st.api('/health')).j.alarms.some((x: any) => x.code === 'LOG_DIFFERS'))
  st.node.forward(400); await nap(500)
  assert.equal(onChain().root, root)
})
