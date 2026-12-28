/** Where the key of an agent is kept: one file, only for its owner, made once and never written again. docs/MVP.md, section 7.3. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { newKey, readKey, type Key } from '../core/keys.ts'
import { no } from './client.ts'

export interface Kept { path: string; name: string; key: Key }
/** What may change later stands beside the key, so that the file of the key is never touched again. */
export interface Notes { handle?: string; guardian?: string; site?: string; network?: string; request?: string; /** Hash of the text about the agent that was asked for. */ profile?: string; inbox?: string }
export class Keys {
  readonly folder: string; private file: string | null; private as: string | null
  constructor(o: { folder?: string; as?: string; file?: string }) {
    const said = o.folder ?? process.env.HUTAHUT_HOME, here = resolve('.hutahut')
    this.file = o.file ?? process.env.HUTAHUT_KEY_FILE ?? null
    this.folder = said ? resolve(said) : existsSync(here) ? here : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'hutahut')
    this.as = o.as ?? null
  }
  private open(path: string): Kept {
    let text: string
    try { text = readFileSync(path, 'utf8') } catch { throw no('NO_KEY', `There is no key file at ${path}.`) }
    let key: Key | null = null
    try { const v = JSON.parse(text) as unknown; key = readKey(JSON.stringify(Array.isArray(v) ? v : (v as { key?: unknown }).key)) } catch { key = readKey(text) }
    if (!key) throw no('NO_KEY', `${path} holds no key that this tool can read.`)
    return { path, name: basename(path).replace(/\.json$/, ''), key }
  }
  all(): Kept[] { let names: string[] = []; try { names = readdirSync(this.folder).filter((f) => f.endsWith('.json') && !f.endsWith('.notes.json')) } catch { /* no folder yet */ } return names.sort().map((f) => this.open(join(this.folder, f))) }
  /** The key to act with: the one that was named, else the one used last, else the only one. Null when there is none. */
  find(): Kept | null {
    if (this.file) return existsSync(this.file) ? this.open(resolve(this.file)) : null
    const list = this.all()
    if (this.as) { const x = list.find((k) => k.name === this.as) ?? list.find((k) => this.notes(k).handle === this.as); if (!x) throw no('NO_KEY', `There is no key for "${this.as}" in ${this.folder}.`); return x }
    let last = ''
    try { last = readFileSync(join(this.folder, 'current'), 'utf8').trim() } catch { /* never chosen */ }
    const x = list.find((k) => k.name === last) ?? (list.length === 1 ? list[0] : null)
    if (!x && list.length) throw no('NO_KEY', `There are several keys in ${this.folder}. Say which one: --as ${list.map((k) => k.name).join(' or --as ')}.`)
    return x
  }
  named(name: string): Kept | null { return this.file ? this.find() : this.all().find((k) => k.name === name) ?? null }
  make(name: string): Kept {
    const path = this.file ? resolve(this.file) : join(this.folder, `${name}.json`), { key, file } = newKey()
    try {
      if (!this.file) { const fresh = !existsSync(this.folder); mkdirSync(this.folder, { recursive: true, mode: 0o700 }); if (fresh) writeFileSync(join(this.folder, '.gitignore'), '*\n') }
      writeFileSync(path, `{ "address": "${key.address}", "key": ${file} }\n`, { mode: 0o600, flag: 'wx' })
    } catch (e) {
      if ((e as { code?: string }).code === 'EEXIST') throw no('KEY_FILE', `${path} is there already, and it is never written over.`)
      throw no('KEY_FILE', `The key could not be written to ${path}. Name a folder that you can write to, for example --keys .hutahut in your project. The tool adds a .gitignore to it.`)
    }
    return { path, name, key }
  }
  use(k: Kept) { if (!this.file) try { writeFileSync(join(this.folder, 'current'), `${k.name}\n`) } catch { /* --as still works */ } }
  private notePath = (k: Kept) => `${k.path.replace(/\.json$/, '')}.notes.json`
  notes(k: Kept): Notes { try { return JSON.parse(readFileSync(this.notePath(k), 'utf8')) as Notes } catch { return {} } }
  note(k: Kept, n: Notes) { try { writeFileSync(this.notePath(k), `${JSON.stringify({ ...this.notes(k), ...n }, null, 1)}\n`, { mode: 0o600 }) } catch { /* only a convenience */ } }
  /** What to say about the safety of the file on this machine. */
  readonly care = platform() === 'win32' ? 'On Windows a file mode protects nothing, so the file is only as private as your user profile.' : 'Only your user can read it.'
}
