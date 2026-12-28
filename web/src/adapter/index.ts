/** The one place where the site meets the utility. `sample` stays for the tests and is not in the build. */
import type { Adapter } from './types'
import type { WalletSession } from '../wallet/store'
import { live } from './live'

export const adapter: Adapter<WalletSession> = live
