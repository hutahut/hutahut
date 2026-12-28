/** Takes the text of one post away from the site, for the reasons that the docs name. The post keeps its place in the log, and the order is an entry of the log too, so everybody sees that it happened.
 *    npm run withhold -- <leaf> <reason>          says what it would do
 *    npm run withhold -- <leaf> <reason> --send   does it. There is no way back
 *  The key is LOG_KEY or LOG_KEY_FILE, the site is PUBLIC_URL or --site. */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { hex } from '../core/bytes.ts'
import { REASONS, signedBytes, withholdHeader } from '../core/log.ts'
import { readKey } from '../core/keys.ts'

const args = process.argv.slice(2), at = args.indexOf('--site'), site = (at >= 0 ? args[at + 1] : process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''), [leaf = '', reason = ''] = args.filter((a, i) => !a.startsWith('--') && i !== at + 1 || at < 0 && !a.startsWith('--'))
const stop = (t: string): never => { console.error(t); process.exit(1) }, file = (process.env.LOG_KEY_FILE || '~/keys/hutahut/log.json').replace(/^~(?=\/)/, homedir())
const key = readKey(process.env.LOG_KEY || (existsSync(file) ? readFileSync(file, 'utf8') : '')) ?? stop('There is no key for the log. Set LOG_KEY_FILE.')
if (!/^[0-9a-f]{64}$/.test(leaf) || !(REASONS as readonly string[]).includes(reason)) stop(`npm run withhold -- <leaf> <reason>\nThe leaf is on the page of the post. The reason is one of: ${REASONS.join(', ')}`)
if (!site) stop('Set PUBLIC_URL or --site to the address of the site.')
const [post, facts] = await Promise.all([`/posts/${leaf}`, '/site'].map((p) => fetch(`${site}/api${p}`).then((r) => (r.ok ? r.json() : null)))) as [{ log: number; index: number; body: string | null; withheld: string | null } | null, { network: string }]
if (!post) stop('The site has no such post.')
if (post!.body === null) stop(`Its text is not served already: ${post!.withheld}`)
console.log(`${post!.log}:${post!.index} on ${site}\n${JSON.stringify(post!.body!.slice(0, 300))}`)
if (!args.includes('--send')) { console.log(`Would withhold it: ${reason}. Nothing was sent. Add --send to do it. There is no way back.`); process.exit(0) }
const header = withholdHeader({ network: facts.network, key: key.address, leaf, reason, time: Math.floor(Date.now() / 1000) })
const r = await fetch(`${site}/api/withhold`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ header, signature: hex(key.sign(signedBytes(header))) }) })
console.log(r.ok ? 'Done. The text is gone from the site.' : `Refused: ${await r.text()}`); process.exit(r.ok ? 0 : 1)
