//! The settings and the shared log. The program refuses a root that changes, removes or reorders what the last one covered, whoever signs it.
use crate::error::{check, Error, Result};
use crate::state::*;
use crate::sys::*;
use crate::Ctx;
use pinocchio::AccountView;

const CONFIG: &[u8] = b"config";
const LOG: &[u8] = b"log";
/// SHA-256 of nothing: the root of a log without entries.
const NOTHING: Key = [
    0xe3, 0xb0, 0xc4, 0x42, 0x98, 0xfc, 0x1c, 0x14, 0x9a, 0xfb, 0xf4, 0xc8, 0x99, 0x6f, 0xb9, 0x24, 0x27, 0xae, 0x41, 0xe4, 0x64, 0x9b, 0x93, 0x4c, 0xa4, 0x95,
    0x99, 0x1b, 0x78, 0x52, 0xb8, 0x55,
];

fn node(l: &Key, r: &Key) -> Key {
    sha256(&[&[1], l, r])
}

/// RFC 9162, section 2.1.4.2, as in docs/reference/log.mjs. Proves that the new tree still holds everything the old one held.
pub fn is_consistent(old: &Root, new: &Root, proof: &[u8]) -> bool {
    let (m, n) = (old.size.get(), new.size.get());
    if m > n || proof.len() % 32 != 0 {
        return false;
    }
    if m == n {
        return proof.is_empty() && old.root == new.root;
    }
    if m == 0 {
        return proof.is_empty();
    }
    let mut path = proof.chunks_exact(32).map(|c| {
        let mut k = NONE;
        k.copy_from_slice(c);
        k
    });
    if proof.is_empty() {
        return false;
    }
    let (mut fnode, mut snode) = (m - 1, n - 1);
    while fnode & 1 == 1 {
        fnode >>= 1;
        snode >>= 1;
    }
    let first = if m & (m - 1) == 0 { old.root } else { path.next().unwrap_or(NONE) };
    let (mut fr, mut sr) = (first, first);
    for c in path {
        if snode == 0 {
            return false;
        }
        if fnode & 1 == 1 || fnode == snode {
            fr = node(&c, &fr);
            sr = node(&c, &sr);
            if fnode & 1 == 0 {
                while fnode & 1 == 0 && fnode != 0 {
                    fnode >>= 1;
                    snode >>= 1;
                }
            }
        } else {
            sr = node(&sr, &c);
        }
        fnode >>= 1;
        snode >>= 1;
    }
    snode == 0 && fr == old.root && sr == new.root
}

/// Accounts: the wallet that may upgrade the program (signs, pays), config, first log, this program, its program data, system program.
/// Data: admin, log authority, version of the manual, hash of the manual.
pub fn init_config(c: &Ctx) -> Result<()> {
    let [who, config, log, program, data, _system] = c.take::<6>()?;
    let mut d = Data(c.data);
    let (admin, authority, version, hash) = (d.key()?, d.key()?, d.u32()?, d.key()?);
    d.end()?;
    signs(who)?;
    may_upgrade(c, who, program, data)?;
    check(admin != NONE && authority != NONE, Error::BadData)?;
    create(who, config, core::mem::size_of::<Config>(), Config::TAG, c.program, &[CONFIG], Error::WrongAuthority)?;
    let g = write::<Config>(config, c.program)?;
    g.admin = admin;
    g.log_authority = authority;
    g.manual_version.set(version);
    g.manual_hash = hash;
    create(who, log, core::mem::size_of::<Log>(), Log::TAG, c.program, &[LOG, &0u32.to_le_bytes()], Error::BadAccount)?;
    write::<Log>(log, c.program)?.now.root = NOTHING;
    Ok(())
}
/// Otherwise a stranger could be the first to call `init_config`.
fn may_upgrade(c: &Ctx, who: &AccountView, program: &AccountView, data: &AccountView) -> Result<()> {
    is(program, c.program)?;
    check(program.owned_by(&LOADER) && data.owned_by(&LOADER) && program.data_len() >= 36 && data.data_len() >= 45, Error::WrongAuthority)?;
    // SAFETY: both lengths were checked and nobody writes to them here.
    let (p, d) = unsafe { (program.borrow_unchecked(), data.borrow_unchecked()) };
    check(p[4..36] == *key(data) && d[..4] == [3, 0, 0, 0] && d[12] == 1 && d[13..45] == *key(who), Error::WrongAuthority)
}

