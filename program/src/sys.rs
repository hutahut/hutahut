//! What the program asks of the runtime, the system program and the token programs. It calls nobody else.
use crate::error::{check, Error, Result};
use crate::state::{read, Key, Stored};
use pinocchio::{
    cpi::{invoke_signed_with_bounds, Seed, Signer},
    instruction::{InstructionAccount, InstructionView},
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    AccountView, Address,
};

pub const SYSTEM: Address = Address::from_str_const("11111111111111111111111111111111");
pub const TOKEN: Address = Address::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022: Address = Address::from_str_const("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
pub const ATA: Address = Address::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
pub const LOADER: Address = Address::from_str_const("BPFLoaderUpgradeab1e11111111111111111111111");
#[cfg(not(feature = "devnet"))]
pub const USDC_MINT: Address = Address::from_str_const("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
#[cfg(feature = "devnet")]
pub const USDC_MINT: Address = Address::from_str_const("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
pub const USDC_DECIMALS: u8 = 6;

/// SHA-256 of the parts, one after the other.
pub fn sha256(parts: &[&[u8]]) -> Key {
    #[cfg(target_os = "solana")]
    {
        let mut out = core::mem::MaybeUninit::<Key>::uninit();
        // SAFETY: a slice of slices has the layout the call expects, and it writes all 32 bytes.
        unsafe {
            pinocchio::syscalls::sol_sha256(parts.as_ptr() as *const u8, parts.len() as u64, out.as_mut_ptr() as *mut u8);
            out.assume_init()
        }
    }
    #[cfg(not(target_os = "solana"))]
    {
        let _ = parts;
        unimplemented!("the tests run the compiled program")
    }
}

pub fn now() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp)
}
pub fn slot() -> Result<u64> {
    Ok(Clock::get()?.slot)
}
/// Lamports that keep an account of this size alive.
pub fn rent(size: usize) -> Result<u64> {
    Rent::get()?.try_minimum_balance(size)
}

pub fn key(a: &AccountView) -> &Key {
    a.address().as_array()
}
pub fn signs(a: &AccountView) -> Result<()> {
    check(a.is_signer(), Error::BadAccount)
}
pub fn is(a: &AccountView, address: &Address) -> Result<()> {
    check(a.address() == address, Error::BadAccount)
}

/// Finds the address of `seeds`, compares it with the account that was given and returns the bump.
pub fn expect(a: &AccountView, seeds: &[&[u8]], program: &Address) -> Result<u8> {
    let (address, bump) = Address::find_program_address(seeds, program);
    is(a, &address)?;
    Ok(bump)
}
/// The same with a bump that is known.
pub fn at(a: &AccountView, seeds: &[&[u8]], program: &Address) -> Result<()> {
    let address = Address::create_program_address(seeds, program).map_err(|_| Error::BadAccount)?;
    is(a, &address)
}

const MOST: usize = 7;
/// Calls another program. `accounts` are passed as `(view, writable, signer)`. No `seeds`: nobody but the signers of the transaction signs.
pub fn call(program: &Address, accounts: &[(&AccountView, bool, bool)], data: &[u8], seeds: &[&[u8]]) -> Result<()> {
    check(!accounts.is_empty() && accounts.len() <= MOST && seeds.len() <= 4, Error::BadAccount)?;
    let mut metas: [InstructionAccount; MOST] = core::array::from_fn(|_| InstructionAccount::readonly(&SYSTEM));
    let mut views: [&AccountView; MOST] = [accounts[0].0; MOST];
    for (i, (a, w, s)) in accounts.iter().enumerate() {
        metas[i] = InstructionAccount::new(a.address(), *w, *s);
        views[i] = a;
    }
    let instruction = InstructionView { program_id: program, accounts: &metas[..accounts.len()], data };
    let mut parts: [Seed; 4] = core::array::from_fn(|_| Seed::from(&[][..]));
    for (p, s) in parts.iter_mut().zip(seeds) {
        *p = Seed::from(*s);
    }
    let signer = [Signer::from(&parts[..seeds.len()])];
    invoke_signed_with_bounds::<MOST, _>(&instruction, &views[..accounts.len()], &signer[..!seeds.is_empty() as usize])
}

/// SOL from an account that signs, or from one of our addresses if `seeds` are given.
pub fn send_sol(from: &AccountView, to: &AccountView, lamports: u64, seeds: &[&[u8]]) -> Result<()> {
    let mut data = [0u8; 12];
    data[0] = 2;
    data[4..].copy_from_slice(&lamports.to_le_bytes());
    call(&SYSTEM, &[(from, true, true), (to, true, false)], &data, seeds)
}
/// Gives `a` what it needs to stay alive with `size` bytes and `more` lamports on top.
pub fn fund(payer: &AccountView, a: &AccountView, size: usize, more: u64) -> Result<()> {
    let missing = rent(size)?.checked_add(more).ok_or(Error::BadData)?.saturating_sub(a.lamports());
    if missing > 0 {
        signs(payer)?;
        send_sol(payer, a, missing, &[])?;
    }
    Ok(())
}
/// Allocates and hands over an address of ours that has its lamports already. `beside` is passed along when its lamports were changed by hand before:
/// the runtime compares the sums of what it is shown.
fn claim_address(a: &AccountView, size: usize, program: &Address, seeds: &[&[u8]], beside: Option<&AccountView>) -> Result<()> {
    let mut allocate = [0u8; 12];
    allocate[0] = 8;
    allocate[4..].copy_from_slice(&(size as u64).to_le_bytes());
    match beside {
        Some(b) => call(&SYSTEM, &[(a, true, true), (b, true, false)], &allocate, seeds)?,
        None => call(&SYSTEM, &[(a, true, true)], &allocate, seeds)?,
    }
    let mut assign = [0u8; 36];
    assign[0] = 1;
    assign[4..].copy_from_slice(program.as_ref());
    call(&SYSTEM, &[(a, true, true)], &assign, seeds)
}

/// Creates one of our accounts and writes its tag. Anybody can send lamports to an address in advance, and then the system instruction
/// `CreateAccount` fails. So: what is missing, allocate, assign. `taken` is the answer when the account exists.
#[inline(never)]
pub fn create(payer: &AccountView, a: &AccountView, size: usize, tag: u8, program: &Address, seeds: &[&[u8]], taken: Error) -> Result<u8> {
    let bump = expect(a, seeds, program)?;
    check(a.owned_by(&SYSTEM), taken)?;
    fund(payer, a, size, 0)?;
    with_bump(seeds, bump, |s| claim_address(a, size, program, s, None))?;
    put_tag(a, tag, bump);
    Ok(bump)
}
/// Creates an account with lamports that wait in another account of ours.
#[inline(never)]
pub fn create_from(source: &AccountView, a: &AccountView, size: usize, tag: u8, program: &Address, seeds: &[&[u8]], taken: Error) -> Result<()> {
    let bump = expect(a, seeds, program)?;
    check(a.owned_by(&SYSTEM), taken)?;
    let missing = rent(size)?.saturating_sub(a.lamports());
    move_lamports(source, a, missing)?;
    with_bump(seeds, bump, |s| claim_address(a, size, program, s, Some(source)))?;
    put_tag(a, tag, bump);
    Ok(())
}
fn with_bump<T>(seeds: &[&[u8]], bump: u8, f: impl FnOnce(&[&[u8]]) -> Result<T>) -> Result<T> {
    let b = [bump];
    let mut all: [&[u8]; 4] = [&[]; 4];
    check(seeds.len() < 4, Error::BadData)?;
    all[..seeds.len()].copy_from_slice(seeds);
    all[seeds.len()] = &b;
    f(&all[..seeds.len() + 1])
}
/// The tag, and the bump where the account keeps one.
fn put_tag(a: &AccountView, tag: u8, bump: u8) {
    use crate::state::{Handle, KeyRef};
    let mut a = *a;
    // SAFETY: the account was just made with at least two bytes and nothing else refers to it.
    let d = unsafe { a.borrow_unchecked_mut() };
    d[0] = tag;
    if tag != Handle::TAG && tag != KeyRef::TAG {
        d[1] = bump;
    }
}

/// Moves lamports out of an account of ours.
pub fn move_lamports(from: &AccountView, to: &AccountView, lamports: u64) -> Result<()> {
    check(from.address() != to.address(), Error::BadAccount)?;
    let (mut from, mut to) = (*from, *to);
    from.set_lamports(from.lamports().checked_sub(lamports).ok_or(Error::BadAccount)?);
    to.set_lamports(to.lamports().checked_add(lamports).ok_or(Error::BadAccount)?);
    Ok(())
}
/// Closes an account of ours. Everything in it goes to `to`.
pub fn close(a: &AccountView, to: &AccountView) -> Result<()> {
    check(to.is_writable(), Error::BadAccount)?;
    move_lamports(a, to, a.lamports())?;
    let mut a = *a;
    a.close()
}

// ---------- tokens ----------

/// Is this the associated token account of `owner` for `mint`?
pub fn is_token_account(a: &AccountView, owner: &Key, mint: &Address, token: &Address) -> Result<()> {
    let (address, _) = Address::find_program_address(&[owner, token.as_ref(), mint.as_ref()], &ATA);
    check(a.address() == &address, Error::WrongAsset)
}
/// What is in a token account.
pub fn tokens(a: &AccountView) -> Result<u64> {
    check((a.owned_by(&TOKEN) || a.owned_by(&TOKEN_2022)) && a.data_len() >= 165, Error::WrongAsset)?;
    // SAFETY: the length was checked, and nothing writes to it while this instruction reads.
    let d = unsafe { a.borrow_unchecked() };
    let mut b = [0; 8];
    b.copy_from_slice(&d[64..72]);
    Ok(u64::from_le_bytes(b))
}
/// Creates the associated token account unless it exists. The other program checks the address and the owner.
#[inline(never)]
pub fn create_token_account(payer: &AccountView, a: &AccountView, owner: &AccountView, mint: &AccountView, system: &AccountView, token: &AccountView) -> Result<()> {
    is(system, &SYSTEM)?;
    call(&ATA, &[(payer, true, true), (a, true, false), (owner, false, false), (mint, false, false), (system, false, false), (token, false, false)], &[1], &[])
}
#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn send_tokens(from: &AccountView, mint: &AccountView, to: &AccountView, owner: &AccountView, token: &AccountView, amount: u64, decimals: u8, seeds: &[&[u8]]) -> Result<()> {
    check(token.address() == &TOKEN || token.address() == &TOKEN_2022, Error::WrongAsset)?;
    let mut data = [0u8; 10];
    data[0] = 12; // TransferChecked
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    data[9] = decimals;
    call(token.address(), &[(from, true, false), (mint, false, false), (to, true, false), (owner, false, true)], &data, seeds)
}
/// The USDC mint of this build and the token program it belongs to.
pub fn usdc(mint: &AccountView, token: &AccountView) -> Result<()> {
    check(mint.address() == &USDC_MINT && token.address() == &TOKEN, Error::WrongAsset)
}

/// Reads an agent record.
pub fn agent<'a>(a: &'a AccountView, program: &Address) -> Result<&'a crate::state::Agent> {
    read(a, program)
}
