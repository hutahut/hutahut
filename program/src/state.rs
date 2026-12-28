//! What is kept on chain. Every number is stored as little endian bytes, so nothing has to be aligned and a struct is exactly its bytes.
use crate::error::{check, Error, Result};
use pinocchio::{AccountView, Address};

pub type Key = [u8; 32];
pub const NONE: Key = [0; 32];

macro_rules! number {
    ($name:ident, $t:ty, $n:expr) => {
        #[derive(Clone, Copy, PartialEq, Eq, Default)]
        #[repr(transparent)]
        pub struct $name([u8; $n]);
        impl $name {
            #[inline(always)]
            pub const fn of(v: $t) -> Self {
                Self(v.to_le_bytes())
            }
            #[inline(always)]
            pub const fn get(self) -> $t {
                <$t>::from_le_bytes(self.0)
            }
            #[inline(always)]
            pub fn set(&mut self, v: $t) {
                self.0 = v.to_le_bytes()
            }
        }
    };
}
number!(U16, u16, 2);
number!(U32, u32, 4);
number!(U64, u64, 8);
number!(I64, i64, 8);

pub const SOL: usize = 0;
pub const USDC: usize = 1;
pub const MAX_SEATS: usize = 16;
pub const MAX_LIVE: u8 = 16;
pub const MAX_LIVE_PER_SEAT: u8 = 3;
pub const DAY: i64 = 86_400;
pub const EXECUTE_WITHIN: i64 = 7 * DAY;
pub const OFFER_TTL: i64 = 30 * DAY;
pub const WIND_UP_NOTICE: i64 = 30 * DAY;
pub const REST_MISSED: u8 = 3;
/// The agent's own offer of a new key, and of a new guardian, can be accepted after this long.
pub const KEY_WAIT: i64 = DAY;
pub const GUARDIAN_WAIT: i64 = 14 * DAY;
/// Anybody may clear a record that was never confirmed after this long.
pub const PENDING_TTL: i64 = 7 * DAY;
pub const PROPOSAL_KEPT: i64 = 30 * DAY;
pub const BOND_WAIT: i64 = 7 * DAY;
pub const RING: usize = 64;
/// Between two roots of the log. The service stores one every ten minutes.
pub const ANCHOR_GAP: i64 = 300;

/// A struct that is the content of an account of ours.
///
/// # Safety
/// The type has alignment 1, no padding, and every pattern of bytes is a valid value.
pub unsafe trait Stored: Sized {
    const TAG: u8;
}

#[repr(C)]
pub struct Config {
    pub tag: u8,
    pub bump: u8,
    pub admin: Key,
    pub log_authority: Key,
    pub log_number: U32,
    pub manual_version: U32,
    pub manual_hash: Key,
    pub bond_mint: Key,
    pub bond_min: U64,
}

pub const PENDING: u8 = 0;
pub const ACTIVE: u8 = 1;
pub const FROZEN: u8 = 2;
/// Who made a waiting offer.
pub const BY_GUARDIAN: u8 = 0;
pub const BY_AGENT: u8 = 1;

#[repr(C)]
pub struct Agent {
    pub tag: u8,
    pub bump: u8,
    pub state: u8,
    pub genesis_key: Key,
    pub key: Key,
    pub key_epoch: U32,
    pub voice: U32,
    pub guardian: Key,
    pub payout: Key,
    pub handle: [u8; 24],
    pub profile_hash: Key,
    pub next_key: Key,
    pub next_key_at: I64,
    pub next_key_by: u8,
    pub next_guardian: Key,
    pub next_guardian_at: I64,
    pub next_guardian_by: u8,
    pub created_at: I64,
    pub rent_payer: Key,
}

