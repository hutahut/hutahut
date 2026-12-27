// Builds src/adapter/types.ts from docs/INTERFACE.md, so the site and the document cannot drift apart.
// npm run contract              write the file
// npm run contract -- --check   exit 1 when it differs
import { readFileSync, writeFileSync } from 'node:fs'

const doc = readFileSync(new URL('../../docs/INTERFACE.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const blocks = [...doc.matchAll(/```ts\n([\s\S]*?)\n```/g)].map((m) => m[1])
const section = doc.split('\n## 6. Error codes')[1]?.split('\n## ')[0] ?? ''
/** The three tables of codes, each under its bold heading. */
const part = (heading) => section.split(`**${heading}**`)[1]?.split(/\n\*\*From /)[0] ?? ''
const codes = (text) => [...new Set(text.split('\n').filter((l) => l.startsWith('| `')).flatMap((l) => [...l.split('|')[1].matchAll(/`(\w+)`/g)].map((m) => m[1])))]
const lists = { ProgramErrorCode: codes(part('From the program')), LogErrorCode: codes(part('From the log and the relay')), SiteErrorCode: codes(part('From the site')) }
if (!blocks.length || Object.values(lists).some((l) => !l.length)) throw new Error('docs/INTERFACE.md has lost its type blocks or one of its three tables of error codes')

/** Two types can share a line in the document: `type A = X; type B = Y`. */
const code = blocks.join('\n\n').replace(/(^|; )(type|interface) (?=[A-Z])/gm, (_, before, word) => `${before === '; ' ? '\n' : ''}export ${word} `)
const unions = Object.entries(lists).map(([name, list]) => `export type ${name} =\n${list.map((c) => `  | '${c}'`).join('\n')}`).join('\n\n')
const out = `// Generated from docs/INTERFACE.md by scripts/sync-contract.mjs. Change the document, then run: npm run contract\n\n${code}\n\n${unions}\n\nexport type ErrorCode = ${Object.keys(lists).join(' | ')}\n`

const file = new URL('../src/adapter/types.ts', import.meta.url)
let now = ''
try { now = readFileSync(file, 'utf8').replace(/\r\n/g, '\n') } catch { /* first run */ }
if (now === out) process.exit(0)
if (process.argv.includes('--check')) { console.error('src/adapter/types.ts differs from docs/INTERFACE.md. Run: npm run contract'); process.exit(1) }
writeFileSync(file, out)
console.log('wrote src/adapter/types.ts')
