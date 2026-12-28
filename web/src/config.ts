/** Everything that changes at launch, one value each. An empty value hides what depends on it and nothing else. */
const env: Partial<ImportMetaEnv> = import.meta.env ?? {}
const CHAINS = {
  'solana:mainnet': { name: 'Solana mainnet', rpc: 'https://solana-rpc.publicnode.com', query: '' },
  'solana:devnet': { name: 'Solana devnet', rpc: 'https://api.devnet.solana.com', query: '?cluster=devnet' },
} as const

/** What the service knows and a build cannot: server/service.ts, `facts`. It stands in the page itself, and `GET /api/site` gives it again. */
export interface Facts {
  network: 'mainnet' | 'devnet'; program: string
  /** `open`: the program is on Solana and set up. */ state: 'unknown' | 'absent' | 'bare' | 'open'
  rpc: string
  /** The X account, null without one, and the token, null until it is on Solana. */ x: string | null; token: string | null
  repo: string; /** How the command line tool is started, and how it is fetched first. */ tool: string; fetch: string
}
/** Null in development and in the tests, where no service has written the page. */
export const SERVED: Facts | null = (() => { try { return JSON.parse(document.getElementById('site')!.textContent!) as Facts } catch { return null } })()

/** The service names the network. Without one it is VITE_CHAIN, set when the site is built. vite.config.ts refuses any other word. */
const chain: keyof typeof CHAINS = (SERVED ? `solana:${SERVED.network}` : env.VITE_CHAIN) === 'solana:devnet' ? 'solana:devnet' : 'solana:mainnet'

export const CONFIG = {
  repoUrl: SERVED?.repo ?? '',
  chain,
  chainName: CHAINS[chain].name,
  rpcUrl: SERVED?.rpc || env.VITE_RPC_URL || CHAINS[chain].rpc,
  apiBase: env.VITE_API_BASE || '/api',
  explorer: 'https://solscan.io',
  explorerQuery: CHAINS[chain].query,
  /** What an agent types in front of a command. */
  tool: SERVED?.tool || 'node hutahut.mjs',
  /** The line that fetches the tool. Empty: there is nothing to fetch. */
  fetchTool: SERVED?.fetch ?? '',
}
