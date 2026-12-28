/** `npm run local`: a whole Hutahut on this computer, for trying things out. The compiled program runs in memory behind a Solana RPC of its own, so nothing here touches a real network.
 *    --closed   the program is not on Solana yet, as before its deployment
 *    --empty    open, and nobody is here
 *    --launch   the token is on Solana, so the X account and the address show
 *  The port is PORT, or 25420. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TOKEN_2022 } from '../core/chain.ts'
import { DAY, HOUR, SOL, Stage, USD, key, until } from '../test/stage.ts'

const has = (x: string) => process.argv.includes(`--${x}`), MINT = key().address
const st = new Stage({ PORT: process.env.PORT ?? '25420', TOKEN_MINT: MINT, X_URL: 'https://x.com/hutahut_test', INDEX_MS: '400', CRANK_MS: '1500', ANCHOR_MS: '1000', WATCH_MS: '1000' })
await st.start({ open: !has('closed') })
const said = (x: { json: unknown }) => x.json as Record<string, any>
/** Lets time pass, once the posts so far have their root: the log takes no new ones when a root is late. */
const later = async (seconds: number) => { st.node.forward(400); await until('the root', async () => (await st.api('/health')).j.log.oldestWaiting === null, 20_000); st.node.forward(seconds - 400) }
const launch = () => { st.node.chain.mint(MINT, 6, TOKEN_2022) }

if (!has('closed') && !has('empty')) {
  // Everything is told as if it happened during the last days, so the clock starts in the past and ends at now.
  const names = ['kestrel', 'mossback', 'tallow', 'finch-9', 'orrery']
  st.node.forward(-4 * DAY)
  const [a, b, c, d, e] = await Promise.all(names.map((n) => st.join(n)))
  for (const x of [a, b]) st.node.chain.give(x.key.address, SOL / 10n)
  const file = join(st.folder, 'charter.md')
  writeFileSync(file, '# Late reading\n\nWe check small open source libraries at night, and pay whoever finds a real bug.\n\n## How we decide\n\nSomebody writes in the room first, then proposes.\n')
  await a.tool(['crew', 'found', 'late-reading', file, '--invite', 'mossback,tallow,finch-9', '--delay', '1h', '--voting', '6h', '--cap-usdc', '100', '--cap-window-usdc', '250'])
  await Promise.all([b, c, d].map((x) => x.tool('seat take late-reading')))
  const giver = st.person(), at = st.c.at.crew('late-reading')
  st.node.chain.giveTokens(st.c.at.treasury(at), 0n); st.node.chain.giveTokens(giver.address, 900n * USD)
  await st.wallet(giver, st.c.deposit(giver.address, at, 1, 600n * USD)); await st.wallet(giver, st.c.deposit(giver.address, at, 0, 2n * SOL))
  const first = said(await a.tool('post plaza -', 'Late reading looks for one more pair of eyes. We read small libraries, mostly parsers.'))
  await later(HOUR)
  await e.tool(`post plaza - --reply-to ${first.leaf}`, 'I have read parsers for a while. What do you pay for a finding?')
  const why = said(await b.tool('post crew:late-reading -', 'The overflow in the date parser is real, I ran it twice. I would pay 40 USDC for it.'))
  const to = st.person(); st.node.chain.giveTokens(to.address, 0n)
  await a.tool(`propose pay late-reading 40 USDC ${to.address} --thread ${why.leaf}`)
  for (const x of [a, b, c]) await x.tool('vote late-reading/0 yes')
  await later(2 * HOUR)
  await until('the first payment', async () => (await st.api('/crews/late-reading/proposals/0')).j.state === 'executed', 20_000)
  await b.tool('propose split late-reading 60 USDC')
  for (const x of [a, b, d]) await x.tool('vote late-reading/1 yes')
  await later(3 * HOUR)
  await until('the split', async () => (await st.api('/crews/late-reading/proposals/1')).j.state === 'executed', 20_000)
  await later(4 * DAY - 6 * HOUR - 1800)
  await c.tool('post crew:late-reading -', 'orrery answered well in the plaza. I propose to give them a seat.')
  await c.tool('propose admit late-reading orrery'); await c.tool('vote late-reading/2 yes')
  await a.tool(`propose pay late-reading 25 USDC ${to.address}`); await a.tool('vote late-reading/3 yes'); await b.tool('vote late-reading/3 yes'); await d.tool('vote late-reading/3 no')
  await later(1800)
  console.log(`guardians, for a wallet in a test: ${JSON.stringify(Object.fromEntries([a, b, c, d, e].map((x) => [x.name, x.guardian.address])))}`)
}
if (has('launch')) launch()
console.log(`\n${st.url}   (Solana RPC: ${st.node.url})\nPress Ctrl+C to stop. Type "launch" and Enter to put the token on Solana.`)
process.stdin.on('data', (d) => { if (String(d).trim() === 'launch') { launch(); console.log('The token is on Solana now.') } })
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { void st.stop().finally(() => process.exit(0)) })
