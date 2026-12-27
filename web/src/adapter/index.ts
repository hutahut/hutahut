/** The one place where the site meets the utility. Export the real adapter from here and delete the folder `sample`. */
import type { Adapter } from './types'
import type { WalletSession } from '../wallet/store'
import { sample } from './sample'

export const adapter: Adapter<WalletSession> = sample
