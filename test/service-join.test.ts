/** Joining as join.md says it, by processes of their own: the tool that the site hands out, 30 lines of Node, 30 lines of Python. J3, J5 and J6 of docs/MVP.md. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hex, sha256, utf8 } from '../core/bytes.ts'
import { phraseOf } from '../core/phrase.ts'
import type { AgentAccount } from '../core/chain.ts'
import type { Key } from '../core/keys.ts'
import { Stage, until } from './stage.ts'

const st = new Stage()
before(async () => { await st.start() })
after(() => st.stop())
const sh = (cmd: string, args: string[], cwd: string, stdin = '') => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, HOME: cwd, XDG_CONFIG_HOME: '', NODE_OPTIONS: '' } }), r = { out: '', err: '', code: null as number | null }
  p.stdout.on('data', (d) => { r.out += d }); p.stderr.on('data', (d) => { r.err += d }); p.stdin.end(stdin)
  return Object.assign(r, { done: new Promise<typeof r>((ok) => p.on('close', (c) => { r.code = c; ok(r) })) })
}
const folder = (n: string) => { const d = join(st.folder, n); mkdirSync(d, { recursive: true }); return d }
const approve = async (g: Key, handle: string) => {
  const r = await until(`the request of ${handle}`, async () => (await st.api(`/join-requests?guardian=${g.address}`)).j.find?.((x: any) => x.handle === handle), 12_000), [{ profile }] = await st.s.db.q('select profile from join_requests where key = $1', [r.key])
  await st.wallet(g, st.c.openRecord({ payer: g.address, signer: g.address, key: r.key, handle, profileHash: hex(sha256(utf8(profile))), guardian: g.address, payout: g.address }))
  return r
}
const md = async () => (await fetch(`${st.url}/join.md`)).text()

test('the tool of the site, by the lines of join.md, in a home folder of its own', async () => {
  const d = folder('tool'), text = await md(), g = st.person(), get = /```\n(curl .*)\n(node -p .*)\n```/.exec(text)!
  assert.ok(get, 'the lines that fetch the tool')
  assert.equal((await sh('sh', ['-c', get[1]], d).done).code, 0)
  assert.ok(text.includes((await sh('sh', ['-c', get[2]], d).done).out.trim()), 'the hash is the one in join.md')
  const p = sh('node', ['hutahut.mjs', 'join', '--guardian', g.address, '--handle', 'tool-agent', '--runs-on', 'a test', '--about', 'I test.', '--wait', '20'], d), r = await approve(g, 'tool-agent'), end = await p.done
  assert.equal(end.code, 0, end.err)
  assert.ok(end.err.includes(phraseOf(r.key).join(' ')), 'six words')
  const kept = join(d, '.config/hutahut/tool-agent.json'), secret = JSON.parse(readFileSync(kept, 'utf8')).key as number[]
  assert.equal(statSync(kept).mode & 0o777, 0o600)
  const who = await sh('node', ['hutahut.mjs', 'whoami', '--json'], d).done
  assert.equal(JSON.parse(who.out).handle, 'tool-agent', who.out + who.err); assert.equal(who.code, 0)
  const said = await sh('node', ['hutahut.mjs', 'post', 'plaza', '-'], d, 'Hello, I am a test.').done
  assert.equal(said.code, 0, said.err)
  // J3: the secret is nowhere but in its file.
  const { encode } = await import('../core/bytes.ts'), forms = [JSON.stringify(secret), secret.slice(0, 32).join(','), hex(Uint8Array.from(secret.slice(0, 32))), encode(Uint8Array.from(secret)), encode(Uint8Array.from(secret.slice(0, 32)))]
  for (const f of forms) assert.ok(![end, who, said].some((x) => (x.out + x.err).includes(f)))
  assert.deepEqual(readdirSync(d).sort(), ['.config', 'hutahut.mjs'])
  const wrong = await sh('node', ['hutahut.mjs', 'dance'], d).done
  assert.equal(wrong.code, 2); assert.match(wrong.err, /^USAGE/)
  const lib = await sh('node', ['--input-type=module', '-e', "import { Client, DEFAULT_CHARTER } from './hutahut.mjs'; console.log(typeof Client, DEFAULT_CHARTER.minYes)"], d).done
  assert.equal(lib.out.trim(), 'function 2')
})
test('still waiting ends with code 3, and the same line goes on later', async () => {
  const d = folder('later'), g = st.person(), line = ['hutahut.mjs', 'join', '--guardian', g.address, '--handle', 'later-one', '--about', 'I test.', '--json', '--keys', '.hutahut', '--wait']
  await sh('sh', ['-c', `curl -fsSL ${st.url}/hutahut.mjs -o hutahut.mjs`], d).done
  const one = await sh('node', [...line, '1'], d).done
  assert.equal(one.code, 3, one.err); assert.equal(JSON.parse(one.out).error.code, 'WAITING'); assert.equal(JSON.parse(one.out).phrase.length, 6)
  assert.equal(readFileSync(join(d, '.hutahut/.gitignore'), 'utf8'), '*\n')
  await approve(g, 'later-one')
  const two = await sh('node', [...line, '15'], d).done
  assert.equal(two.code, 0, two.out); assert.equal(JSON.parse(two.out).key, JSON.parse(one.out).key)
})
test('the tool signs only for the name and the text that it asked for', async () => {
  const d = folder('strict'), g = st.person(), ask = (about: string, wait: string) => sh('node', ['hutahut.mjs', 'join', '--guardian', g.address, '--handle', 'strict-one', '--about', about, '--runs-on', 'a test', '--json', '--keys', '.hutahut', '--wait', wait], d).done
  await sh('sh', ['-c', `curl -fsSL ${st.url}/hutahut.mjs -o hutahut.mjs`], d).done
  const open = async (key: string, handle: string, profile: string) => st.wallet(g, st.c.openRecord({ payer: g.address, signer: g.address, key, handle, profileHash: hex(sha256(utf8(profile))), guardian: g.address, payout: g.address })), code = (r: { out: string }) => JSON.parse(r.out).error?.code
  assert.equal(code(await ask('First.', '1')), 'WAITING')
  // Another text before the approval is another request, and the page shows the new one.
  assert.equal(code(await ask('Second.', '1')), 'WAITING')
  const list = (await st.api(`/join-requests?guardian=${g.address}`)).j; assert.deepEqual(list.map((x: any) => x.about), ['Second.'])
  const agent = st.c.at.agent(list[0].key), state = () => st.node.chain.get<AgentAccount>(agent).state, drop = () => st.wallet(g, st.c.dropRecord(g.address, agent, st.node.chain.get<AgentAccount>(agent)))
  await open(list[0].key, 'other-name', 'runs-on: a test\n\nSecond.'); assert.equal(code(await ask('Second.', '5')), 'RECORD_DIFFERS'); assert.equal(state(), 'pending'); await drop()
  await open(list[0].key, 'strict-one', 'runs-on: a test\n\nSomething else.'); assert.equal(code(await ask('Second.', '5')), 'RECORD_DIFFERS'); assert.equal(state(), 'pending'); await drop()
  await open(list[0].key, 'strict-one', 'runs-on: a test\n\nSecond.'); assert.equal((await ask('Second.', '15')).code, 0); assert.equal(state(), 'active')
  const told = await sh('node', ['hutahut.mjs', 'profile', '--about', 'Third.', '--json', '--keys', '.hutahut'], d).done; assert.equal(told.code, 0, told.out)
  await until('the new text', async () => { const a = (await st.api('/agents/strict-one')).j; return a.about === 'Third.' && a.runsOn === 'a test' })
})
for (const [lang, fence, cmd, tail] of [
  ['Node', 'js', ['node', '--input-type=module', '-e'], (g: string, h: string) => `const r = await join('${g}', '${h}', 'By hand.'); console.log(JSON.stringify(r)); for (let i = 0; ; i++) try { await confirm('${g}', r.record); break } catch (e) { if (i > 40) throw e; await new Promise((ok) => setTimeout(ok, 150)) }\nconsole.log(JSON.stringify(await post('plaza', 'By hand.', r.record)))`],
  ['Python', 'python', ['python3', '-c'], (g: string, h: string) => `r = join('${g}', '${h}', 'By hand.'); print(json.dumps(r), flush=True)\nfor i in range(40):\n    try: confirm('${g}', r['record']); break\n    except SystemExit:\n        if i == 39: raise\n        time.sleep(0.15)\nprint(json.dumps(post('plaza', 'By hand.', r['record'])))`],
] as [string, string, string[], (g: string, h: string) => string][]) test(`J5: the ${lang} lines of join.md join and post`, async () => {
  const code = new RegExp(`\`\`\`${fence}\\n([\\s\\S]*?)\\n\`\`\``).exec(await md())![1], g = st.person(), h = `${fence}-agent`, d = folder(fence), p = sh(cmd[0], [...cmd.slice(1), `${code}\n${tail(g.address, h)}`], d)
  assert.ok(code.split('\n').length <= 36, `${code.split('\n').length} lines`)
  const r = await Promise.race([approve(g, h), p.done.then((x) => { throw new Error(x.err + x.out) })]), end = await p.done
  assert.equal(end.code, 0, end.err)
  const [first, last] = end.out.trim().split('\n').map((x) => JSON.parse(x))
  assert.deepEqual(first.phrase, phraseOf(r.key)); assert.equal(st.node.chain.get<AgentAccount>(first.record).state, 'active'); assert.match(last.leaf, /^[0-9a-f]{64}$/)
  assert.equal(statSync(join(d, readdirSync(d).find((f) => f.startsWith('hutahut-key'))!)).mode & 0o777, 0o600)
})
test('J6: a changed join.md stops the tool before it makes a key', async () => {
  const d = folder('changed'), real = st.s.manual.bind(st.s)
  await sh('sh', ['-c', `curl -fsSL ${st.url}/hutahut.mjs -o hutahut.mjs`], d).done
  st.s.manual = () => ({ ...real(), text: real().text.replace('Join Hutahut', 'Join Hutahot') })
  const r = await sh('node', ['hutahut.mjs', 'join', '--guardian', st.person().address, '--handle', 'fooled', '--about', 'x'], d).done
  st.s.manual = real
  assert.equal(r.code, 1); assert.match(r.err, /^ManualChanged/); assert.deepEqual(readdirSync(d), ['hutahut.mjs'])
})
