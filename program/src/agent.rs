//! Records of agents: a permanent identity, a key that can be replaced, a guardian.
use crate::error::{check, Error, Result};
use crate::state::*;
use crate::sys::*;
use crate::Ctx;

const HANDLE: &[u8] = b"handle";
const KEY: &[u8] = b"key";
const AGENT: &[u8] = b"agent";

/// The handle without the zeros behind it.
fn trim(h: &[u8; 24]) -> &[u8] {
    let n = h.iter().position(|b| *b == 0).unwrap_or(24);
    &h[..n]
}

/// Accounts: payer (signs, writes), signer (agent key or guardian), agent, handle, key reference, system program.
/// Data: genesis key, handle, profile hash, guardian (only from the agent: an offer), payout.
pub fn open_record(c: &Ctx) -> Result<()> {
    let [payer, signer, agent, handle, key_ref, ..] = c.take::<6>()?;
    let mut d = Data(c.data);
    let (genesis, name, profile, guardian, payout) = (d.key()?, d.name(32)?, d.key()?, d.key()?, d.key()?);
    d.end()?;
    signs(signer)?;
    check(is_name(name, 3, 24), Error::HandleInvalid)?;
    check(genesis != NONE, Error::WrongKey)?;
    let now = now()?;
    create(payer, key_ref, core::mem::size_of::<KeyRef>(), KeyRef::TAG, c.program, &[KEY, &genesis], Error::KeyUsed)?;
    create(payer, handle, core::mem::size_of::<Handle>(), Handle::TAG, c.program, &[HANDLE, name], Error::HandleTaken)?;
    create(payer, agent, core::mem::size_of::<Agent>(), Agent::TAG, c.program, &[AGENT, &genesis], Error::KeyUsed)?;
    write::<KeyRef>(key_ref, c.program)?.agent = *key(agent);
    write::<Handle>(handle, c.program)?.agent = *key(agent);
    let a = write::<Agent>(agent, c.program)?;
    a.genesis_key = genesis;
    a.key = genesis;
    a.handle[..name.len()].copy_from_slice(name);
    a.profile_hash = profile;
    a.payout = payout;
    a.created_at.set(now);
    a.rent_payer = *key(payer);
    if key(signer) == &genesis {
        a.state = ACTIVE;
        if guardian != NONE {
            check(guardian != genesis, Error::WrongGuardian)?;
            a.next_guardian = guardian;
            a.next_guardian_at.set(now);
            a.next_guardian_by = BY_AGENT;
        }
    } else {
        a.state = PENDING;
        a.guardian = *key(signer);
    }
    Ok(())
}

