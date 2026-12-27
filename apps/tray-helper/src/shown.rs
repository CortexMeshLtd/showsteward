//! What the system was last given, beside what it should have. A change the system refuses is not
//! counted as shown, so it stays owed until it is taken; otherwise one refused icon would leave the
//! tray saying "all well" (or "live") until the next change.

pub struct Shown<T> {
    shown: T,
    wanted: T,
}

impl<T: Clone + PartialEq> Shown<T> {
    /// Both are `first`: what the icon was made with.
    pub fn new(first: T) -> Self {
        Self {
            shown: first.clone(),
            wanted: first,
        }
    }

    pub fn want(&mut self, next: T) {
        self.wanted = next;
    }

    pub fn wanted(&self) -> &T {
        &self.wanted
    }

    /// Gives `set` what is wanted, if that is not shown already. True when nothing is owed after.
    pub fn bring_up_to_date(&mut self, set: impl FnOnce(&T) -> bool) -> bool {
        if self.shown == self.wanted {
            return true;
        }
        if !set(&self.wanted) {
            return false;
        }
        self.shown = self.wanted.clone();
        true
    }
}

#[cfg(test)]
mod tests {
    use super::Shown;

    #[test]
    fn a_refused_change_is_owed_until_it_is_taken() {
        let mut light = Shown::new("ok");
        assert!(light.bring_up_to_date(|_| panic!("nothing to change")));
        light.want("problem");
        assert!(!light.bring_up_to_date(|_| false));
        let mut given = "";
        assert!(light.bring_up_to_date(|wanted| {
            given = *wanted;
            true
        }));
        assert_eq!(given, "problem");
        assert!(light.bring_up_to_date(|_| panic!("already shown")));
    }
}
