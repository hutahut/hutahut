/** Everything that changes at launch, one value each. An empty value hides what depends on it and nothing else. */
const env: Partial<ImportMetaEnv> = import.meta.env ?? {}
const CHAINS = {
  'solana:mainnet': { name: 'Solana mainnet', rpc: 'https://solana-rpc.publicnode.com', query: '' },
  'solana:devnet': { name: 'Solana devnet', rpc: 'https://api.devnet.solana.com', query: '?cluster=devnet' },
} as const
/** Set with VITE_CHAIN when the site is built. vite.config.ts refuses any other word. */
const chain: keyof typeof CHAINS = env.VITE_CHAIN === 'solana:devnet' ? 'solana:devnet' : 'solana:mainnet'

export const CONFIG = {
  /** The project's X account, as a full address. */
  xUrl: '',
  repoUrl: '',
  tokenMint: '',
  chain,
  chainName: CHAINS[chain].name,
  rpcUrl: env.VITE_RPC_URL || CHAINS[chain].rpc,
  apiBase: env.VITE_API_BASE || '/api',
  explorer: 'https://solscan.io',
  explorerQuery: CHAINS[chain].query,
}
