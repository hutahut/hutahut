//! Proposals: made, voted on, brought up to date, run.
use crate::crew::TREASURY;
use crate::error::{check, Error, Result};
use crate::money::{free_sol, free_usdc, set_aside, treasury_is};
use crate::rules::Voices;
use crate::state::*;
use crate::sys::*;
use crate::Ctx;
use pinocchio::AccountView;

const PROPOSAL: &[u8] = b"proposal";

/// The records among `accounts` that belong to seats of this crew.
fn voices(c: &Ctx, w: &Crew, accounts: &[AccountView]) -> Voices {
    let mut v: Voices = [None; MAX_SEATS];
    for a in accounts {
        if let (Some(i), Ok(r)) = (w.find(key(a)), read::<Agent>(a, c.program)) {
            v[i] = Some(r.voice.get());
        }
    }
    v
}
fn proposal_of<'a>(c: &Ctx, a: &'a AccountView, crew: &AccountView) -> Result<&'a mut Proposal> {
    let p = write::<Proposal>(a, c.program)?;
    check(p.crew == *key(crew), Error::BadAccount)?;
    Ok(p)
}

/// Accounts: agent key, payer, agent, crew, proposal, system program, and for `admit` the invited agent.
/// Data: hash of the post that explains it, kind, what the kind needs.
pub fn propose(c: &Ctx) -> Result<()> {
    let [k, payer, who, crew, proposal, _system] = c.take::<6>()?;
    let mut d = Data(c.data);
    let (thread, kind, now) = (d.key()?, d.u8()?, now()?);
    let (a, w) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?);
    check(w.state == OPEN, Error::CrewClosing)?;
    signs(k)?;
    check(key(k) == &a.key, Error::WrongKey)?;
    let me = w.may_act(key(who), a)?;
    check(w.live < MAX_LIVE && w.seats[me].live < MAX_LIVE_PER_SEAT, Error::TooManyLive)?;

    let mut data = [0u8; CHARTER];
    let mut target = None;
    match kind {
        PAY | SPLIT => {
            let (asset, amount) = (d.u8()?, d.u64()?);
            check(asset <= 1 && amount > 0, Error::InvalidAction)?;
            data[0] = asset;
            data[1..9].copy_from_slice(&amount.to_le_bytes());
            if kind == PAY {
                let to = d.key()?;
                let treasury = pinocchio::Address::create_program_address(&[TREASURY, key(crew), &[w.treasury_bump]], c.program).map_err(|_| Error::BadAccount)?;
                check(to != NONE && &to != treasury.as_array() && &to != key(crew), Error::InvalidAction)?;
                check(amount <= w.charter.cap_per_payment[asset as usize].get(), Error::OverPaymentCap)?;
                data[9..41].copy_from_slice(&to);
            } else {
                check(amount <= w.charter.cap_per_window[asset as usize].get(), Error::OverWindowCap)?;
            }
        }
        SHARES => data[..64].copy_from_slice(d.take(64)?),
        ADMIT => {
            let (t, shares) = (d.key()?, d.u32()?);
            let seated = w.find(&t).is_some_and(|i| !w.seats[i].offer_is_over(now));
            check(!seated, Error::AlreadySeated)?;
            let record = c.accounts.get(6).ok_or(Error::BadAccount)?;
            check(key(record) == &t, Error::BadAccount)?;
            agent(record, c.program)?;
            data[..32].copy_from_slice(&t);
            data[32..36].copy_from_slice(&shares.to_le_bytes());
        }
        REMOVE => {
            let t = d.key()?;
            let i = w.find(&t).filter(|i| *i != me).ok_or(Error::NoSeat)?;
            data[..32].copy_from_slice(&t);
            data[32..40].copy_from_slice(&w.seats[i].at.get().to_le_bytes());
            target = Some(i);
        }
        AMEND => {
            let bytes = d.take(CHARTER)?;
            Data(bytes).charter()?.check()?;
            data.copy_from_slice(bytes);
        }
        DISSOLVE => {}
        _ => return Err(Error::InvalidAction.into()),
    }
    d.end()?;

    let mut voters = 0u16;
    for (i, s) in w.seats.iter().enumerate() {
        if s.state == SEATED && Some(i) != target {
            voters |= 1 << i;
        }
    }
    let need = w.need_for(kind, target.map(|i| &w.seats[i].agent));
    check(need as u32 <= voters.count_ones(), Error::NotEnoughSeats)?;

    let p = open(c, w, payer, crew, proposal)?;
    p.by = me as u8;
    p.by_agent = *key(who);
    p.kind = kind;
    p.need = need;
    p.created_at.set(now);
    p.voting_ends_at.set(now + w.charter.voting_secs.get() as i64);
    p.delay_secs = if matches!(kind, AMEND | DISSOLVE) { w.charter.charter_delay_secs } else { w.charter.delay_secs };
    p.voters.set(voters);
    p.thread = thread;
    p.data = data;
    w.live += 1;
    w.seats[me].live += 1;
    Ok(())
}