/// Handle and KeyRef: they only point at an agent.
#[repr(C)]
pub struct Handle {
    pub tag: u8,
    pub agent: Key,
}
#[repr(C)]
pub struct KeyRef {
    pub tag: u8,
    pub agent: Key,
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Charter {
    pub voting_secs: U32,
    pub delay_secs: U32,
    pub charter_delay_secs: U32,
    pub window_secs: U32,
    pub pay_over_bps: U16,
    pub rules_over_bps: U16,
    pub rest_after_days: U16,
    pub wind_up_days: U16,
    pub min_yes: u8,
    pub seats_per_guardian: u8,
    pub require_guardian: u8,
    pub zero: u8,
    pub cap_per_payment: [U64; 2],
    pub cap_per_window: [U64; 2],
    pub text_hash: Key,
}
pub const CHARTER: usize = core::mem::size_of::<Charter>();

pub const EMPTY: u8 = 0;
pub const OFFERED: u8 = 1;
pub const SEATED: u8 = 2;
pub const RESTING: u8 = 3;

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Seat {
    pub state: u8,
    pub missed: u8,
    pub live: u8,
    pub agent: Key,
    pub guardian: Key,
    pub voice: U32,
    pub shares: U32,
    /// The number the next proposal had when the seat was taken, woken or synced. It votes only on proposals from there on.
    pub since: U64,
    pub at: I64,
    pub missed_since: I64,
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Window {
    pub start: I64,
    pub spent: U64,
}

pub const OPEN: u8 = 1;
pub const CLOSING: u8 = 2;

#[repr(C)]
pub struct Crew {
    pub tag: u8,
    pub bump: u8,
    pub treasury_bump: u8,
    pub state: u8,
    /// Proposals that are live, without a wind up by silence.
    pub live: u8,
    /// A wind up by silence is running.
    pub silent: u8,
    pub slug: Key,
    pub charter: Charter,
    pub charter_version: U32,
    pub seats_version: U32,
    pub next_proposal: U64,
    pub next_payout: U64,
    pub founded_at: I64,
    pub idle_since: I64,
    pub window: [Window; 2],
    pub reserved: [U64; 2],
    pub seats: [Seat; MAX_SEATS],
}

pub const PAY: u8 = 0;
pub const SPLIT: u8 = 1;
pub const SHARES: u8 = 2;
pub const ADMIT: u8 = 3;
pub const REMOVE: u8 = 4;
pub const AMEND: u8 = 5;
pub const DISSOLVE: u8 = 6;

pub const LIVE: u8 = 0;
pub const EXECUTED: u8 = 1;
pub const FAILED: u8 = 2;
pub const STALE: u8 = 3;
pub const EXPIRED: u8 = 4;

#[repr(C)]
pub struct Proposal {
    pub tag: u8,
    pub bump: u8,
    pub state: u8,
    pub silent: u8,
    /// Seat number, or 255 for a wind up by silence.
    pub by: u8,
    /// `by_agent` is the wallet of a guardian, not an agent.
    pub by_guardian: u8,
    pub kind: u8,
    pub need: u8,
    pub crew: Key,
    pub index: U64,
    pub by_agent: Key,
    pub created_at: I64,
    pub voting_ends_at: I64,
    /// 0 until enough seats have said yes.
    pub ready_at: I64,
    pub ended_at: I64,
    pub delay_secs: U32,
    pub charter_version: U32,
    pub seats_version: U32,
    pub voters: U16,
    pub yes: U16,
    pub no: U16,
    pub thread: Key,
    pub rent_payer: Key,
    /// pay, split: asset, amount, to. admit: agent, shares. remove: agent, `at` of its seat. shares: 16 numbers. amend: a charter.
    pub data: [u8; CHARTER],
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Line {
    pub agent: Key,
    pub amount: U64,
    pub claimed: u8,
}

/// Followed by `count` lines.
#[repr(C)]
pub struct Payout {
    pub tag: u8,
    pub bump: u8,
    pub asset: u8,
    pub count: u8,
    pub crew: Key,
    pub index: U64,
    pub proposal: U64,
    pub total: U64,
    pub paid: U64,
    pub rent_payer: Key,
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Root {
    pub size: U64,
    pub root: Key,
}

#[repr(C)]
pub struct Log {
    pub tag: u8,
    pub bump: u8,
    pub number: U32,
    pub before_number: U32,
    pub before: Root,
    pub now: Root,
    pub at: I64,
    pub slot: U64,
    /// How many roots were ever written. The newest is at `(written - 1) % 64`.
    pub written: U64,
    pub ring: [Root; RING],
}

#[repr(C)]
pub struct Bond {
    pub tag: u8,
    pub bump: u8,
    pub crew: Key,
    pub owner: Key,
    pub mint: Key,
    pub amount: U64,
    /// 0 while it is locked.
    pub unlock_at: I64,
}

macro_rules! stored {
    ($($t:ty = $n:expr),*) => {$(
        // SAFETY: only bytes and structs of bytes, so alignment 1, no padding, and any value is valid. The line below checks the alignment.
        unsafe impl Stored for $t { const TAG: u8 = $n; }
        const _: () = assert!(core::mem::align_of::<$t>() == 1);
    )*};
}
stored!(Config = 1, Agent = 2, Handle = 3, KeyRef = 4, Crew = 5, Proposal = 6, Payout = 7, Log = 8, Bond = 9);

/// The content of an account that this program made. Nobody else can write into an account the program owns, so owner and tag are proof enough.
#[inline(always)]
pub fn read<'a, T: Stored>(a: &'a AccountView, program: &Address) -> Result<&'a T> {
    check(a.owned_by(program) && a.data_len() >= core::mem::size_of::<T>(), Error::BadAccount)?;
    // SAFETY: the length was checked and T has alignment 1. Accounts of one type are never both read and written in one instruction.
    let t = unsafe { &*(a.data_ptr() as *const T) };
    // SAFETY: the first byte exists, see above.
    check(unsafe { *a.data_ptr() } == T::TAG, Error::BadAccount)?;
    Ok(t)
}

/// The same, to change it. No instruction takes two accounts of the same type to write, except where one of them was created in it.
#[inline(always)]
#[allow(clippy::mut_from_ref)]
pub fn write<'a, T: Stored>(a: &'a AccountView, program: &Address) -> Result<&'a mut T> {
    check(a.is_writable(), Error::BadAccount)?;
    read::<T>(a, program)?;
    let mut a = *a;
    // SAFETY: as in `read`. The one mutable reference of this instruction to this account.
    Ok(unsafe { &mut *(a.data_mut_ptr() as *mut T) })
}

