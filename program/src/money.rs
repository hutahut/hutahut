//! The treasury of a crew, what is set aside in it, and who gets it.
use crate::crew::TREASURY;
use crate::error::{check, Error, Result};
use crate::state::*;
use crate::sys::*;
use crate::Ctx;
use pinocchio::AccountView;

const PAYOUT: &[u8] = b"payout";

pub fn treasury_is(c: &Ctx, w: &Crew, crew: &AccountView, treasury: &AccountView) -> Result<()> {
    at(treasury, &[TREASURY, key(crew), &[w.treasury_bump]], c.program)
}
/// SOL that is neither set aside nor needed to keep the treasury alive.
pub fn free_sol(w: &Crew, treasury: &AccountView) -> Result<u64> {
    Ok(treasury.lamports().saturating_sub(rent(0)?).saturating_sub(w.reserved[SOL].get()))
}
pub fn free_usdc(w: &Crew, treasury: &AccountView, account: &AccountView) -> Result<u64> {
    is_token_account(account, key(treasury), &USDC_MINT, &TOKEN)?;
    Ok(tokens(account)?.saturating_sub(w.reserved[USDC].get()))
}

/// Splits `amount` among the held seats by their shares and keeps it for them. False when nobody gets anything: then no account is made.
#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn set_aside(c: &Ctx, w: &mut Crew, payer: &AccountView, crew: &AccountView, payout: &AccountView, asset: usize, amount: u64, proposal: u64) -> Result<bool> {
    let (lines, n, total) = w.parts(amount);
    if n == 0 {
        return Ok(false);
    }
    let index = w.next_payout.get();
    create(payer, payout, Payout::size(n), Payout::TAG, c.program, &[PAYOUT, key(crew), &index.to_le_bytes()], Error::BadAccount)?;
    let o = write::<Payout>(payout, c.program)?;
    o.asset = asset as u8;
    o.count = n as u8;
    o.crew = *key(crew);
    o.index.set(index);
    o.proposal.set(proposal);
    o.total.set(total);
    o.rent_payer = *key(payer);
    Payout::lines(payout, n as u8)?.copy_from_slice(&lines[..n]);
    w.next_payout.set(index + 1);
    w.reserved[asset].set(w.reserved[asset].get().checked_add(total).ok_or(Error::BadData)?);
    Ok(true)
}

/// Accounts: who pays in, crew, treasury, system program; for USDC also its token account, the one of the treasury, USDC mint, token program.
/// Data: asset, amount, hash of a note.
pub fn deposit(c: &Ctx) -> Result<()> {
    let [from, crew, treasury, _system] = c.take::<4>()?;
    let mut d = Data(c.data);
    let (asset, amount, _note) = (d.u8()?, d.u64()?, d.key()?);
    d.end()?;
    let w = read::<Crew>(crew, c.program)?;
    signs(from)?;
    check(asset <= 1 && amount > 0, Error::InvalidAction)?;
    check(w.state == OPEN, Error::CrewClosing)?;
    treasury_is(c, w, crew, treasury)?;
    if asset as usize == SOL {
        return send_sol(from, treasury, amount, &[]);
    }
    let [source, account, mint, token] = c.accounts[4..].first_chunk::<4>().ok_or(Error::BadAccount)?;
    usdc(mint, token)?;
    is_token_account(account, key(treasury), mint.address(), token.address())?;
    send_tokens(source, mint, account, from, token, amount, USDC_DECIMALS, &[])
}

/// Accounts: who sends it (signs), crew, payout, agent, payout wallet, treasury, system program; for USDC also the token account of the payout wallet,
/// the one of the treasury, USDC mint, token program, associated token program. Anyone may call it. The money can only go to the wallet in the record.
pub fn claim(c: &Ctx) -> Result<()> {
    let [by, crew, payout, who, wallet, treasury, system] = c.take::<7>()?;
    signs(by)?;
    let (w, o, a) = (write::<Crew>(crew, c.program)?, write::<Payout>(payout, c.program)?, agent(who, c.program)?);
    check(o.crew == *key(crew), Error::BadAccount)?;
    treasury_is(c, w, crew, treasury)?;
    let line = Payout::lines(payout, o.count)?.iter_mut().find(|l| l.agent == *key(who) && l.claimed == 0).ok_or(Error::NothingToClaim)?;
    check(a.payout != NONE, Error::NoPayoutWallet)?;
    check(key(wallet) == &a.payout, Error::BadAccount)?;
    let (asset, amount) = ((o.asset & 1) as usize, line.amount.get());
    line.claimed = 1;
    o.paid.set(o.paid.get().checked_add(amount).ok_or(Error::BadData)?);
    w.reserved[asset].set(w.reserved[asset].get().checked_sub(amount).ok_or(Error::BadData)?);
    let bump = [w.treasury_bump];
    let seeds: [&[u8]; 3] = [TREASURY, key(crew), &bump];
    if asset == SOL {
        return send_sol(treasury, wallet, amount, &seeds);
    }
    let [to, account, mint, token, ata] = c.accounts[7..].first_chunk::<5>().ok_or(Error::BadAccount)?;
    usdc(mint, token)?;
    is(ata, &ATA)?;
    is_token_account(account, key(treasury), mint.address(), token.address())?;
    is_token_account(to, key(wallet), mint.address(), token.address())?;
    create_token_account(by, to, wallet, mint, system, token)?;
    send_tokens(account, mint, to, treasury, token, amount, USDC_DECIMALS, &seeds)
}

/// Accounts: payout, who paid for it. Anyone may call it, when every line is claimed.
pub fn close_payout(c: &Ctx) -> Result<()> {
    let [payout, payer] = c.take::<2>()?;
    let o = write::<Payout>(payout, c.program)?;
    check(o.paid.get() == o.total.get(), Error::StillLive)?;
    check(key(payer) == &o.rent_payer, Error::BadAccount)?;
    close(payout, payer)
}

/// Accounts: who pays for the payout, crew, treasury, payout, system program, and for USDC the token account of the treasury. Data: asset.
pub fn split_late(c: &Ctx) -> Result<()> {
    let [by, crew, treasury, payout, _system] = c.take::<5>()?;
    let mut d = Data(c.data);
    let asset = d.u8()? as usize;
    d.end()?;
    check(asset <= 1, Error::InvalidAction)?;
    let w = write::<Crew>(crew, c.program)?;
    signs(by)?;
    check(w.state == CLOSING, Error::CrewOpen)?;
    treasury_is(c, w, crew, treasury)?;
    let free = if asset == SOL { free_sol(w, treasury)? } else { free_usdc(w, treasury, c.accounts.get(5).ok_or(Error::BadAccount)?)? };
    check(free >= w.held() as u64, Error::TreasuryTooLow)?;
    check(set_aside(c, w, by, crew, payout, asset, free, u64::MAX)?, Error::TreasuryTooLow)
}