/// Makes the account of the next proposal and fills in what every proposal has.
fn open<'a>(c: &Ctx, w: &mut Crew, payer: &AccountView, crew: &AccountView, proposal: &'a AccountView) -> Result<&'a mut Proposal> {
    let index = w.next_proposal.get();
    create(payer, proposal, core::mem::size_of::<Proposal>(), Proposal::TAG, c.program, &[PROPOSAL, key(crew), &index.to_le_bytes()], Error::BadAccount)?;
    let p = write::<Proposal>(proposal, c.program)?;
    p.crew = *key(crew);
    p.index.set(index);
    p.charter_version = w.charter_version;
    p.seats_version = w.seats_version;
    p.rent_payer = *key(payer);
    w.next_proposal.set(index + 1);
    Ok(p)
}

/// Accounts: agent key, agent, crew, proposal, then the records of every agent that said yes. Data: 1 for yes, 0 for no.
pub fn vote(c: &Ctx) -> Result<()> {
    let [k, who, crew, proposal] = c.take::<4>()?;
    let mut d = Data(c.data);
    let yes = d.u8()?;
    d.end()?;
    check(yes <= 1, Error::BadData)?;
    let (a, w, p) = (agent(who, c.program)?, write::<Crew>(crew, c.program)?, proposal_of(c, proposal, crew)?);
    signs(k)?;
    check(key(k) == &a.key, Error::WrongKey)?;
    let mut v = voices(c, w, &c.accounts[4..]);
    w.vote(key(who), a, p, yes == 1, now()?, &mut v)
}

/// Accounts: crew, proposal, then the records of every agent that said yes. Anyone may call it.
pub fn finalize(c: &Ctx) -> Result<()> {
    let [crew, proposal] = c.take::<2>()?;
    let (w, p) = (write::<Crew>(crew, c.program)?, proposal_of(c, proposal, crew)?);
    let v = voices(c, w, &c.accounts[2..]);
    w.finalize(p, now()?, &v)
}

/// Accounts: who runs it (signs, pays what has to be opened), crew, proposal, treasury, system program; what the action needs; then the records of
/// the agents that said yes. Anyone may call it.
///
/// pay in SOL: the payee. pay in USDC: the payee, its token account, the one of the treasury, USDC mint, token program, associated token program.
/// split: payout, and in USDC the token account of the treasury. dissolve: two payouts, the token account of the treasury.
/// admit: the agent. The others: nothing.
pub fn execute(c: &Ctx) -> Result<()> {
    let [by, crew, proposal, treasury, system] = c.take::<5>()?;
    let rest = &c.accounts[5..];
    let (w, p, now) = (write::<Crew>(crew, c.program)?, proposal_of(c, proposal, crew)?, now()?);
    signs(by)?;
    treasury_is(c, w, crew, treasury)?;
    let own = match (p.kind, p.asset()) {
        (PAY, SOL) => 1,
        (PAY, _) => 6,
        (SPLIT, SOL) | (ADMIT, _) => 1,
        (SPLIT, _) => 2,
        (DISSOLVE, _) => 3,
        _ => 0,
    };
    check(rest.len() >= own, Error::BadAccount)?;
    let (extra, records) = rest.split_at(own);
    w.may_run(p, now, &voices(c, w, records))?;
    let bump = [w.treasury_bump];
    let seeds: [&[u8]; 3] = [TREASURY, key(crew), &bump];
    match p.kind {
        PAY => {
            let (asset, amount) = (p.asset(), p.amount());
            let to = &extra[0];
            check(key(to) == p.to(), Error::BadAccount)?;
            // The payee is a wallet. Money for a token account would end where hardly anybody finds it again.
            check(!to.owned_by(&TOKEN) && !to.owned_by(&TOKEN_2022), Error::InvalidAction)?;
            if asset == SOL {
                w.spend(SOL, amount, free_sol(w, treasury)?, now, true)?;
                send_sol(treasury, to, amount, &seeds)?;
            } else {
                let [_, account, own, mint, token, ata] = extra.first_chunk::<6>().ok_or(Error::BadAccount)?;
                usdc(mint, token)?;
                is(ata, &ATA)?;
                w.spend(USDC, amount, free_usdc(w, treasury, own)?, now, true)?;
                is_token_account(account, key(to), mint.address(), token.address())?;
                create_token_account(by, account, to, mint, system, token)?;
                send_tokens(own, mint, account, treasury, token, amount, USDC_DECIMALS, &seeds)?;
            }
        }
        SPLIT => {
            let (asset, amount) = (p.asset(), p.amount());
            check(w.has_shares(), Error::NoShares)?;
            let free = if asset == SOL { free_sol(w, treasury)? } else { free_usdc(w, treasury, &extra[1])? };
            w.spend(asset, amount, free, now, false)?;
            set_aside(c, w, by, crew, &extra[0], asset, amount, p.index.get())?;
        }
        ADMIT => {
            let who = &extra[0];
            check(key(who) == p.target(), Error::BadAccount)?;
            let own = w.find(p.target());
            check(own.is_none_or(|i| w.seats[i].offer_is_over(now)), Error::AlreadySeated)?;
            let i = own.or_else(|| w.seats.iter().position(|s| s.state == EMPTY || s.offer_is_over(now))).ok_or(Error::CrewFull)?;
            w.seats[i] = w.new_seat(key(who), agent(who, c.program)?, p.admit_shares(), now, OFFERED);
            w.seats_changed();
        }
        REMOVE => {
            let i = w.find(p.target()).filter(|i| w.seats[*i].at.get() == p.target_at()).ok_or(Error::NoSeat)?;
            check(w.seats[i].state == OFFERED || w.held() > 1, Error::LastSeat)?;
            w.seats[i].state = EMPTY;
            w.seats[i].agent = NONE;
            w.seats_changed();
        }
        SHARES => {
            check(p.seats_version.get() == w.seats_version.get(), Error::SeatsChanged)?;
            for i in 0..MAX_SEATS {
                w.seats[i].shares.set(p.share(i));
            }
        }
        AMEND => {
            let next = p.charter();
            next.check()?;
            w.charter = next;
            w.charter_version.set(w.charter_version.get().checked_add(1).ok_or(Error::BadData)?);
        }
        DISSOLVE => {
            w.state = CLOSING;
            let free = [free_sol(w, treasury)?, free_usdc(w, treasury, &extra[2])?];
            let mut next = 0;
            for (asset, free) in free.into_iter().enumerate() {
                if set_aside(c, w, by, crew, &extra[next], asset, free, p.index.get())? {
                    next += 1;
                }
            }
        }
        _ => return Err(Error::BadData.into()),
    }
    w.idle_since.set(now);
    w.finish(p, EXECUTED, now);
    Ok(())
}