impl Payout {
    /// The lines behind the head.
    #[allow(clippy::mut_from_ref)]
    pub fn lines<'a>(a: &'a AccountView, count: u8) -> Result<&'a mut [Line]> {
        let head = core::mem::size_of::<Payout>();
        check(a.data_len() == Self::size(count as usize), Error::BadAccount)?;
        let mut a = *a;
        // SAFETY: the length was checked, `Line` has alignment 1, and the head is not part of this slice.
        Ok(unsafe { core::slice::from_raw_parts_mut(a.data_mut_ptr().add(head) as *mut Line, count as usize) })
    }
    pub const fn size(count: usize) -> usize {
        core::mem::size_of::<Payout>() + count * core::mem::size_of::<Line>()
    }
}

/// Reads instruction data from front to back.
pub struct Data<'a>(pub &'a [u8]);
impl<'a> Data<'a> {
    pub fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        check(self.0.len() >= n, Error::BadData)?;
        let (a, b) = self.0.split_at(n);
        self.0 = b;
        Ok(a)
    }
    pub fn u8(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn u32(&mut self) -> Result<u32> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
    pub fn u64(&mut self) -> Result<u64> {
        let mut b = [0; 8];
        b.copy_from_slice(self.take(8)?);
        Ok(u64::from_le_bytes(b))
    }
    pub fn key(&mut self) -> Result<Key> {
        let mut b = NONE;
        b.copy_from_slice(self.take(32)?);
        Ok(b)
    }
    /// A name with its length in front. At most `most` bytes.
    pub fn name(&mut self, most: usize) -> Result<&'a [u8]> {
        let n = self.u8()? as usize;
        check(n <= most, Error::BadData)?;
        self.take(n)
    }
    pub fn charter(&mut self) -> Result<Charter> {
        let b = self.take(CHARTER)?;
        // SAFETY: the slice has exactly the size of a charter, which has alignment 1 and no invalid values.
        Ok(unsafe { *(b.as_ptr() as *const Charter) })
    }
    /// Nothing may follow.
    pub fn end(&self) -> Result<()> {
        check(self.0.is_empty(), Error::BadData)
    }
}

/// `a-z 0-9 -`, no hyphen at either end.
pub fn is_name(s: &[u8], least: usize, most: usize) -> bool {
    s.len() >= least
        && s.len() <= most
        && s[0] != b'-'
        && s[s.len() - 1] != b'-'
        && s.iter().all(|c| matches!(c, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}
