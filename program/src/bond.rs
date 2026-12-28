//! Bonds: tokens that somebody locks so that a crew is listed. Nobody can take them away.
use crate::error::{check, Error, Result};
use crate::state::*;
use crate::sys::*;
use crate::Ctx;
use pinocchio::AccountView;

const BOND: &[u8] = b"bond";
const METADATA_POINTER: u16 = 18;
const TOKEN_METADATA: u16 = 19;

/// A mint without a freeze authority and, under Token-2022, without an extension that could change or block a balance. Returns its decimals.
pub fn mint_is_plain(m: &AccountView) -> Result<u8> {
    let new = m.owned_by(&TOKEN_2022);
    check((new || m.owned_by(&TOKEN)) && m.data_len() >= 82, Error::MintNotAllowed)?;
    // SAFETY: the length was checked, and this instruction does not write to a mint.
    let d = unsafe { m.borrow_unchecked() };
    check(d[45] == 1 && d[46..50] == [0; 4], Error::MintNotAllowed)?; // initialised, no freeze authority
    if new && d.len() > 82 {
        check(d.len() > 166 && d[165] == 1, Error::MintNotAllowed)?;
        let mut at = 166;
        while at + 4 <= d.len() {
            let kind = u16::from_le_bytes([d[at], d[at + 1]]);
            if kind == 0 {
                break;
            }
            check(kind == METADATA_POINTER || kind == TOKEN_METADATA, Error::MintNotAllowed)?;
            at += 4 + u16::from_le_bytes([d[at + 2], d[at + 3]]) as usize;
        }
    } else {
        check(d.len() == 82, Error::MintNotAllowed)?;
    }
    Ok(d[44])
}

/// Accounts: owner (signs, pays), config, crew, bond, token account of the bond, token account of the owner, mint, token program,
/// associated token program, system program. Data: amount. A bond that was being taken back is locked again.
pub fn bond_lock(c: &Ctx) -> Result<()> {
    let [owner, config, crew, bond, account, source, mint, token, ata, system] = c.take::<10>()?;
    let mut d = Data(c.data);
    let amount = d.u64()?;
    d.end()?;
    signs(owner)?;
    let g = read::<Config>(config, c.program)?;
    read::<Crew>(crew, c.program)?;
    check(g.bond_mint != NONE && key(mint) == &g.bond_mint && mint.owned_by(token.address()), Error::MintNotAllowed)?;
    check(amount > 0, Error::InvalidAction)?;
    is(ata, &ATA)?;
    let decimals = mint_is_plain(mint)?;
    if bond.owned_by(&SYSTEM) {
        create(owner, bond, core::mem::size_of::<Bond>(), Bond::TAG, c.program, &[BOND, key(crew), key(owner)], Error::BadAccount)?;
        let b = write::<Bond>(bond, c.program)?;
        b.crew = *key(crew);
        b.owner = *key(owner);
        b.mint = *key(mint);
    }
    let b = write::<Bond>(bond, c.program)?;
    check(b.crew == *key(crew) && b.owner == *key(owner), Error::BadAccount)?;
    check(b.mint == *key(mint), Error::MintNotAllowed)?;
    is_token_account(account, key(bond), mint.address(), token.address())?;
    create_token_account(owner, account, bond, mint, system, token)?;
    let before = tokens(account)?;
    send_tokens(source, mint, account, owner, token, amount, decimals, &[])?;
    let came = tokens(account)?.checked_sub(before).ok_or(Error::BadAccount)?;
    b.amount.set(b.amount.get().checked_add(came).ok_or(Error::BadData)?);
    b.unlock_at.set(0);
    Ok(())
}
/// Accounts: owner, bond.
pub fn bond_unlock(c: &Ctx) -> Result<()> {
    let [owner, bond] = c.take::<2>()?;
    let b = write::<Bond>(bond, c.program)?;
    owns(owner, b)?;
    check(b.unlock_at.get() == 0, Error::WaitRunning)?;
    b.unlock_at.set(now()? + BOND_WAIT);
    Ok(())
}
/// Accounts: owner, bond, token account of the bond, token account of the owner, mint, token program. Gives everything back and closes both accounts.
pub fn bond_withdraw(c: &Ctx) -> Result<()> {
    let [owner, bond, account, to, mint, token] = c.take::<6>()?;
    let b = write::<Bond>(bond, c.program)?;
    owns(owner, b)?;
    check(b.unlock_at.get() != 0 && now()? >= b.unlock_at.get(), Error::WaitRunning)?;
    check(key(mint) == &b.mint && mint.owned_by(token.address()), Error::WrongAsset)?;
    is_token_account(account, key(bond), mint.address(), token.address())?;
    let (all, bump) = (tokens(account)?, [b.bump]);
    let seeds: [&[u8]; 4] = [BOND, &b.crew, &b.owner, &bump];
    // SAFETY: a mint has at least 82 bytes, and the token program checks the number again.
    let decimals = unsafe { mint.borrow_unchecked() }.get(44).copied().ok_or(Error::WrongAsset)?;
    send_tokens(account, mint, to, bond, token, all, decimals, &seeds)?;
    call(token.address(), &[(account, true, false), (owner, true, false), (bond, false, true)], &[9], &seeds)?; // CloseAccount
    close(bond, owner)
}
fn owns(owner: &AccountView, b: &Bond) -> Result<()> {
    signs(owner)?;
    check(key(owner) == &b.owner, Error::WrongAuthority)
}
