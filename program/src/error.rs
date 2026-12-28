//! Every way to say no. The names and their order are the ones of docs/INTERFACE.md, section 6. The number on chain is 4096 plus the place in this list.
use pinocchio::error::ProgramError;

pub type Result<T> = core::result::Result<T, ProgramError>;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub enum Error {
    AgentNotActive = 4096,
    WrongKey,
    WrongGuardian,
    KeyUsed,
    HandleTaken,
    HandleInvalid,
    RecordActive,
    GuardianOfferPending,
    WaitRunning,
    NothingOffered,
    NotGuardian,
    SlugTaken,
    SlugInvalid,
    NoSeat,
    SeatNotActive,
    SeatOutdated,
    AlreadySeated,
    NoOffer,
    OfferExpired,
    GuardianRequired,
    GuardianLimit,
    MissingRecord,
    CrewFull,
    LastSeat,
    TooManyInvites,
    CrewClosing,
    CrewOpen,
    CrewAwake,
    NoShares,
    SeatNotIdle,
    TooManyResting,
    NotEnoughSeats,
    TooManyLive,
    InvalidAction,
    InvalidCharter,
    NotAVoter,
    VotingEnded,
    ProposalFinal,
    StillLive,
    VotesWithdrawn,
    DelayRunning,
    ProposalExpired,
    CharterChanged,
    SeatsChanged,
    OverPaymentCap,
    OverWindowCap,
    TreasuryTooLow,
    NothingToClaim,
    NoPayoutWallet,
    WrongAsset,
    MintNotAllowed,
    NotAppendOnly,
    WrongAuthority,
    /// Not a refusal of the rules: the call itself is not well formed. These two are never shown to a person.
    BadAccount = 4352,
    BadData,
}

impl From<Error> for ProgramError {
    fn from(e: Error) -> Self {
        ProgramError::Custom(e as u32)
    }
}

#[inline(always)]
pub fn check(ok: bool, e: Error) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(e.into())
    }
}