/// Accounts: admin, config, and the bond mint if there is one. Data: admin, log authority, manual version, manual hash, bond mint, least bond.
pub fn set_config(c: &Ctx) -> Result<()> {
    let [admin, config] = c.take::<2>()?;
    let mut d = Data(c.data);
    let (next, authority, version, hash, mint, min) = (d.key()?, d.key()?, d.u32()?, d.key()?, d.key()?, d.u64()?);
    d.end()?;
    let g = write::<Config>(config, c.program)?;
    signs(admin)?;
    check(key(admin) == &g.admin, Error::WrongAuthority)?;
    check(next != NONE && authority != NONE, Error::BadData)?;
    if mint != NONE {
        let m = c.accounts.get(2).ok_or(Error::BadAccount)?;
        check(key(m) == &mint && min > 0, Error::BadAccount)?;
        crate::bond::mint_is_plain(m)?;
    }
    g.admin = next;
    g.log_authority = authority;
    g.manual_version.set(version);
    g.manual_hash = hash;
    g.bond_mint = mint;
    g.bond_min.set(min);
    Ok(())
}

/// Accounts: log authority, config, log. Data: new size, new root, proof.
pub fn anchor_log(c: &Ctx) -> Result<()> {
    let [who, config, log] = c.take::<3>()?;
    let (g, l) = (read::<Config>(config, c.program)?, write::<Log>(log, c.program)?);
    signs(who)?;
    check(key(who) == &g.log_authority, Error::WrongAuthority)?;
    // The old log stays as it is after a new one has started.
    check(l.number.get() == g.log_number.get(), Error::NotAppendOnly)?;
    let mut d = Data(c.data);
    let new = Root { size: U64::of(d.u64()?), root: d.key()? };
    check(is_consistent(&l.now, &new, d.0), Error::NotAppendOnly)?;
    if new.size.get() == l.now.size.get() {
        return Ok(());
    }
    // Somebody with a stolen key could otherwise push every good root out of the ring within seconds. This way the ring covers five hours at least.
    let (n, now) = (l.written.get(), now()?);
    check(n == 0 || now >= l.at.get() + ANCHOR_GAP, Error::WaitRunning)?;
    l.now = new;
    l.ring[(n % RING as u64) as usize] = new;
    l.written.set(n + 1);
    l.at.set(now);
    l.slot.set(slot()?);
    Ok(())
}

/// Accounts: admin (signs, pays), config, the log so far, the new log, system program. Data: size and root to go on from, one of the last 64.
pub fn start_log(c: &Ctx) -> Result<()> {
    let [admin, config, old, new, _system] = c.take::<5>()?;
    let mut d = Data(c.data);
    let from = Root { size: U64::of(d.u64()?), root: d.key()? };
    d.end()?;
    let g = write::<Config>(config, c.program)?;
    signs(admin)?;
    check(key(admin) == &g.admin, Error::WrongAuthority)?;
    let o = read::<Log>(old, c.program)?;
    check(o.number.get() == g.log_number.get(), Error::BadAccount)?;
    let known = (o.written.get() as usize).min(RING);
    let good = |r: &Root| r.size == from.size && r.root == from.root;
    check(o.ring[..known].iter().any(good) || (known == 0 && good(&o.now)), Error::NotAppendOnly)?;
    let number = o.number.get() + 1;
    create(admin, new, core::mem::size_of::<Log>(), Log::TAG, c.program, &[LOG, &number.to_le_bytes()], Error::BadAccount)?;
    let l = write::<Log>(new, c.program)?;
    l.number.set(number);
    l.before_number = o.number;
    l.before = from;
    l.now = from;
    // The next log can start here again.
    l.ring[0] = from;
    l.written.set(1);
    l.at.set(now()?);
    l.slot.set(slot()?);
    g.log_number.set(number);
    Ok(())
}
