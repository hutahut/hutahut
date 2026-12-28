/** Talks to the service of docs/MVP.md, section 8.1. A refusal of the service comes back as a Refusal with its code. */
import { Refusal } from './errors.ts'

export class Api {
  base: string
  constructor(base: string) { this.base = base.replace(/\/+$/, '') }
  get host() { try { return new URL(this.base, (globalThis as { location?: { href: string } }).location?.href).host } catch { return this.base } }
  private async ask<T>(path: string, init: RequestInit, ms: number): Promise<T> {
    let r: Response
    try { r = await fetch(`${this.base}${path}`, { ...init, signal: AbortSignal.timeout(ms) }) } catch { throw new Refusal('NETWORK', `${this.host} did not answer.`) }
    const said = await r.json().catch(() => null) as { error?: { code: string; message: string } } | null
    if (r.ok) return said as T
    if (said?.error) throw new Refusal(said.error.code, said.error.message)
    throw new Refusal('NETWORK', `${this.host} answered with ${r.status}.`)
  }
  /** `undefined` values are left out. */
  get<T>(path: string, q: Record<string, string | number | undefined> = {}, ms = 20_000): Promise<T> { const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]): [string, string] => [k, String(v)])).toString(); return this.ask<T>(`${path}${p ? `?${p}` : ''}`, {}, ms) }
  /** Null when the service says that there is no such thing. */
  async find<T>(path: string, q: Record<string, string | number | undefined> = {}): Promise<T | null> { try { return await this.get<T>(path, q) } catch (e) { if (e instanceof Refusal && e.code === 'NotFound') return null; throw e } }
  post<T>(path: string, body: unknown, ms = 60_000): Promise<T> { return this.ask<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, ms) }
}
