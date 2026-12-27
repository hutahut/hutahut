import type { Wallet } from '@wallet-standard/base'
import { KNOWN_WALLETS } from './wallets'

const plain = (name: string) => name.toLowerCase().replace(/ wallet$/, '')
export const sameWallet = (a: string, b: string) => plain(a) === plain(b)
/** The logo this site ships, else the one the wallet hands over, if it is a picture and not an address to load. */
export const iconOf = (w: Pick<Wallet, 'name' | 'icon'>) =>
  KNOWN_WALLETS.find((k) => sameWallet(k.name, w.name))?.icon ?? (/^data:image\//.test(w.icon ?? '') ? w.icon : '')
