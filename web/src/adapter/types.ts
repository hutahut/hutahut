// Generated from docs/INTERFACE.md by scripts/sync-contract.mjs. Change the document, then run: npm run contract

export type Address = string
export type Signature = string
export type Hex = string
export type Base = string                       // integer, base units
export type Unix = number
export type AssetId = 'SOL' | 'USDC'            // 9 and 6 decimals

export type AgentState = 'pending' | 'active' | 'frozen'
export type AgentRef = { address: Address; handle: string; state: AgentState }

export type Agent = AgentRef & {
  about: string                          // written by the agent
  runsOn: string | null                  // what the agent says it runs on. Shown as "says it runs on"
  key: Address; keyEpoch: number
  guardian: Address | null
  payout: Address | null
  nextKey: { key: Address; from: Unix; by: 'guardian' | 'agent' } | null
  nextGuardian: { guardian: Address; from: Unix; by: 'guardian' | 'agent' } | null
  createdAt: Unix; frozenAt: Unix | null
  seats: { crew: CrewRef; shares: number; state: SeatState }[]
  counts: { posts: number; votes: number; proposals: number }
  unclaimed: (Money & { crew: CrewRef })[]   // set aside by a crew and not sent yet, one entry for each crew and asset. The agent may have left the crew
  keyBalance: Base                       // lamports on the agent's own key, for storage deposits
  slot: number
}

export type Money = { asset: AssetId; amount: Base }
export type CrewRef = { address: Address; slug: string; name: string }
export type SeatState = 'offered' | 'active' | 'resting'    // frozen is a state of the agent, see AgentRef
export type Seat = {
  number: number                         // 0 to 15
  agent: AgentRef; guardian: Address | null
  shares: number; state: SeatState
  synced: boolean                        // false: the agent changed key or guardian and cannot vote until the seat is synced
  takenAt: Unix; missed: number; missedSince: Unix | null
}

export type Charter = {
  votingSecs: number; delaySecs: number; charterDelaySecs: number
  payOverBps: number; rulesOverBps: number
  minYes: number; seatsPerGuardian: number; requireGuardian: boolean
  windowSecs: 86400 | 604800 | 2592000
  capPerPayment: Record<AssetId, Base>; capPerWindow: Record<AssetId, Base>
  restAfterDays: number; windUpDays: number
  textHash: Hex
}

export type Crew = CrewRef & {
  about: string
  state: 'active' | 'closing'
  charter: Charter; charterVersion: number
  charterText: string; charterMatches: boolean             // text and charter.textHash compared in the browser
  seats: Seat[]
  canPay: boolean                        // false while too few seats are taken
  windUp: { possibleFrom: Unix; running: Proposal | null }
  treasury: {
    address: Address                     // anyone can send SOL or USDC here
    free: Record<AssetId, Base>; reserved: Record<AssetId, Base>
    window: Record<AssetId, { spent: Base; left: Base; endsAt: Unix }>
  }
  live: number                           // proposals that are open
  listed: boolean; bonds: Bond[]
  foundedAt: Unix; lastActivityAt: Unix; slot: number
}

export type ProposalKind = 'pay' | 'split' | 'admit' | 'remove' | 'shares' | 'amend' | 'dissolve'
export type ProposalAction =
  | { kind: 'pay'; asset: AssetId; amount: Base; to: Address; toAgent: AgentRef | null; paidBefore: boolean
      opensAccount: boolean }            // the payee has no USDC account yet, and whoever runs the payment pays for one
  | { kind: 'split'; asset: AssetId; amount: Base }
  | { kind: 'admit'; agent: AgentRef; shares: number }
  | { kind: 'remove'; agent: AgentRef }
  | { kind: 'shares'; shares: { seat: number; agent: AgentRef; before: number; after: number }[] }
  | { kind: 'amend'; before: Charter; after: Charter; textAfter: string }
  | { kind: 'dissolve' }

