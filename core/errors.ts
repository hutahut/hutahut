/** The codes of the program, in the order of program/src/error.rs. On chain a code is 4096 plus its place here. */
export const PROGRAM_ERRORS = [
  'AgentNotActive', 'WrongKey', 'WrongGuardian', 'KeyUsed', 'HandleTaken', 'HandleInvalid', 'RecordActive', 'GuardianOfferPending', 'WaitRunning', 'NothingOffered', 'NotGuardian',
  'SlugTaken', 'SlugInvalid', 'NoSeat', 'SeatNotActive', 'SeatOutdated', 'AlreadySeated', 'NoOffer', 'OfferExpired', 'GuardianRequired', 'GuardianLimit', 'MissingRecord',
  'CrewFull', 'LastSeat', 'TooManyInvites', 'CrewClosing', 'CrewOpen', 'CrewAwake', 'NoShares', 'SeatNotIdle', 'TooManyResting', 'NotEnoughSeats', 'TooManyLive',
  'InvalidAction', 'InvalidCharter', 'NotAVoter', 'VotingEnded', 'ProposalFinal', 'StillLive', 'VotesWithdrawn', 'DelayRunning', 'ProposalExpired', 'CharterChanged', 'SeatsChanged',
  'OverPaymentCap', 'OverWindowCap', 'TreasuryTooLow', 'NothingToClaim', 'NoPayoutWallet', 'WrongAsset', 'MintNotAllowed', 'NotAppendOnly', 'WrongAuthority',
] as const
export type ProgramError = (typeof PROGRAM_ERRORS)[number]
/** The call was not well formed. Never a refusal of the rules, so it is a bug of whoever built it. */
const MALFORMED: Record<number, string> = { 4352: 'BadAccount', 4353: 'BadData' }
export const programError = (n: number): ProgramError | null => PROGRAM_ERRORS[n - 4096] ?? null

/** What a transaction error of the RPC means: a code of ours, or a short text. */
export function readError(err: unknown): { code: ProgramError | null; text: string } {
  const at = (err as { InstructionError?: [number, unknown] } | null)?.InstructionError
  const n = (at?.[1] as { Custom?: number } | undefined)?.Custom
  if (typeof n === 'number') { const code = programError(n); return { code, text: code ?? MALFORMED[n] ?? `Program error ${n}` } }
  return { code: null, text: typeof err === 'string' ? err : JSON.stringify(at?.[1] ?? err) }
}
/** A failure that has a name. */
export class Refusal extends Error {
  code: string
  constructor(code: string, text = code) { super(text); this.code = code }
}
