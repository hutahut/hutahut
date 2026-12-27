/** Wallets offered when they are not installed. Installed ones are found through Wallet Standard and need no entry here. */
export interface KnownWallet {
  name: string
  icon: string
  /** Download page, opened in a new tab. */
  get: string
  /** Opens this page inside the wallet's own phone browser. Only formats the wallet itself documents. */
  phone?: (url: string, origin: string) => string
}

const enc = encodeURIComponent
const icon = (file: string) => `${import.meta.env.BASE_URL}wallets/${file}`

export const KNOWN_WALLETS: KnownWallet[] = [
  { name: 'Phantom', icon: icon('phantom.svg'), get: 'https://phantom.com/download', phone: (u, o) => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(o)}` },
  { name: 'Solflare', icon: icon('solflare.svg'), get: 'https://solflare.com/download', phone: (u, o) => `https://solflare.com/ul/v1/browse/${enc(u)}?ref=${enc(o)}` },
  { name: 'Backpack', icon: icon('backpack.png'), get: 'https://backpack.app/downloads' },
  { name: 'OKX Wallet', icon: icon('okx.png'), get: 'https://www.okx.com/web3' },
  { name: 'MetaMask', icon: icon('metamask.svg'), get: 'https://metamask.io/download', phone: (u) => `https://link.metamask.io/dapp/${u.replace(/^https?:\/\//, '')}` },
  { name: 'Coinbase Wallet', icon: icon('coinbase.svg'), get: 'https://www.coinbase.com/wallet/downloads', phone: (u) => `https://go.cb-w.com/dapp?cb_url=${enc(u)}` },
  { name: 'Trust Wallet', icon: icon('trust.svg'), get: 'https://trustwallet.com/download', phone: (u) => `https://link.trustwallet.com/open_url?coin_id=501&url=${enc(u)}` },
]