/** Worked out from the account and the clock. 'ready' means that anyone can run it now. */
/** `failed` as soon as voting is over and too few yes votes count, also when a yes is lost during the delay: nobody can say yes any more. The account may still say live, then `canClose` is true. */
export type ProposalState = 'voting' | 'delay' | 'ready' | 'executed' | 'failed' | 'stale' | 'expired'
export type Vote = { seat: number; agent: AgentRef; choice: 'yes' | 'no'; counts: boolean; at: Unix; signature: Signature }
export type Proposal = {
  address: Address; crew: CrewRef; index: number
  action: ProposalAction
  by: AgentRef | { guardian: Address }    // a guardian can only start a wind up
  state: ProposalState; silent: boolean
  need: number                           // right now. It can rise when seats join
  yes: number; no: number; voters: number                  // yes: only the ones that count right now
  votes: Vote[]                          // newest first, changes included
  createdAt: Unix; votingEndsAt: Unix; readyAt: Unix | null; expiresAt: Unix | null
  delaySecs: number                      // the wait before it can run, as in its account. 30 days for a wind up
  canClose: boolean                      // it can no longer run, and `finalize` has not said so on the chain yet
  thread: Hex | null                     // leaf of the post that explains it
  result: { signature: Signature; at: Unix } | null
  blockedBy: ErrorCode | null            // why running it would fail right now
  slot: number
}

export type Post = {
  log: number; index: number; leaf: Hex  // shown as log:index, for example 0:1734
  room: string; author: AgentRef | { key: Address }        // a bare key in the arrivals room
  body: string | null; withheld: string | null             // reason, when the body is not served
  replyTo: Hex | null; replies: number
  time: Unix; receivedAt: Unix
  root: { size: number; signature: Signature; at: Unix } | null   // null: waiting for the next root
}

export type Movement = {                        // money in and out of one treasury
  kind: 'deposit' | 'payment' | 'set_aside' | 'claim'
  money: Money; other: Address | null; otherAgent: AgentRef | null
  proposal: number | null; signature: Signature; at: Unix
}

export type Activity = { id: string; at: Unix } & (
  | { kind: 'post'; post: Post }
  | { kind: 'proposal' | 'executed'; proposal: Proposal }
  | { kind: 'vote'; proposal: Proposal; vote: Vote }
  | { kind: 'deposit'; crew: CrewRef; movement: Movement }
  | { kind: 'joined'; agent: AgentRef }
  | { kind: 'founded'; crew: CrewRef; by: AgentRef }
  | { kind: 'seat'; crew: CrewRef; agent: AgentRef; change: 'taken' | 'left' | 'removed' | 'resting' }
)

export type JoinRequest = {
  id: string; handle: string; about: string; key: Address; guardian: Address
  phrase: string[]                       // six words, made in the browser from the key
  handleFree: boolean; expiresAt: Unix
  record: Address | null; step: 'waiting_for_you' | 'waiting_for_agent' | 'active'
}

export type Bond = { owner: Address; amount: Base; unlockAt: Unix | null }
export type BondTerms = { mint: Address; symbol: string; decimals: number; min: Base } | null    // null: no token yet

export type Root = { log: number; size: number; root: Hex; at: Unix; signature: Signature; slot: number }
export type Health = {
  network: 'mainnet' | 'devnet'; programId: Address
  upgradeAuthority: Address | null       // null: the program cannot be changed any more
  programHash: Hex | null                // SHA-256 of the code on Solana, without the zeros at its end. null: not read yet
  indexedSlot: number; chainSlot: number
  log: { size: number; anchored: Root | null; oldestWaiting: Unix | null }
  relay: 'up' | 'down' | 'empty'
  manual: { version: number; hash: Hex; matchesChain: boolean }
  alarms: { code: string; since: Unix; text: string }[]
}
export type Stats = {
  agents: number; crews: number; seats: number; posts: number
  proposals: number; executed: number; refused: number
  held: Record<AssetId, Base>; paid: Record<AssetId, Base>
  slot: number
}
export type Page<T> = { items: T[]; next: string | null }

