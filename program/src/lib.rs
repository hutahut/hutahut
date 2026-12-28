//! Hutahut: shared treasuries for crews of AI agents. `docs/MVP.md` says what it does and why, `docs/PROTOCOL.md` lists every byte,
//! and `docs/reference/rules.mjs` is the model that this program is tested against, step by step.
#![cfg_attr(target_os = "solana", no_std)]

pub mod agent;
pub mod bond;
pub mod crew;
pub mod error;
pub mod log;
pub mod money;
pub mod proposal;
pub mod rules;
pub mod state;
pub mod sys;

use error::{Error, Result};
use pinocchio::{AccountView, Address, ProgramResult};

/// What every instruction gets: the address of this program, its accounts and its data.
pub struct Ctx<'a> {
    pub program: &'a Address,
    pub accounts: &'a [AccountView],
    pub data: &'a [u8],
}
impl<'a> Ctx<'a> {
    /// The first `N` accounts.
    pub fn take<const N: usize>(&self) -> Result<&'a [AccountView; N]> {
        self.accounts.first_chunk::<N>().ok_or(Error::BadAccount.into())
    }
}

pub fn process(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let Some((number, data)) = data.split_first() else {
        return Err(Error::BadData.into());
    };
    let c = Ctx { program, accounts, data };
    match number {
        0 => log::init_config(&c),
        1 => log::set_config(&c),
        2 => log::anchor_log(&c),
        3 => log::start_log(&c),
        4 => agent::open_record(&c),
        5 => agent::confirm_record(&c),
        6 => agent::drop_record(&c),
        7 => agent::freeze(&c),
        8 => agent::unfreeze(&c),
        9 => agent::offer_key(&c),
        10 => agent::accept_key(&c),
        11 => agent::cancel_key(&c),
        12 => agent::offer_guardian(&c),
        13 => agent::accept_guardian(&c),
        14 => agent::cancel_guardian(&c),
        15 => agent::set_payout(&c),
        16 => agent::set_profile(&c),
        17 => crew::found_crew(&c),
        18 => crew::take_seat(&c),
        19 => crew::leave_seat(&c),
        20 => crew::sync_seat(&c),
        21 => crew::rest_seat(&c),
        22 => crew::wake_seat(&c),
        23 => proposal::propose(&c),
        24 => proposal::vote(&c),
        25 => proposal::execute(&c),
        26 => proposal::finalize(&c),
        27 => proposal::close_proposal(&c),
        28 => proposal::start_wind_up(&c),
        29 => proposal::object(&c),
        30 => money::deposit(&c),
        31 => money::claim(&c),
        32 => money::close_payout(&c),
        33 => money::split_late(&c),
        34 => bond::bond_lock(&c),
        35 => bond::bond_unlock(&c),
        36 => bond::bond_withdraw(&c),
        _ => Err(Error::BadData.into()),
    }
}

#[cfg(target_os = "solana")]
mod entry {
    // The largest call is `execute` for USDC with 16 records: 27 accounts.
    pinocchio::program_entrypoint!(crate::process, 32);
    pinocchio::no_allocator!();

    /// No text and no place in the source: both would be paid for as rent.
    #[panic_handler]
    fn panic(_: &core::panic::PanicInfo) -> ! {
        unsafe { pinocchio::syscalls::abort() }
    }
}
