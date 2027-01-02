//! Windows' notifications, shown and taken back (decision 108). notify-rust can show one but not
//! name it, and only one with a name can be taken out of the notification centre by itself.

use std::sync::mpsc::{Sender, channel};
use std::thread;

use windows::Data::Xml::Dom::XmlDocument;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::core::{HSTRING, Result};

/// PowerShell's identity: Windows shows nothing from a program it has no Start menu entry for,
/// which a copy run from source has not.
const FROM_SOURCE: &str =
    "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";
const GROUP: &str = "showsteward";
/// How many can still be taken back. The Core takes back the few that tell of a problem.
const KEPT: usize = 50;

enum Ask {
    Show {
        sound: bool,
        title: String,
        text: String,
    },
    Gone {
        title: String,
    },
}

/// One thread does it all, so that what is taken back is there already.
pub struct Toasts {
    asks: Sender<Ask>,
}

impl Toasts {
    pub fn new(app_id: Option<&'static str>) -> Self {
        let (asks, asked) = channel();
        thread::spawn(move || {
            // SAFETY: a plain Win32 call on a new thread; a failure only means nothing may show.
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }
            let app = HSTRING::from(app_id.unwrap_or(FROM_SOURCE));
            let mut shown = Shown::new(std::process::id());
            for ask in asked {
                // What Windows refuses is not shown, or stays in its list: there is nobody to tell.
                match ask {
                    Ask::Show { sound, title, text } => {
                        let xml = xml(sound, &title, &text);
                        let _ = show(&app, &xml, &shown.name(title));
                    }
                    Ask::Gone { title } => {
                        for name in shown.take(&title) {
                            let _ = take_back(&app, &name);
                        }
                    }
                }
            }
        });
        Self { asks }
    }

    pub fn show(&self, sound: bool, title: String, text: String) {
        let _ = self.asks.send(Ask::Show { sound, title, text });
    }

    pub fn gone(&self, title: String) {
        let _ = self.asks.send(Ask::Gone { title });
    }
}

fn show(app: &HSTRING, xml: &str, name: &str) -> Result<()> {
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(xml))?;
    let toast = ToastNotification::CreateToastNotification(&document)?;
    toast.SetTag(&HSTRING::from(name))?;
    toast.SetGroup(&HSTRING::from(GROUP))?;
    ToastNotificationManager::CreateToastNotifierWithId(app)?.Show(&toast)
}

/// From the notification centre, and from the screen if it is still there.
fn take_back(app: &HSTRING, name: &str) -> Result<()> {
    ToastNotificationManager::History()?.RemoveGroupedTagWithId(
        &HSTRING::from(name),
        &HSTRING::from(GROUP),
        app,
    )
}

/// The names of those that were shown, by title.
struct Shown {
    /// Part of each name: one from the last time this program ran is another one.
    run: u32,
    count: u32,
    names: Vec<(String, String)>,
}

impl Shown {
    fn new(run: u32) -> Self {
        Self {
            run,
            count: 0,
            names: Vec::new(),
        }
    }

    /// A name for one that is about to be shown.
    fn name(&mut self, title: String) -> String {
        self.count += 1;
        let name = format!("{}-{}", self.run, self.count);
        if self.names.len() == KEPT {
            self.names.remove(0);
        }
        self.names.push((title, name.clone()));
        name
    }

    fn take(&mut self, title: &str) -> Vec<String> {
        let (gone, kept) = std::mem::take(&mut self.names)
            .into_iter()
            .partition(|(shown, _)| shown == title);
        self.names = kept;
        gone.into_iter().map(|(_, name)| name).collect()
    }
}

fn xml(sound: bool, title: &str, text: &str) -> String {
    let quiet = if sound {
        ""
    } else {
        r#"<audio silent="true"/>"#
    };
    let text = match text {
        "" => String::new(),
        text => format!("<text>{}</text>", escaped(text)),
    };
    format!(
        r#"<toast><visual><binding template="ToastGeneric"><text>{}</text>{text}</binding></visual>{quiet}</toast>"#,
        escaped(title)
    )
}

/// The line protocol leaves no control characters; the last two of a plane are no XML either.
fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '\u{fffe}' | '\u{ffff}' => {}
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_back_those_with_the_title_and_no_others() {
        let mut shown = Shown::new(7);
        let muted = shown.name("Your microphone is muted in OBS".into());
        let raid = shown.name("Rookwood is raiding".into());
        let again = shown.name("Your microphone is muted in OBS".into());
        assert_eq!(
            (muted.as_str(), raid.as_str(), again.as_str()),
            ("7-1", "7-2", "7-3")
        );
        assert_eq!(
            shown.take("Your microphone is muted in OBS"),
            [muted, again]
        );
        assert!(shown.take("Your microphone is muted in OBS").is_empty());
        assert_eq!(shown.take("Rookwood is raiding"), [raid]);
    }

    #[test]
    fn keeps_the_last_ones_only() {
        let mut shown = Shown::new(1);
        for n in 0..=KEPT {
            shown.name(format!("{n}"));
        }
        assert!(shown.take("0").is_empty());
        assert_eq!(shown.take("1").len(), 1);
    }

    #[test]
    fn writes_names_that_windows_can_read() {
        let written = xml(false, "Kettle_Kat <3 & co", "\u{fffe}5 > 4");
        assert_eq!(
            written,
            r#"<toast><visual><binding template="ToastGeneric"><text>Kettle_Kat &lt;3 &amp; co</text><text>5 &gt; 4</text></binding></visual><audio silent="true"/></toast>"#
        );
        assert!(!xml(true, "Title", "").contains("audio"));
        XmlDocument::new()
            .unwrap()
            .LoadXml(&HSTRING::from(written))
            .unwrap();
    }
}
