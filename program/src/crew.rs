//! Crews and their seats.
use crate::agent::key_signs;
use crate::error::{check, Error, Result};
use crate::state::*;
use crate::sys::*;
use crate::Ctx;

pub const CREW: &[u8] = b"crew";
pub const TREASURY: &[u8] = b"treasury";
const FIRST_SHARES: u32 = 100;

/// Accounts: founder key, payer, founder agent, crew, treasury, USDC mint, USDC account of the treasury, token program, associated token program,
/// system program, then up to 7 agents that are invited. Data: slug, charter.
pub fn found_crew(c: &Ctx) -> Result<()> {
    let [k, payer, founder, crew, treasury, mint, account, token, ata, system] = c.take::<10>()?;
    let invited = &c.accounts[10..];
    let mut d = Data(c.data);
    let (slug, charter) = (d.name(32)?, d.charter()?);
    d.end()?;
    let f = agent(founder, c.program)?;
    key_signs(k, f)?;
    check(is_name(slug, 3, 32), Error::SlugInvalid)?;
    check(invited.len() <= 7, Error::TooManyInvites)?;
    charter.check()?;
    check(charter.require_guardian == 0 || f.guardian != NONE, Error::GuardianRequired)?;
    usdc(mint, token)?;
    is(ata, &ATA)?;
    let now = now()?;
    create(payer, crew, core::mem::size_of::<Crew>(), Crew::TAG, c.program, &[CREW, slug], Error::SlugTaken)?;
    let bump = expect(treasury, &[TREASURY, key(crew)], c.program)?;
    fund(payer, treasury, 0, 0)?;
    is_token_account(account, key(treasury), mint.address(), token.address())?;
    create_token_account(payer, account, treasury, mint, system, token)?;

    let w = write::<Crew>(crew, c.program)?;
    w.treasury_bump = bump;
    w.state = OPEN;
    w.slug[..slug.len()].copy_from_slice(slug);
    w.charter = charter;
    w.charter_version.set(1);
    w.founded_at.set(now);
    w.idle_since.set(now);
    w.window = [Window { start: I64::of(now), spent: U64::of(0) }; 2];
    w.seats[0] = w.new_seat(key(founder), f, FIRST_SHARES, now, SEATED);
    for (i, a) in invited.iter().enumerate() {
        check(w.find(key(a)).is_none(), Error::AlreadySeated)?;
        w.seats[i + 1] = w.new_seat(key(a), agent(a, c.program)?, FIRST_SHARES, now, OFFERED);
    }
    Ok(())
}

/// Accounts: agent key, agent, crew.
pub fn take_seat(c: &Ctx) -> Result<()> {
    let [k, who, crew] = c.take::<3>()?;
    let (a, w, now) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?, now()?);
    check(w.state == OPEN, Error::CrewClosing)?;
    check(a.state != PENDING, Error::AgentNotActive)?;
    let i = w.find(key(who)).filter(|i| w.seats[*i].state == OFFERED).ok_or(Error::NoOffer)?;
    check(!w.seats[i].offer_is_over(now), Error::OfferExpired)?;
    key_signs(k, a)?;
    w.guardian_rule(a, i)?;
    w.seats[i] = w.new_seat(key(who), a, w.seats[i].shares.get(), now, SEATED);
    w.seats_changed();
    Ok(())
}
/// Accounts: agent key, agent, crew. Also turns down an invitation.
pub fn leave_seat(c: &Ctx) -> Result<()> {
    let [k, who, crew] = c.take::<3>()?;
    let (a, w) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?);
    let i = w.find(key(who)).ok_or(Error::NoSeat)?;
    check(w.state == OPEN, Error::CrewClosing)?;
    key_signs(k, a)?;
    check(w.seats[i].state == OFFERED || w.held() > 1, Error::LastSeat)?;
    w.seats[i].state = EMPTY;
    w.seats[i].agent = NONE;
    w.seats_changed();
    Ok(())
}
/// Accounts: agent, crew. Anyone may call it. Votes from before the change stay void.
pub fn sync_seat(c: &Ctx) -> Result<()> {
    let [who, crew] = c.take::<2>()?;
    let (a, w) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?);
    let i = w.find(key(who)).ok_or(Error::NoSeat)?;
    if w.seats[i].voice.get() == a.voice.get() {
        return Ok(());
    }
    w.guardian_rule(a, i)?;
    w.seats[i].since = w.next_proposal;
    w.seats[i].voice = a.voice;
    w.seats[i].guardian = a.guardian;
    Ok(())
}
/// Accounts: agent, crew. Anyone may call it. At least half of the held seats always stay awake.
pub fn rest_seat(c: &Ctx) -> Result<()> {
    let [who, crew] = c.take::<2>()?;
    let (w, now) = (write::<Crew>(crew, c.program)?, now()?);
    let i = w.find(key(who)).filter(|i| w.seats[*i].state == SEATED).ok_or(Error::NoSeat)?;
    let s = &w.seats[i];
    check(s.missed >= REST_MISSED && now >= s.missed_since.get() + w.charter.rest_after_days.get() as i64 * DAY, Error::SeatNotIdle)?;
    check((w.awake() - 1) * 2 >= w.held(), Error::TooManyResting)?;
    w.seats[i].state = RESTING;
    Ok(())
}
/// Accounts: agent key, agent, crew. Wakes a resting seat, and clears the missed count of one that is awake.
pub fn wake_seat(c: &Ctx) -> Result<()> {
    let [k, who, crew] = c.take::<3>()?;
    let (a, w) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?);
    let i = w.find(key(who)).filter(|i| w.seats[*i].is_held()).ok_or(Error::NoSeat)?;
    key_signs(k, a)?;
    if w.seats[i].state == RESTING {
        w.seats[i].state = SEATED;
        w.seats[i].since = w.next_proposal;
    }
    w.seats[i].missed = 0;
    Ok(())
}
