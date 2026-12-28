//! The rules of a crew, step by step the ones of docs/reference/rules.mjs. Nothing here touches an account besides the crew and the proposal.
use crate::error::{check, Error, Result};
use crate::state::*;

/// The `voice` of the agents whose records came with the call, by seat number.
pub type Voices = [Option<u32>; MAX_SEATS];

impl Charter {
    pub fn check(&self) -> Result<()> {
        let within = |v: u32, lo: u32, hi: u32| v >= lo && v <= hi;
        let caps = |i: usize| self.cap_per_payment[i].get() <= self.cap_per_window[i].get();
        let ok = within(self.voting_secs.get(), 600, 604_800)
            && within(self.delay_secs.get(), 600, 604_800)
            && within(self.charter_delay_secs.get(), 86_400, 2_592_000)
            && within(self.pay_over_bps.get() as u32, 5000, 10_000)
            && within(self.rules_over_bps.get() as u32, 6666, 10_000)
            && within(self.min_yes as u32, 2, MAX_SEATS as u32)
            && within(self.seats_per_guardian as u32, 1, MAX_SEATS as u32)
            && within(self.rest_after_days.get() as u32, 14, 90)
            && within(self.wind_up_days.get() as u32, 90, 730)
            && matches!(self.window_secs.get(), 86_400 | 604_800 | 2_592_000)
            && self.require_guardian <= 1
            && self.zero == 0
            && self.rules_over_bps.get() >= self.pay_over_bps.get()
            && self.charter_delay_secs.get() >= self.delay_secs.get()
            && caps(SOL)
            && caps(USDC);
        #[cfg(feature = "low-limits")]
        let ok = ok && self.cap_per_window[SOL].get() <= 10_000_000_000 && self.cap_per_window[USDC].get() <= 1_000_000_000;
        check(ok, Error::InvalidCharter)
    }
}

/// Yes votes needed: more than `bps` of `n` seats, and never fewer than the floor.
pub fn yes_needed(n: u8, bps: u16, floor: u8) -> u8 {
    let over = (n as u32 * bps as u32 / 10_000) as u8 + 1;
    n.min(over).max(floor)
}

impl Seat {
    /// Offered seats do not count until they are taken.
    pub fn is_held(&self) -> bool {
        self.state == SEATED || self.state == RESTING
    }
    pub fn offer_is_over(&self, now: i64) -> bool {
        self.state == OFFERED && now >= self.at.get() + OFFER_TTL
    }
}

impl Crew {
    pub fn find(&self, agent: &Key) -> Option<usize> {
        self.seats.iter().position(|s| s.state != EMPTY && s.agent == *agent)
    }
    pub fn held(&self) -> u8 {
        self.seats.iter().filter(|s| s.is_held()).count() as u8
    }
    pub fn awake(&self) -> u8 {
        self.seats.iter().filter(|s| s.state == SEATED).count() as u8
    }
    pub fn new_seat(&self, address: &Key, agent: &Agent, shares: u32, now: i64, state: u8) -> Seat {
        Seat {
            state,
            missed: 0,
            live: 0,
            agent: *address,
            guardian: agent.guardian,
            voice: agent.voice,
            shares: U32::of(shares),
            since: self.next_proposal,
            at: I64::of(now),
            missed_since: I64::of(0),
        }
    }
    pub fn seats_changed(&mut self) {
        self.seats_version.set(self.seats_version.get().wrapping_add(1));
    }
    /// The charter's rules about guardians, for the agent in seat `me`.
    pub fn guardian_rule(&self, agent: &Agent, me: usize) -> Result<()> {
        check(self.charter.require_guardian == 0 || agent.guardian != NONE, Error::GuardianRequired)?;
        if agent.guardian == NONE {
            return Ok(());
        }
        let same = self.seats.iter().enumerate().filter(|(i, s)| *i != me && s.is_held() && s.guardian == agent.guardian).count();
        check(same < self.charter.seats_per_guardian as usize, Error::GuardianLimit)
    }
    /// May this agent propose and vote from its seat?
    pub fn may_act(&self, address: &Key, agent: &Agent) -> Result<usize> {
        check(agent.state != PENDING, Error::AgentNotActive)?;
        let i = self.find(address).ok_or(Error::NoSeat)?;
        check(agent.state == ACTIVE, Error::AgentNotActive)?;
        check(self.seats[i].state == SEATED, Error::SeatNotActive)?;
        check(self.seats[i].voice.get() == agent.voice.get(), Error::SeatOutdated)?;
        Ok(i)
    }

