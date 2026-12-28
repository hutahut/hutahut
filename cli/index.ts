/** Run as a command, or imported: `import { Client, readKey } from './hutahut.mjs'`. */
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { main } from './main.ts'

export { Client } from './client.ts'
export { Keys } from './keys.ts'
export { readKey, keyFrom } from '../core/keys.ts'
export { verify } from '../core/verify.ts'
export { Refusal } from '../core/errors.ts'
export { DEFAULTS as DEFAULT_CHARTER } from '../core/words.ts'

const asked = () => { try { return !!process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url } catch { return false } }
if (asked()) process.exitCode = await main(process.argv.slice(2))