/// Accounts: proposal, who paid for it. Anyone may call it, 30 days after the end.
pub fn close_proposal(c: &Ctx) -> Result<()> {
    let [proposal, payer] = c.take::<2>()?;
    let p = write::<Proposal>(proposal, c.program)?;
    check(p.state != LIVE, Error::StillLive)?;
    check(now()? >= p.ended_at.get() + PROPOSAL_KEPT, Error::WaitRunning)?;
    check(key(payer) == &p.rent_payer, Error::BadAccount)?;
    close(proposal, payer)
}

/// Does this signer speak for a seat that is held now? The agent itself while it is active, or its guardian at any time.
/// Returns whether it is the guardian.
fn speaks_for(c: &Ctx, w: &Crew, signer: &AccountView, record: &AccountView) -> Result<bool> {
    signs(signer)?;
    let a = agent(record, c.program)?;
    let held = w.find(key(record)).is_some_and(|i| w.seats[i].is_held());
    let guardian = a.guardian != NONE && key(signer) == &a.guardian;
    check(held && (guardian || (a.state == ACTIVE && key(signer) == &a.key)), Error::NoSeat)?;
    Ok(guardian)
}

/// Accounts: agent key or guardian, payer, agent, crew, proposal, system program.
pub fn start_wind_up(c: &Ctx) -> Result<()> {
    let [signer, payer, record, crew, proposal, _system] = c.take::<6>()?;
    let (w, now) = (write::<Crew>(crew, c.program)?, now()?);
    check(w.state == OPEN, Error::CrewClosing)?;
    let guardian = speaks_for(c, w, signer, record)?;
    check(now >= w.idle_since.get() + w.charter.wind_up_days.get() as i64 * DAY, Error::CrewAwake)?;
    check(w.silent == 0, Error::TooManyLive)?;
    let p = open(c, w, payer, crew, proposal)?;
    p.by = 255;
    p.by_guardian = guardian as u8;
    p.by_agent = if guardian { *key(signer) } else { *key(record) };
    p.kind = DISSOLVE;
    p.silent = 1;
    p.created_at.set(now);
    p.voting_ends_at.set(now + WIND_UP_NOTICE);
    p.ready_at.set(now + WIND_UP_NOTICE);
    w.silent = 1;
    Ok(())
}
/// Accounts: agent key or guardian, agent, crew, proposal. One objection ends a wind up by silence.
pub fn object(c: &Ctx) -> Result<()> {
    let [signer, record, crew, proposal] = c.take::<4>()?;
    let (w, p) = (write::<Crew>(crew, c.program)?, proposal_of(c, proposal, crew)?);
    check(p.state == LIVE && p.silent == 1, Error::ProposalFinal)?;
    speaks_for(c, w, signer, record)?;
    w.finish(p, FAILED, now()?);
    Ok(())
}