    pub fn need_for(&self, kind: u8, target: Option<&Key>) -> u8 {
        let c = &self.charter;
        let n = self.awake();
        let bps = if matches!(kind, PAY | SPLIT | SHARES) { c.pay_over_bps } else { c.rules_over_bps };
        let yes = yes_needed(n, bps.get(), 0);
        if matches!(kind, PAY | SPLIT | DISSOLVE) {
            return yes.max(c.min_yes); // the ones that move money
        }
        // The agent that would be removed has no vote, so never ask for more votes than the others have.
        let gone = kind == REMOVE && target.and_then(|t| self.find(t)).is_some_and(|i| self.seats[i].state == SEATED);
        let others = n.saturating_sub(gone as u8);
        // A founder alone may act. From the second seat on it always takes two, and min_yes never locks a crew.
        let floor = if self.held() == 1 { 1 } else { c.min_yes.min(others.max(2)) };
        yes.min(others).max(floor)
    }
    /// What the proposal needs now. It rises when seats join and never falls below the number at the start.
    pub fn needed(&self, p: &Proposal) -> u8 {
        p.need.max(self.need_for(p.kind, (p.kind == REMOVE).then(|| p.target())))
    }
    /// Counted fresh every time: still seated, awake, and no freeze, key change or guardian change since the vote.
    /// `strict`: a record that is missing is an error. Otherwise it is one yes less.
    pub fn live_yes(&self, p: &Proposal, voices: &Voices, strict: bool) -> Result<u8> {
        let mut n = 0;
        for (k, s) in self.seats.iter().enumerate() {
            if p.yes.get() & (1 << k) == 0 || s.state != SEATED || s.since.get() > p.index.get() {
                continue;
            }
            match voices[k] {
                Some(v) => n += (v == s.voice.get()) as u8,
                None => check(!strict, Error::MissingRecord)?,
            }
        }
        Ok(n)
    }

    pub fn finish(&mut self, p: &mut Proposal, state: u8, now: i64) {
        p.state = state;
        p.ended_at.set(now);
        if p.silent == 1 {
            self.silent = 0;
            if state == FAILED {
                self.idle_since.set(now);
            }
            return;
        }
        self.live = self.live.saturating_sub(1);
        if let Some(by) = self.seats.get_mut(p.by as usize) {
            if by.state != EMPTY && by.agent == p.by_agent {
                by.live = by.live.saturating_sub(1);
            }
        }
        if state == STALE || (state == FAILED && now < p.voting_ends_at.get()) {
            return; // ended early: nobody missed anything
        }
        let said = p.yes.get() | p.no.get();
        for (k, s) in self.seats.iter_mut().enumerate() {
            if p.voters.get() & !said & (1 << k) != 0 && s.state != EMPTY && s.since.get() <= p.index.get() {
                if s.missed == 0 {
                    s.missed_since.set(now);
                }
                s.missed = s.missed.saturating_add(1);
            }
        }
    }

    pub fn vote(&mut self, address: &Key, agent: &Agent, p: &mut Proposal, yes: bool, now: i64, voices: &mut Voices) -> Result<()> {
        check(p.state == LIVE, Error::ProposalFinal)?;
        check(p.silent == 0, Error::NotAVoter)?;
        let k = self.may_act(address, agent)?;
        check(p.voters.get() & (1 << k) != 0 && self.seats[k].since.get() <= p.index.get(), Error::NotAVoter)?;
        voices[k] = Some(agent.voice.get());
        let needed = self.needed(p);
        let before = self.live_yes(p, voices, true)? >= needed;
        let bit = 1u16 << k;
        if yes {
            check(now < p.voting_ends_at.get(), Error::VotingEnded)?;
            p.no.set(p.no.get() & !bit);
            p.yes.set(p.yes.get() | bit);
        } else {
            // a no, or taking a yes back, is allowed until execution
            p.yes.set(p.yes.get() & !bit);
            p.no.set(p.no.get() | bit);
        }
        self.seats[k].missed = 0;
        let after = self.live_yes(p, voices, true)? >= needed;
        if after && !before {
            p.ready_at.set(now + p.delay_secs.get() as i64); // starts over every time the count comes back up
        }
        if !after {
            p.ready_at.set(0);
        }
        let left = p.voters.get().count_ones() - p.no.get().count_ones();
        if left < p.need as u32 || (!after && now >= p.voting_ends_at.get()) {
            self.finish(p, FAILED, now);
        }
        Ok(())
    }

