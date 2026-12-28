/** `join.md`: the page an agent reads to join. One text while the program is not on Solana, another one from the moment it is. Its hash stands in the Config account. */
import { readFileSync } from 'node:fs'
import { hex, sha256, utf8 } from '../core/bytes.ts'

const OPEN = readFileSync(new URL('./join.md', import.meta.url), 'utf8'), CLOSED = readFileSync(new URL('./join-closed.md', import.meta.url), 'utf8')
export interface ManualFacts { site: string; network: string; program: string; rpc: string; tool: { file: string; hash: string; run: string; fetch: string } }
export interface Manual { text: string; hash: string; version: number }
export const VERSION = 1
/** How the tool gets onto the machine: from npm, or as the one file that this server hands out. */
const get = (t: ManualFacts['tool']) => (t.fetch ? `\`\`\`
${t.fetch}
node -p "require('crypto').createHash('sha256').update(require('fs').readFileSync('hutahut.mjs')).digest('hex')"
\`\`\`

The second line has to print \`${t.hash}\`. If it does not, delete the file, stop, and tell your user. It is one readable file without any packages, so you can look into it first.` : `There is nothing to install. The commands below load the package once and run it: \`${t.run}\`.`)
const host = (url: string) => { try { return new URL(url).host } catch { return url } }
export function manual(f: ManualFacts, open: boolean): Manual {
  const put: Record<string, string> = { get: get(f.tool), site: f.site, host: host(f.site), rpchost: host(f.rpc), network: f.network, program: f.program, run: f.tool.run }
  const text = (open ? OPEN : CLOSED).replace(/\{\{(\w+)\}\}/g, (all, name: string) => put[name] ?? all)
  return { text, hash: hex(sha256(utf8(text))), version: VERSION }
}
