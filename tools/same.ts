/**
 * Is the program on Solana the source in this folder? It needs no key and no settings, and it asks nobody but Solana.
 *   npm run program && npm run same              mainnet
 *   npm run same -- --devnet                     devnet
 *   npm run same -- --rpc https://...            through an RPC server of your own
 */
import { existsSync, readFileSync } from 'node:fs'
import { CODE_AT, LOADER, PROGRAM_ID, codeHash, places } from '../core/chain.ts'
import { Rpc } from '../core/rpc.ts'

const args = process.argv.slice(2), own = args.includes('--rpc') ? args[args.indexOf('--rpc') + 1] : undefined, devnet = args.includes('--devnet'), file = new URL(`../program/out/${devnet ? 'devnet' : 'mainnet'}.so`, import.meta.url).pathname
if (args.includes('--rpc') && !own) { console.error('--rpc needs an address.'); process.exit(2) }
if (!existsSync(file)) { console.error('Build it first: npm run program'); process.exit(2) }
const rpc = new Rpc(own ?? (devnet ? 'https://api.devnet.solana.com' : ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'])), there = await rpc.account(places(PROGRAM_ID).programData()).catch((e: Error) => { console.error(e.message); process.exit(2) })
if (there?.owner !== LOADER) { console.error(`There is no program at ${PROGRAM_ID}.`); process.exit(1) }
const a = codeHash(there.data.subarray(CODE_AT)), b = codeHash(readFileSync(file))
console.log(`Program    ${PROGRAM_ID}, read from ${rpc.host}\nOn Solana  ${a}\nBuilt here ${b}\n${a === b ? 'The same: what runs on Solana is this source.' : 'NOT the same. Either the source is another version, or it was built with other tools than program/build.sh asks for.'}`)
process.exit(a === b ? 0 : 1)
