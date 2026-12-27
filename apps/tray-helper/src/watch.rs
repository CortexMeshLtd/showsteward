//! Notices that the Core has stopped answering. With a window process running, that one ends a frozen
//! Core after 20 seconds (apps/desktop, core-launch/watch-core.ts). With every window closed there may
//! be none, so after a minute this program starts one with no window (`--background`). It asks the Core
//! again for itself, ends it only if it stays silent, starts another, and goes again.
//!
//! Nothing is ended here, so being wrong costs no more than a window process that finds all well. Still,
//! only time this program was running too counts: after a sleep the minute starts again.

use std::time::{Duration, Instant};

/// How often `check` is called. The Core says `alive` as often (packages/core/src/tray/tray.ts, ALIVE_MS).
pub const CHECK: Duration = Duration::from_secs(5);
const SILENT: Duration = Duration::from_secs(60);
/// A start is at least this long after this program's own, and after the last: each Core brings its own
/// tray helper, and one that always freezes must not be started over and over.
const APART: Duration = Duration::from_secs(5 * 60);
/// A silence that begins this soon after "Quit ShowSteward" was chosen is the Core going.
const QUITTING: Duration = Duration::from_secs(10);

pub struct Watch {
    /// The Core has said that it says `alive`, and not that it is stopping.
    on: bool,
    checked: Instant,
    heard: Instant,
    silent: Duration,
    not_before: Instant,
    quit: Option<Instant>,
}

impl Watch {
    pub fn new(now: Instant) -> Self {
        Self {
            on: false,
            checked: now,
            heard: now,
            silent: Duration::ZERO,
            not_before: now + APART,
            quit: None,
        }
    }

    /// The Core said `alive`.
    pub fn alive(&mut self, now: Instant) {
        self.on = true;
        self.heard = now;
        self.silent = Duration::ZERO;
    }

    /// The Core said `stopping`: what comes next is meant.
    pub fn stopping(&mut self) {
        self.on = false;
    }

    /// "Quit ShowSteward" was chosen. The streamer may still stay (unsaved work), so this alone stops nothing.
    pub fn quit_chosen(&mut self, now: Instant) {
        self.quit = Some(now);
    }

    /// Called every CHECK. True: start a window process now.
    pub fn check(&mut self, now: Instant) -> bool {
        let passed = now.saturating_duration_since(self.checked);
        self.checked = now;
        self.silent = if passed > CHECK.mul_f32(2.5) {
            Duration::ZERO
        } else {
            self.silent + passed
        };
        let quitting = self.quit.is_some_and(|at| self.heard < at + QUITTING);
        if !self.on || quitting || self.silent < SILENT || now < self.not_before {
            return false;
        }
        self.not_before = now + APART;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: u32 = 12; // checks

    struct Time {
        now: Instant,
        watch: Watch,
    }

    impl Time {
        fn new() -> Self {
            let now = Instant::now();
            let mut time = Self {
                now,
                watch: Watch::new(now),
            };
            time.answers(5 * MINUTE);
            time
        }

        fn answers(&mut self, checks: u32) {
            for _ in 0..checks {
                self.watch.alive(self.now);
                assert!(!self.silent(1));
            }
        }

        /// Whether a window process was started in any of these checks, with nothing heard.
        fn silent(&mut self, checks: u32) -> bool {
            (0..checks).fold(false, |started, _| {
                self.now += CHECK;
                self.watch.check(self.now) || started
            })
        }
    }

    #[test]
    fn starts_one_window_process_after_a_minute_of_silence() {
        let mut t = Time::new();
        assert!(!t.silent(MINUTE - 2));
        t.answers(1); // late, but it answers
        assert!(!t.silent(MINUTE - 2));
        assert!(t.silent(1));
        assert!(!t.silent(4 * MINUTE));
        // It did not help: once more, five minutes after the last.
        assert!(t.silent(MINUTE));
    }

    #[test]
    fn leaves_a_core_that_freezes_at_once_alone_until_five_minutes_are_over() {
        let now = Instant::now();
        let mut t = Time {
            now,
            watch: Watch::new(now),
        };
        t.answers(1);
        assert!(!t.silent(4 * MINUTE));
        assert!(t.silent(MINUTE));
    }

    #[test]
    fn a_sleep_is_not_a_silence() {
        let mut t = Time::new();
        for gap in [8 * 60 * 60, 13] {
            assert!(!t.silent(MINUTE - 2));
            t.now += Duration::from_secs(gap);
            assert!(!t.watch.check(t.now));
        }
        assert!(!t.silent(MINUTE - 1));
        assert!(t.silent(1));
    }

    #[test]
    fn stopping_quitting_and_a_core_that_never_says_alive_are_left_alone() {
        let mut t = Time::new();
        t.watch.stopping();
        assert!(!t.silent(20 * MINUTE));

        let mut t = Time::new();
        t.watch.quit_chosen(t.now);
        t.answers(1);
        assert!(!t.silent(20 * MINUTE));

        let now = Instant::now();
        assert!(
            !Time {
                now,
                watch: Watch::new(now)
            }
            .silent(20 * MINUTE)
        );
    }

    #[test]
    fn watches_on_when_the_streamer_stayed_after_all() {
        let mut t = Time::new();
        t.watch.quit_chosen(t.now);
        t.answers(MINUTE);
        assert!(t.silent(MINUTE));
    }
}