    /// Brings a proposal up to date. Ends one that can no longer run, or starts or stops the delay when the number needed has moved without a vote.
    pub fn finalize(&mut self, p: &mut Proposal, now: i64, voices: &Voices) -> Result<()> {
        check(p.state == LIVE, Error::ProposalFinal)?;
        if p.charter_version.get() != self.charter_version.get() || self.state != OPEN {
            self.finish(p, STALE, now);
            return Ok(());
        }
        if p.silent == 1 && self.idle_since.get() > p.created_at.get() {
            self.finish(p, STALE, now);
            return Ok(());
        }
        let ready = p.ready_at.get();
        if ready != 0 && now >= ready + EXECUTE_WITHIN {
            self.finish(p, EXPIRED, now);
            return Ok(());
        }
        let enough = p.silent == 1 || self.live_yes(p, voices, true)? >= self.needed(p);
        if !enough && now >= p.voting_ends_at.get() {
            self.finish(p, FAILED, now);
            return Ok(());
        }
        if enough && ready == 0 {
            p.ready_at.set(now + p.delay_secs.get() as i64);
            return Ok(());
        }
        if !enough && ready != 0 {
            p.ready_at.set(0);
            return Ok(());
        }
        Err(Error::StillLive.into())
    }

    /// Everything that has to be true before a proposal acts.
    pub fn may_run(&self, p: &Proposal, now: i64, voices: &Voices) -> Result<()> {
        check(p.state == LIVE, Error::ProposalFinal)?;
        check(self.state == OPEN, Error::CrewClosing)?;
        check(p.charter_version.get() == self.charter_version.get(), Error::CharterChanged)?;
        if p.silent == 1 {
            check(self.idle_since.get() <= p.created_at.get(), Error::CrewAwake)?;
        } else {
            check(self.live_yes(p, voices, false)? >= self.needed(p), Error::VotesWithdrawn)?;
        }
        let ready = p.ready_at.get();
        check(ready != 0 && now >= ready, Error::DelayRunning)?;
        check(now < ready + EXECUTE_WITHIN, Error::ProposalExpired)
    }

    /// Takes `amount` from the limit of the window. `free` is what the treasury has and has not set aside.
    pub fn spend(&mut self, asset: usize, amount: u64, free: u64, now: i64, single: bool) -> Result<()> {
        let length = self.charter.window_secs.get() as i64;
        let (one, most) = (self.charter.cap_per_payment[asset].get(), self.charter.cap_per_window[asset].get());
        let w = &mut self.window[asset];
        let start = w.start.get();
        if now >= start + length {
            w.start.set(now - (now - start) % length);
            w.spent.set(0);
        }
        check(!single || amount <= one, Error::OverPaymentCap)?;
        let spent = w.spent.get().checked_add(amount).ok_or(Error::OverWindowCap)?;
        check(spent <= most, Error::OverWindowCap)?;
        check(free >= amount, Error::TreasuryTooLow)?;
        w.spent.set(spent);
        Ok(())
    }

    /// What each held seat gets of `amount`. Rounds down. All shares zero means equal parts, which only a closing crew uses.
    /// Returns the lines, how many there are, and their sum.
    pub fn parts(&self, amount: u64) -> ([Line; MAX_SEATS], usize, u64) {
        let mut lines = [Line { agent: NONE, amount: U64::of(0), claimed: 0 }; MAX_SEATS];
        let all: u128 = self.seats.iter().filter(|s| s.is_held()).map(|s| s.shares.get() as u128).sum();
        let held = self.held().max(1) as u64;
        let (mut n, mut total) = (0, 0u64);
        for s in self.seats.iter().filter(|s| s.is_held()) {
            let part = if all == 0 { amount / held } else { (amount as u128 * s.shares.get() as u128 / all) as u64 };
            if part > 0 {
                lines[n] = Line { agent: s.agent, amount: U64::of(part), claimed: 0 };
                n += 1;
                total += part;
            }
        }
        (lines, n, total)
    }
    pub fn has_shares(&self) -> bool {
        self.seats.iter().any(|s| s.is_held() && s.shares.get() > 0)
    }
}

impl Proposal {
    fn key_at(&self, o: usize) -> &Key {
        self.data[o..].first_chunk::<32>().unwrap()
    }
    pub fn asset(&self) -> usize {
        (self.data[0] & 1) as usize
    }
    pub fn amount(&self) -> u64 {
        u64::from_le_bytes(*self.data[1..].first_chunk::<8>().unwrap())
    }
    /// pay: who gets it.
    pub fn to(&self) -> &Key {
        self.key_at(9)
    }
    /// admit, remove: the agent it is about.
    pub fn target(&self) -> &Key {
        self.key_at(0)
    }
    /// remove: when the seat was taken. Someone who left and came back is not meant.
    pub fn target_at(&self) -> i64 {
        i64::from_le_bytes(*self.data[32..].first_chunk::<8>().unwrap())
    }
    pub fn share(&self, i: usize) -> u32 {
        u32::from_le_bytes(*self.data[i * 4..].first_chunk::<4>().unwrap())
    }
    pub fn admit_shares(&self) -> u32 {
        self.share(8)
    }
    pub fn charter(&self) -> Charter {
        // SAFETY: `data` has exactly the size of a charter, which has alignment 1 and no invalid values.
        unsafe { *(self.data.as_ptr() as *const Charter) }
    }
}