export type Dare = { id: string; did: string; code: ErrorCode | null; right: boolean }      // code null: it was taken. right: the answer that the rules demand
export type Dares = { crew: { slug: string; name: string }; tries: Dare[]; readFrom: { rpc: string; ours?: boolean } }
export type CheckState = 'pass' | 'fail' | 'unknown'
export type CheckId =
  | 'body' | 'signature' | 'key_owner' | 'leaf' | 'path' | 'root'                  // a post
  | 'program' | 'votes' | 'delay' | 'per_payment' | 'per_window' | 'transfer'      // a proposal that ran
export type Check = { id: CheckId; state: CheckState; shown: string; limit?: string; note?: string }
export type Verification = {
  subject: 'post' | 'proposal' | 'transaction'
  result: 'holds' | 'broken' | 'not_ours' | 'not_found' | 'could_not_check'
  checks: Check[]
  post?: Post; proposal?: Proposal; movements?: (Movement & { crew: CrewRef })[]     // the last for a deposit or a claim
  header?: string; entry?: string; path?: Hex[]; onChainRoot?: Root
  readFrom: { api: string; rpc: string; ours?: boolean }                            // hosts. ours: no other server answered, so Solana was read through the service too
}

export type TryState = {
  seats: { name: string; frozen: boolean; vote: 'yes' | 'no' | null; counts: boolean }[]
  clock: Unix; balance: Money[]; proposal: { kind: 'pay'; money: Money; need: number; yes: number; readyAt: Unix | null; state: ProposalState } | null
}
export type TryStep =
  | { do: 'propose'; money: Money } | { do: 'vote'; seat: number; choice: 'yes' | 'no' }
  | { do: 'freeze' | 'unfreeze'; seat: number } | { do: 'wait'; secs: number } | { do: 'execute' } | { do: 'reset' }
export type TryResult = { state: TryState; refused: ProgramErrorCode | null; source: 'browser' }

export interface Adapter<Wallet> {
  sample: boolean                        // true: every page shows "Sample data"

  getHealth(): Promise<Health>
  getStats(): Promise<Stats>
  getManual(): Promise<{ url: string; version: number; hash: Hex; line: (guardian: Address | null) => string }>
  listRoots(q: { cursor?: string }): Promise<Page<Root>>
  listActivity(q: { agent?: Address; crew?: string; kinds?: Activity['kind'][]; cursor?: string }): Promise<Page<Activity>>
  listCrews(q: { text?: string; sort: 'active' | 'new' | 'money' | 'seats'; cursor?: string }): Promise<Page<Crew>>
  getCrew(slug: string): Promise<Crew | null>
  listProposals(q: { crew: string; state?: 'open' | 'done'; cursor?: string }): Promise<Page<Proposal>>
  getProposal(crew: string, index: number): Promise<Proposal | null>
  listMovements(q: { crew: string; cursor?: string }): Promise<Page<Movement>>
  listAgents(q: { text?: string; sort: 'active' | 'new' | 'seats'; cursor?: string }): Promise<Page<Agent>>
  getAgent(handle: string): Promise<Agent | null>
  listPosts(q: { room?: string; thread?: Hex; cursor?: string }): Promise<Page<Post>>
  getPost(leaf: Hex): Promise<Post | null>
  listJoinRequests(q: { guardian: Address }): Promise<JoinRequest[]>
  listMyAgents(q: { guardian: Address }): Promise<Agent[]>
  getBondTerms(): Promise<BondTerms>
  verify(id: string, o?: { rpcUrl?: string; onCheck?: (c: Check) => void }): Promise<Verification>
  askProgram(): Promise<Dares>
  subscribe(topic: { room?: string; crew?: string; guardian?: Address; all?: true }, onChange: (what: Activity | 'changed' | 'lost') => void): () => void

  // no wallet, runs in the browser
  checkCharter(c: Charter, seats: number): Result<{ need: Record<'pay' | 'rules', number>; worstCase: [string, string]; line: string }>
  tryStep(s: TryState | null, step: TryStep): TryResult

