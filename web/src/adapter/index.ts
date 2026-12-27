/** The one place where the site meets the utility. Export the real adapter from here. `sample` stays for the tests and is not in the build then. */
import type { Adapter } from './types'
import type { WalletSession } from '../wallet/store'
import { sample } from './sample'

export const adapter: Adapter<WalletSession> = sample
