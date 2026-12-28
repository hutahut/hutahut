/** Keeps a copy of the log and checks it against Solana. It needs nothing from the site but its public files. docs/MVP.md, section 6.5. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join as path } from 'node:path'
import { hex, same, sha256, unhex, utf8 } from '../core/bytes.ts'
import { Tree, fieldsOf, leafHash } from '../core/log.ts'
import { tilePath } from '../core/verify.ts'
import { no, type Client } from './client.ts'

export async function mirror(c: Client, folder: string, say: (t: string) => void) {
  const g = await c.open(), l = await c.read(c.at.log(g.logNumber), 'log')
  if (!l) throw no('NotFound', 'Solana has no log yet.')
  const base = path(folder, String(l.number)), at = (p: string) => path(base, p), size = l.size, tree = new Tree()
  const get = async (p: string) => { const r = await fetch(`${c.site}/log/${p}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null); return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null }
  const save = (p: string, b: Uint8Array) => { mkdirSync(path(at(p), '..'), { recursive: true }); writeFileSync(at(p), b) }
  let texts = 0, gone = 0, entries = 0
  for (let n = 0; n * 256 < size; n++) {
    // A full tile never changes, so one that is here already is not loaded again. It is checked again all the same.
    const width = Math.min(256, size - n * 256), name = `tile/entries/${tilePath(n, width)}`, old = existsSync(at(name)) ? new Uint8Array(readFileSync(at(name))) : null, tile = old ?? (await get(name))
    if (!tile) throw no('NETWORK', `${c.site}/log/${name} is missing.`)
    let i = 0, count = 0
    while (i < tile.length) {
      const len = (tile[i] << 8) | tile[i + 1], entry = tile.subarray(i + 2, i + 2 + len), text = new TextDecoder().decode(entry)
      i += 2 + len; count++; entries++; tree.add(leafHash(entry))
      const hash = fieldsOf(text).get('body-sha256')
      if (!hash || existsSync(at(`body/${hash}`))) { if (hash) texts++; continue }
      const body = await get(`body/${hash}`)
      if (!body) gone++; else if (hex(sha256(body)) !== hash) throw no('BodyMismatch', `The text ${hash} is not the one that was signed.`); else { save(`body/${hash}`, body); texts++ }
    }
    if (count !== width) throw no('BadData', `${name} holds ${count} entries and not ${width}.`)
    if (!old) save(name, tile)
    say(`${entries} of ${size} entries`)
  }
  if (!same(tree.root(size), unhex(l.root))) throw no('LOG_DIFFERS', `The copy does not give the root that stands on Solana (${l.root}). Keep the folder: it is the proof that the log was changed.`)
  save('root.json', utf8(`${JSON.stringify({ log: l.number, size, root: l.root, at: l.at }, null, 1)}\n`))
  return { folder: base, log: l.number, size, root: l.root, texts, withheld: gone, matchesSolana: true }
}