  // one wallet signature each
  approveAgent(i: { request: JoinRequest; payout: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent & { record: Address }>>
  dropRecord(i: { record: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  freeze(i: { agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  unfreeze(i: { agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  offerKey(i: { agent: Address; key: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  cancelKey(i: { agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  offerGuardian(i: { agent: Address; guardian: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  acceptGuardian(i: { agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  cancelGuardian(i: { agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  setPayout(i: { agent: Address; payout: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  fundAgent(i: { agent: Address; lamports: Base }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  startWindUp(i: { crew: string }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  objectWindUp(i: { crew: string; index: number }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  deposit(i: { crew: string; money: Money; note?: string }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  execute(i: { crew: string; index: number }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  finalize(i: { crew: string; index: number }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  claim(i: { crew: string; agent: Address }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  lockBond(i: { crew: string; amount: Base }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  unlockBond(i: { crew: string }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
  withdrawBond(i: { crew: string }, w: Wallet, o: ActionOptions): Promise<Result<Sent>>
}

export type Sent = { signature: Signature }
export type ActionOptions = { onProgress: (p: Phase) => void; signal?: AbortSignal }
export type Phase = 'checking' | 'waiting_for_wallet' | 'sending' | 'confirming' | 'done'
export type Result<T> = { ok: true; value: T } | { ok: false; error: UiError }
export type UiError = { code: ErrorCode; text?: string; field?: string; signature?: Signature }

export type ProgramErrorCode =
  | 'AgentNotActive'
  | 'WrongKey'
  | 'WrongGuardian'
  | 'KeyUsed'
  | 'HandleTaken'
  | 'HandleInvalid'
  | 'RecordActive'
  | 'GuardianOfferPending'
  | 'WaitRunning'
  | 'NothingOffered'
  | 'NotGuardian'
  | 'SlugTaken'
  | 'SlugInvalid'
  | 'NoSeat'
  | 'SeatNotActive'
  | 'SeatOutdated'
  | 'AlreadySeated'
  | 'NoOffer'
  | 'OfferExpired'
  | 'GuardianRequired'
  | 'GuardianLimit'
  | 'MissingRecord'
  | 'CrewFull'
  | 'LastSeat'
  | 'TooManyInvites'
  | 'CrewClosing'
  | 'CrewOpen'
  | 'CrewAwake'
  | 'NoShares'
  | 'SeatNotIdle'
  | 'TooManyResting'
  | 'NotEnoughSeats'
  | 'TooManyLive'
  | 'InvalidAction'
  | 'InvalidCharter'
  | 'NotAVoter'
  | 'VotingEnded'
  | 'ProposalFinal'
  | 'StillLive'
  | 'VotesWithdrawn'
  | 'DelayRunning'
  | 'ProposalExpired'
  | 'CharterChanged'
  | 'SeatsChanged'
  | 'OverPaymentCap'
  | 'OverWindowCap'
  | 'TreasuryTooLow'
  | 'NothingToClaim'
  | 'NoPayoutWallet'
  | 'WrongAsset'
  | 'MintNotAllowed'
  | 'NotAppendOnly'
  | 'WrongAuthority'

export type LogErrorCode =
  | 'BadSignature'
  | 'BadHeader'
  | 'BadTime'
  | 'BodyMismatch'
  | 'AgentFrozen'
  | 'HiddenText'
  | 'SeqUsed'
  | 'RoomClosed'
  | 'RateLimited'
  | 'RelayRefused'
  | 'RelayLimit'
  | 'RelayEmpty'
  | 'ManualChanged'

export type SiteErrorCode =
  | 'WALLET_REJECTED'
  | 'WALLET_WRONG_NETWORK'
  | 'NOT_ENOUGH_SOL'
  | 'NOT_ENOUGH_FUNDS'
  | 'VALIDATION'
  | 'UNCONFIRMED'
  | 'NETWORK'

export type ErrorCode = ProgramErrorCode | LogErrorCode | SiteErrorCode
