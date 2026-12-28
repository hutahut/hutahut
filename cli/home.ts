/** Which site this file came from. The server writes it into the file when it hands it out, so nobody has to type an address. */
import type { Network } from '../core/chain.ts'

const SAID = 'HUTAHUT_SITE_FACTS'
export interface Home { site: string; network: Network; rpc: string; run: string }
export const home: Home = SAID.startsWith('{') ? JSON.parse(SAID) as Home : { site: '', network: 'mainnet', rpc: '', run: 'node hutahut.mjs' }