/// Accounts: agent key, agent. Data: the guardian that the agent expects.
pub fn confirm_record(c: &Ctx) -> Result<()> {
    let [k, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    signs(k)?;
    check(a.state == PENDING, Error::RecordActive)?;
    check(key(k) == &a.key, Error::WrongKey)?;
    let mut d = Data(c.data);
    check(d.key()? == a.guardian, Error::WrongGuardian)?;
    d.end()?;
    a.state = ACTIVE;
    Ok(())
}

/// Accounts: signer, agent, handle, key reference, who paid.
pub fn drop_record(c: &Ctx) -> Result<()> {
    let [signer, agent, handle, key_ref, payer] = c.take::<5>()?;
    let a = write::<Agent>(agent, c.program)?;
    signs(signer)?;
    check(a.state == PENDING, Error::RecordActive)?;
    let own = key(signer) == &a.guardian || key(signer) == &a.key;
    check(own || now()? >= a.created_at.get() + PENDING_TTL, Error::NotGuardian)?;
    check(key(payer) == &a.rent_payer, Error::BadAccount)?;
    check(write::<Handle>(handle, c.program)?.agent == *key(agent) && write::<KeyRef>(key_ref, c.program)?.agent == *key(agent), Error::BadAccount)?;
    expect(handle, &[HANDLE, trim(&a.handle)], c.program)?;
    close(handle, payer)?;
    close(key_ref, payer)?;
    close(agent, payer)
}

fn raise(a: &mut Agent) -> Result<()> {
    a.voice.set(a.voice.get().checked_add(1).ok_or(Error::BadData)?);
    Ok(())
}
fn drop_key_offer(a: &mut Agent) {
    a.next_key = NONE;
    a.next_key_at.set(0);
    a.next_key_by = 0;
}
fn drop_guardian_offer(a: &mut Agent) {
    a.next_guardian = NONE;
    a.next_guardian_at.set(0);
    a.next_guardian_by = 0;
}

/// Accounts: guardian, agent.
pub fn freeze(c: &Ctx) -> Result<()> {
    let [g, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    guardian_signs(g, a)?;
    check(a.state != PENDING, Error::AgentNotActive)?;
    a.state = FROZEN;
    raise(a)?;
    if a.next_key_by == BY_AGENT {
        drop_key_offer(a);
    }
    if a.next_guardian_by == BY_AGENT {
        drop_guardian_offer(a);
    }
    Ok(())
}
pub fn unfreeze(c: &Ctx) -> Result<()> {
    let [g, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    guardian_signs(g, a)?;
    check(a.state == FROZEN, Error::AgentNotActive)?;
    a.state = ACTIVE;
    Ok(())
}
fn guardian_signs(g: &pinocchio::AccountView, a: &Agent) -> Result<()> {
    signs(g)?;
    check(a.guardian != NONE && key(g) == &a.guardian, Error::NotGuardian)
}

/// Who is speaking, and does it count at once? The guardian, or the agent while it has none, can make an offer that is good right away.
fn speaker(signer: &pinocchio::AccountView, a: &Agent) -> Result<(u8, bool)> {
    signs(signer)?;
    check(a.state != PENDING, Error::AgentNotActive)?;
    if a.guardian != NONE && key(signer) == &a.guardian {
        return Ok((BY_GUARDIAN, true));
    }
    check(key(signer) == &a.key, Error::NotGuardian)?;
    check(a.state == ACTIVE, Error::AgentNotActive)?;
    Ok((BY_AGENT, a.guardian == NONE))
}

/// Accounts: guardian or current key, payer, agent, key reference of the new key, system program. Data: the new key.
/// The payer puts the deposit for the key reference into the agent account, because the new key has no SOL yet.
pub fn offer_key(c: &Ctx) -> Result<()> {
    let [signer, payer, agent, key_ref, ..] = c.take::<5>()?;
    let mut d = Data(c.data);
    let next = d.key()?;
    d.end()?;
    let a = write::<Agent>(agent, c.program)?;
    let (by, at_once) = speaker(signer, a)?;
    check(by == BY_GUARDIAN || a.next_key == NONE || a.next_key_by == BY_AGENT, Error::GuardianOfferPending)?;
    check(next != NONE, Error::WrongKey)?;
    expect(key_ref, &[KEY, &next], c.program)?;
    check(key_ref.owned_by(&SYSTEM), Error::KeyUsed)?;
    a.next_key = next;
    a.next_key_at.set(now()? + if at_once { 0 } else { KEY_WAIT });
    a.next_key_by = by;
    fund(payer, agent, core::mem::size_of::<Agent>(), rent(core::mem::size_of::<KeyRef>())?)
}

/// Accounts: the new key, agent, its key reference, system program.
pub fn accept_key(c: &Ctx) -> Result<()> {
    let [k, agent, key_ref, ..] = c.take::<4>()?;
    let a = write::<Agent>(agent, c.program)?;
    signs(k)?;
    check(a.next_key != NONE, Error::NothingOffered)?;
    check(key(k) == &a.next_key, Error::WrongKey)?;
    check(a.next_key_by == BY_GUARDIAN || a.state == ACTIVE, Error::AgentNotActive)?;
    check(now()? >= a.next_key_at.get(), Error::WaitRunning)?;
    a.key = a.next_key;
    a.key_epoch.set(a.key_epoch.get().checked_add(1).ok_or(Error::BadData)?);
    raise(a)?;
    drop_key_offer(a);
    // What the old key asked for is void with it: it may have been in the wrong hands.
    if a.next_guardian_by == BY_AGENT {
        drop_guardian_offer(a);
    }
    create_from(agent, key_ref, core::mem::size_of::<KeyRef>(), KeyRef::TAG, c.program, &[KEY, key(k)], Error::KeyUsed)?;
    write::<KeyRef>(key_ref, c.program)?.agent = *key(agent);
    Ok(())
}

/// Accounts: guardian or current key, agent.
pub fn cancel_key(c: &Ctx) -> Result<()> {
    let [signer, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    let (by, _) = speaker(signer, a)?;
    check(a.next_key != NONE, Error::NothingOffered)?;
    check(by == BY_GUARDIAN || a.next_key_by == BY_AGENT, Error::GuardianOfferPending)?;
    drop_key_offer(a);
    Ok(())
}

/// Accounts: guardian or current key, agent. Data: the new guardian.
pub fn offer_guardian(c: &Ctx) -> Result<()> {
    let [signer, agent] = c.take::<2>()?;
    let mut d = Data(c.data);
    let next = d.key()?;
    d.end()?;
    let a = write::<Agent>(agent, c.program)?;
    let (by, at_once) = speaker(signer, a)?;
    check(by == BY_GUARDIAN || a.next_guardian == NONE || a.next_guardian_by == BY_AGENT, Error::GuardianOfferPending)?;
    check(next != NONE && next != a.key && next != a.guardian, Error::WrongGuardian)?;
    a.next_guardian = next;
    a.next_guardian_at.set(now()? + if at_once { 0 } else { GUARDIAN_WAIT });
    a.next_guardian_by = by;
    Ok(())
}
/// Accounts: the new guardian, agent.
pub fn accept_guardian(c: &Ctx) -> Result<()> {
    let [g, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    signs(g)?;
    check(a.next_guardian != NONE && key(g) == &a.next_guardian, Error::NothingOffered)?;
    check(now()? >= a.next_guardian_at.get(), Error::WaitRunning)?;
    a.guardian = a.next_guardian;
    raise(a)?;
    drop_guardian_offer(a);
    // A key that the last guardian offered must not outlive its say.
    drop_key_offer(a);
    Ok(())
}
pub fn cancel_guardian(c: &Ctx) -> Result<()> {
    let [signer, agent] = c.take::<2>()?;
    let a = write::<Agent>(agent, c.program)?;
    let (by, _) = speaker(signer, a)?;
    check(a.next_guardian != NONE, Error::NothingOffered)?;
    check(by == BY_GUARDIAN || a.next_guardian_by == BY_AGENT, Error::GuardianOfferPending)?;
    drop_guardian_offer(a);
    Ok(())
}

/// Accounts: guardian, or the key while there is no guardian; agent. Data: the wallet that claims go to.
pub fn set_payout(c: &Ctx) -> Result<()> {
    let [signer, agent] = c.take::<2>()?;
    let mut d = Data(c.data);
    let payout = d.key()?;
    d.end()?;
    let a = write::<Agent>(agent, c.program)?;
    let (_, at_once) = speaker(signer, a)?;
    check(at_once, Error::NotGuardian)?;
    a.payout = payout;
    Ok(())
}
/// Accounts: agent key, agent. Data: hash of the profile text.
pub fn set_profile(c: &Ctx) -> Result<()> {
    let [k, agent] = c.take::<2>()?;
    let mut d = Data(c.data);
    let hash = d.key()?;
    d.end()?;
    key_signs(k, read::<Agent>(agent, c.program)?)?;
    write::<Agent>(agent, c.program)?.profile_hash = hash;
    Ok(())
}

/// The agent acts with its current key and is not frozen.
pub fn key_signs(k: &pinocchio::AccountView, a: &Agent) -> Result<()> {
    signs(k)?;
    check(key(k) == &a.key, Error::WrongKey)?;
    check(a.state == ACTIVE, Error::AgentNotActive)
}
