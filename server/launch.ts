/**
 * Is the token out? The address is known before the launch and kept secret here. Every ten seconds Solana is asked whether there is a mint at it.
 * Only from then on does the address leave this server, unless the owner wants it shown at once (`shown`). The X account is public from the start. The token is always on mainnet, wherever the program runs.
 */
import { TOKEN, TOKEN_2022 } from '../core/chain.ts'
import { isAddress } from '../core/bytes.ts'
import { Rpc } from '../core/rpc.ts'
import type { State } from './state.ts'

/** x.com allows 15 characters in a name, so a placeholder with more never shows. */
const X = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/
export const xOf = (url: string) => { const m = X.exec(url.trim()); return m ? `https://x.com/${m[1]}` : null }
export interface Launched { live: boolean; mint: string | null; x: string | null; decimals: number | null; program: string | null; at: number | null }

export class Launch {
  private o: { mint: string; shown?: boolean; xUrl: string; rpc: string[]; state: State; every: number; say: (text: string) => void }
  private found: { decimals: number; program: string } | null = null
  private asked = 0; private timer: NodeJS.Timeout | null = null; private stopped = false; private rpc: Rpc
  checks = 0
  readonly valid: boolean
  onLaunch: () => void = () => {}
  constructor(o: Launch['o']) { this.o = o; this.valid = isAddress(o.mint); this.rpc = new Rpc(o.rpc, { timeout: 8_000 }) }
  /** Has Solana answered at least once? Until then this server does not know what to show, and is not ready. */
  known() { return !this.valid || this.asked > 0 }
  view(): Launched {
    const x = xOf(this.o.xUrl)
    if (!this.found) return { live: false, mint: this.o.shown && this.valid ? this.o.mint : null, x, decimals: null, program: null, at: null }
    return { live: true, mint: this.o.mint, x, decimals: this.found.decimals, program: this.found.program, at: this.o.state.now.launchedAt }
  }
  private hide(text: string) { return this.o.mint ? text.replaceAll(this.o.mint, '<mint>') : text }
  async look(): Promise<boolean> {
    const a = await this.rpc.account(this.o.mint, 'confirmed')
    this.asked = Date.now(); this.checks++
    const base = a && (a.owner === TOKEN || a.owner === TOKEN_2022) && (a.data.length === 82 || (a.owner === TOKEN_2022 && a.data.length > 165 && a.data[165] === 1)) && a.data[45] === 1
    if (!a || !base) return false
    this.found = { decimals: a.data[44], program: a.owner }
    return true
  }
  start() {
    const { say, every, state } = this.o
    if (!this.valid) { say(this.o.mint ? 'launch: TOKEN_MINT is no Solana address, so nothing is watched' : 'launch: no TOKEN_MINT, so nothing is watched'); return }
    say(`launch: asking Solana mainnet every ${every / 1000} seconds`)
    const round = async () => {
      if (this.stopped) return
      const from = Date.now()
      let wait = every
      try {
        if (await this.look()) {
          if (!state.now.launchedAt) await state.set({ launchedAt: Math.floor(Date.now() / 1000) }).catch(() => {})
          say(`launch: the token is on Solana. The address is public now`)
          this.onLaunch()
          return
        }
        if (this.checks === 1 || this.checks % 60 === 0) say(`launch: not yet, asked ${this.checks} times`)
      } catch (e) { say(`launch: ${this.hide((e as Error).message)}`); wait = 3_000 }
      this.timer = setTimeout(() => void round(), Math.max(500, wait - (Date.now() - from)))
    }
    void round()
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer) }
}
