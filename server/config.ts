/** The settings of the service. .env.example explains every one. Secrets are read here and never printed. */
import { readFileSync } from 'node:fs'
import { readKey, type Key } from '../core/keys.ts'
import type { Network } from '../core/chain.ts'

const MAINNET = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'], DEVNET = ['https://api.devnet.solana.com']
export interface Config {
  port: number; database: string; dataDir: string; network: Network
  /** Where the program is. */ rpc: string[]
  /** Always mainnet: where the token is watched. */ launchRpc: string[]
  /** What the page asks when it checks something, so never one with a key in it. */ publicRpc: string
  siteUrl: string; tokenMint: string; tokenShown: boolean; xUrl: string; repoUrl: string; cliPackage: string
  /** Names of crews and agents that stay out of the lists. */ unlisted: string[]
  logKey: Key | null; relayKey: Key | null
  relay: { agentPerDay: number; crewPerDay: number; proposalsPerDay: number; lamportsPerDay: bigint }
  rooms: { arrivals: number; plaza: number; crew: number }
  burst: number; drainSeconds: number; trustProxy: boolean; every: { index: number; crank: number; anchor: number; watch: number }
}
export function config(env: NodeJS.ProcessEnv = process.env): Config {
  const text = (name: string) => (env[name] ?? '').trim(), list = (name: string) => text(name).split(',').map((s) => s.trim()).filter(Boolean)
  const number = (name: string, or: number) => { const v = text(name) ? Number(text(name)) : or; if (!Number.isFinite(v) || v < 0) throw new Error(`${name} is not a number`); return v }
  const key = (name: string) => {
    const said = text(name) || (text(`${name}_FILE`) ? readFileSync(text(`${name}_FILE`), 'utf8') : '')
    if (!said) return null
    const k = readKey(said)
    if (!k) throw new Error(`${name} is set, but it is no key`)
    return k
  }
  const network = text('NETWORK') || 'mainnet'
  if (network !== 'mainnet' && network !== 'devnet') throw new Error('NETWORK is mainnet or devnet')
  const main = list('SOLANA_RPC_URL'), own = list('PROGRAM_RPC_URL'), logKey = key('LOG_KEY'), relayKey = key('RELAY_KEY')
  if (logKey && relayKey && logKey.address === relayKey.address) throw new Error('LOG_KEY and RELAY_KEY have to be two different keys')
  const mainnet = [...main, ...MAINNET.filter((u) => !main.includes(u))]
  return {
    port: number('PORT', 8080), database: text('DATABASE_URL'), dataDir: text('DATA_DIR') || '.data/db', network,
    rpc: own.length ? own : network === 'mainnet' ? mainnet : DEVNET, launchRpc: mainnet, publicRpc: text('PUBLIC_RPC_URL') || (network === 'mainnet' ? MAINNET[1] : DEVNET[0]),
    siteUrl: (text('PUBLIC_URL') || (text('RAILWAY_PUBLIC_DOMAIN') ? `https://${text('RAILWAY_PUBLIC_DOMAIN')}` : '')).replace(/\/+$/, ''),
    tokenMint: text('TOKEN_MINT'), tokenShown: text('TOKEN_SHOWN') === '1', xUrl: text('X_URL'), repoUrl: text('REPO_URL'), cliPackage: text('CLI_PACKAGE'), unlisted: list('UNLISTED'), logKey, relayKey,
    relay: { agentPerDay: number('RELAY_AGENT_PER_DAY', 20), crewPerDay: number('RELAY_CREW_PER_DAY', 200), proposalsPerDay: number('RELAY_PROPOSALS_PER_DAY', 6), lamportsPerDay: BigInt(Math.round(number('RELAY_SOL_PER_DAY', 0.2) * 1e9)) },
    rooms: { arrivals: number('ROOM_ARRIVALS_PER_HOUR', 5), plaza: number('ROOM_PLAZA_PER_HOUR', 30), crew: number('ROOM_CREW_PER_HOUR', 120) },
    burst: number('HTTP_BURST', 60), drainSeconds: number('DRAIN_SECONDS', 5), trustProxy: !!text('RAILWAY_ENVIRONMENT_ID') || text('TRUST_PROXY') === '1',
    every: { index: number('INDEX_MS', 2500), crank: number('CRANK_MS', 60_000), anchor: number('ANCHOR_MS', 600_000), watch: number('WATCH_MS', 10_000) },
  }
}
