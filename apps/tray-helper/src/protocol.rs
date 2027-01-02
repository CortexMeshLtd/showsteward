//! The line protocol with the Core, over this program's stdin and stdout.
//! The Core's side and the full description are in packages/core/src/tray/protocol.ts.
//!
//! Core -> helper (stdin):
//!   `status <ok|degraded|failed> <text>`     the menu heading and the tooltip
//!   `live <on|off> <text>`                   the heading while live ("live 1:42") and the pink dot
//!   `alerts <paused|running>`                "Pause alerts" or "Resume alerts"
//!   `music <none|playing|paused> <title>`    "Pause music" or "Play music", with the track beside it
//!   `panic <on|off>`                         "Panic" or "Undo the panic button", and the red dot
//!   `notify <sound|silent> <title>\t<text>`  a system notification
//!   `notify-gone <title>`                    the problem it told of is over: out of the system's list (Windows)
//!   `media off`                              stop reading what other apps play
//!   `media <only|all> <app>\t<app>...`       read these apps' sessions, with their titles; `all`: say too
//!                                            which other apps have one, without their titles
//!   `media-do <action> <session>`            play, pause, next or previous, to one session of a read app
//!   `alive`                                  every few seconds, so that its silence can be noticed (watch.rs)
//!   `stopping`                               it is about to go, and means to
//!   `saved`                                  the answer to `ending`: everything kept in memory is on the disk
//! Helper -> Core (stdout): `ready`, `open`, `studio`, `compact`, `pause-alerts`, `resume-alerts`,
//! `pause-music`, `play-music`, `panic`, `undo-panic`, `quit`, `ending`
//! (Windows is signing out or shutting down; ending.rs), `media-none` (this system does not offer it), and after each change
//! while reading: `media`, then for each session U+001E and its fields with U+001F between them:
//! session, app, the app's name, `playing` or `paused`, title, artist, its program's file name ("" when it isn't known)
//! Unknown lines are ignored. End of stdin means the Core has gone.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Ok,
    Degraded,
    Failed,
}

#[derive(Debug, PartialEq, Eq)]
pub enum CoreLine {
    Status {
        state: State,
        text: String,
    },
    Live {
        on: bool,
        text: String,
    },
    Alerts {
        paused: bool,
    },
    /// None: nothing to play, so the entry is greyed.
    Music(Option<Music>),
    Panic {
        on: bool,
    },
    Notify {
        sound: bool,
        title: String,
        text: String,
    },
    NotifyGone {
        title: String,
    },
    MediaOff,
    Media {
        all: bool,
        apps: Vec<String>,
    },
    MediaDo {
        action: MediaAction,
        session: String,
    },
    Alive,
    Stopping,
    Saved,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MediaAction {
    Play,
    Pause,
    Next,
    Previous,
}

/// One media session as the Core is told of it. The title and artist are "" for an app that is not
/// one of those asked for: what it plays never leaves this program.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Session {
    pub id: String,
    pub app: String,
    pub name: String,
    pub playing: bool,
    pub title: String,
    pub artist: String,
    /// "spotify.exe" (program.rs), or "".
    pub exe: String,
}

/// What the player is doing, for the "Pause music" entry.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Music {
    pub playing: bool,
    pub title: String,
}

/// Commands this program sends to the Core.
pub const READY: &str = "ready";
pub const OPEN: &str = "open";
pub const STUDIO: &str = "studio";
pub const COMPACT: &str = "compact";
pub const PAUSE_ALERTS: &str = "pause-alerts";
pub const RESUME_ALERTS: &str = "resume-alerts";
pub const PAUSE_MUSIC: &str = "pause-music";
pub const PLAY_MUSIC: &str = "play-music";
pub const PANIC: &str = "panic";
pub const UNDO_PANIC: &str = "undo-panic";
pub const QUIT: &str = "quit";
#[cfg_attr(not(windows), allow(dead_code))]
pub const ENDING: &str = "ending";
pub const MEDIA_NONE: &str = "media-none";

/// Before each session on a `media` line, and between a session's fields.
const SESSION_MARK: char = '\u{1e}';
const FIELD_MARK: char = '\u{1f}';
/// The longest title, artist or app id sent.
const MAX_MEDIA_CHARS: usize = 300;

/// Windows tooltips hold at most 127 UTF-16 units; keep well inside that.
const MAX_TOOLTIP_CHARS: usize = 120;

/// Control characters become spaces; the result is trimmed.
fn plain(text: &str) -> String {
    let text: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    text.trim().to_string()
}

/// One line from the Core, or None for anything this version does not know.
pub fn parse_line(line: &str) -> Option<CoreLine> {
    let line = line.trim_end_matches(['\r', '\n']);
    let (verb, rest) = line.split_once(' ').unwrap_or((line, ""));
    match verb {
        "status" => {
            let (word, text) = rest.split_once(' ').unwrap_or((rest, ""));
            let state = match word {
                "ok" => State::Ok,
                "degraded" => State::Degraded,
                "failed" => State::Failed,
                _ => return None,
            };
            let text = plain(text);
            Some(CoreLine::Status {
                state,
                text: if text.is_empty() {
                    "Running".to_string()
                } else {
                    text
                },
            })
        }
        "live" => {
            let (word, text) = rest.split_once(' ').unwrap_or((rest, ""));
            let on = match word {
                "on" => true,
                "off" => false,
                _ => return None,
            };
            Some(CoreLine::Live {
                on,
                text: plain(text),
            })
        }
        "alerts" => match rest.trim() {
            "paused" => Some(CoreLine::Alerts { paused: true }),
            "running" => Some(CoreLine::Alerts { paused: false }),
            _ => None,
        },
        "music" => {
            let (word, title) = rest.split_once(' ').unwrap_or((rest, ""));
            let playing = match word {
                "none" => return Some(CoreLine::Music(None)),
                "playing" => true,
                "paused" => false,
                _ => return None,
            };
            Some(CoreLine::Music(Some(Music {
                playing,
                title: plain(title),
            })))
        }
        "panic" => match rest.trim() {
            "on" => Some(CoreLine::Panic { on: true }),
            "off" => Some(CoreLine::Panic { on: false }),
            _ => None,
        },
        "notify" => {
            let (word, body) = rest.split_once(' ').unwrap_or((rest, ""));
            let sound = match word {
                "sound" => true,
                "silent" => false,
                _ => return None,
            };
            let (title, text) = body.split_once('\t').unwrap_or((body, ""));
            let title = plain(title);
            if title.is_empty() {
                return None;
            }
            Some(CoreLine::Notify {
                sound,
                title,
                text: plain(text),
            })
        }
        "notify-gone" => {
            let title = plain(rest);
            (!title.is_empty()).then_some(CoreLine::NotifyGone { title })
        }
        "media" => {
            let (word, apps) = rest.split_once(' ').unwrap_or((rest, ""));
            let all = match word {
                "off" => return Some(CoreLine::MediaOff),
                "only" => false,
                "all" => true,
                _ => return None,
            };
            let apps = apps
                .split('\t')
                .filter(|app| !app.is_empty())
                .map(String::from)
                .collect();
            Some(CoreLine::Media { all, apps })
        }
        "media-do" => {
            let (word, session) = rest.split_once(' ')?;
            let action = match word {
                "play" => MediaAction::Play,
                "pause" => MediaAction::Pause,
                "next" => MediaAction::Next,
                "previous" => MediaAction::Previous,
                _ => return None,
            };
            Some(CoreLine::MediaDo {
                action,
                session: session.to_string(),
            })
        }
        "alive" => Some(CoreLine::Alive),
        "stopping" => Some(CoreLine::Stopping),
        "saved" => Some(CoreLine::Saved),
        _ => None,
    }
}

/// The `media` line: every session in one line, so the Core never sees half a change.
pub fn media_line(sessions: &[Session]) -> String {
    let mut line = String::from("media");
    for s in sessions {
        line.push(SESSION_MARK);
        let playing = if s.playing { "playing" } else { "paused" };
        let fields = [
            &field(&s.id),
            &field(&s.app),
            &field(&s.name),
            playing,
            &field(&s.title),
            &field(&s.artist),
            &field(&s.exe),
        ];
        line.push_str(&fields.join(&FIELD_MARK.to_string()));
    }
    line
}

/// Another app's words, safe on one line: the Core also ends a line at U+2028 and U+2029.
fn field(text: &str) -> String {
    let text: String = text.chars().take(MAX_MEDIA_CHARS).collect();
    plain(&text.replace(['\u{2028}', '\u{2029}'], " "))
}

/// The icon's tooltip: product name and status, cut on a character boundary.
pub fn tooltip(text: &str) -> String {
    let full = format!("ShowSteward: {text}");
    if full.chars().count() <= MAX_TOOLTIP_CHARS {
        return full;
    }
    let cut: String = full.chars().take(MAX_TOOLTIP_CHARS - 1).collect();
    format!("{}…", cut.trim_end())
}

/// The menu's heading (mock-up D-26): "ShowSteward · live 1:42" while live, else the status.
pub fn heading(live: Option<&str>, status: &str) -> String {
    match live {
        Some(text) if !text.is_empty() => format!("ShowSteward · {text}"),
        _ => format!("ShowSteward · {status}"),
    }
}

/// The "Pause music" entry, with the track's title where the menu puts a hint: after a tab on
/// Windows, in brackets elsewhere. An ampersand would underline a letter, so it is doubled.
/// And whether it can be chosen: it is grey while there is nothing to play.
pub fn music_entry(music: Option<&Music>) -> (String, bool) {
    let words = if music.is_some_and(|m| !m.playing) {
        "Play music"
    } else {
        "Pause music"
    };
    let words = match music {
        Some(m) if !m.title.is_empty() => {
            let title = m.title.replace('&', "&&");
            if cfg!(windows) {
                format!("{words}\t{title}")
            } else {
                format!("{words} ({title})")
            }
        }
        _ => words.to_string(),
    };
    (words, music.is_some())
}

/// The dot on the icon: panic's is the red one, whatever else is going on.
pub fn dot(core: State, panic_on: bool) -> State {
    if panic_on { State::Failed } else { core }
}

/// A menu entry that does one of two things, by how things are: its words, and what it sends.
pub type Entry = (&'static str, &'static str);
pub fn alerts_entry(paused: bool) -> Entry {
    if paused {
        ("Resume alerts", RESUME_ALERTS)
    } else {
        ("Pause alerts", PAUSE_ALERTS)
    }
}
/// At once: there is nothing to hold in a menu (decision record 45).
pub fn panic_entry(on: bool) -> Entry {
    if on {
        ("Undo the panic button", UNDO_PANIC)
    } else {
        ("Panic", PANIC)
    }
}
pub fn music_command(playing: bool) -> &'static str {
    if playing { PAUSE_MUSIC } else { PLAY_MUSIC }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_status_lines_and_ignores_the_rest() {
        assert_eq!(
            parse_line("status ok Running · overlays on port 4800\r\n"),
            Some(CoreLine::Status {
                state: State::Ok,
                text: "Running · overlays on port 4800".into()
            })
        );
        assert_eq!(
            parse_line("status failed Problem: no\tport"),
            Some(CoreLine::Status {
                state: State::Failed,
                text: "Problem: no port".into()
            })
        );
        assert_eq!(
            parse_line("status degraded"),
            Some(CoreLine::Status {
                state: State::Degraded,
                text: "Running".into()
            })
        );
        assert_eq!(parse_line("status shiny text"), None);
        assert_eq!(parse_line("menu add Something"), None);
        assert_eq!(parse_line(""), None);
    }

    #[test]
    fn parses_live_alerts_panic_and_notify_lines() {
        assert_eq!(
            parse_line("live on live 1:42"),
            Some(CoreLine::Live {
                on: true,
                text: "live 1:42".into()
            })
        );
        assert_eq!(
            parse_line("live off"),
            Some(CoreLine::Live {
                on: false,
                text: "".into()
            })
        );
        assert_eq!(parse_line("live maybe"), None);
        assert_eq!(
            parse_line("alerts paused"),
            Some(CoreLine::Alerts { paused: true })
        );
        assert_eq!(
            parse_line("alerts running\r\n"),
            Some(CoreLine::Alerts { paused: false })
        );
        assert_eq!(parse_line("alerts sideways"), None);
        assert_eq!(parse_line("panic on"), Some(CoreLine::Panic { on: true }));
        assert_eq!(
            parse_line("panic off\r\n"),
            Some(CoreLine::Panic { on: false })
        );
        assert_eq!(parse_line("panic now"), None);
        assert_eq!(
            parse_line("notify sound Frames are being dropped\tOBS dropped 6% of frames."),
            Some(CoreLine::Notify {
                sound: true,
                title: "Frames are being dropped".into(),
                text: "OBS dropped 6% of frames.".into()
            })
        );
        assert_eq!(
            parse_line("notify silent Back\t"),
            Some(CoreLine::Notify {
                sound: false,
                title: "Back".into(),
                text: "".into()
            })
        );
        assert_eq!(parse_line("notify loud Title\ttext"), None);
        assert_eq!(parse_line("notify sound \ttext"), None);
        assert_eq!(
            parse_line("notify-gone Frames are being dropped\r\n"),
            Some(CoreLine::NotifyGone {
                title: "Frames are being dropped".into()
            })
        );
        assert_eq!(parse_line("notify-gone "), None);
    }

    #[test]
    fn parses_what_the_watch_needs() {
        assert_eq!(parse_line("alive\r\n"), Some(CoreLine::Alive));
        assert_eq!(parse_line("stopping\n"), Some(CoreLine::Stopping));
        assert_eq!(parse_line("saved\n"), Some(CoreLine::Saved));
    }

    #[test]
    fn parses_media_lines() {
        let apps = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(parse_line("media off\r\n"), Some(CoreLine::MediaOff));
        assert_eq!(
            parse_line("media only Spotify.exe\tPretzel Rocks\n"),
            Some(CoreLine::Media {
                all: false,
                apps: apps(&["Spotify.exe", "Pretzel Rocks"])
            })
        );
        assert_eq!(
            parse_line("media all"),
            Some(CoreLine::Media {
                all: true,
                apps: vec![]
            })
        );
        assert_eq!(parse_line("media some Spotify.exe"), None);
        assert_eq!(
            parse_line("media-do pause 1:Pretzel Rocks"),
            Some(CoreLine::MediaDo {
                action: MediaAction::Pause,
                session: "1:Pretzel Rocks".into()
            })
        );
        assert_eq!(parse_line("media-do stop 1:Spotify.exe"), None);
        assert_eq!(parse_line("media-do play"), None);
    }

    #[test]
    fn a_media_line_holds_every_session_and_no_stray_line_ends() {
        let session = |title: &str, playing| Session {
            id: "1:a.exe".into(),
            app: "a.exe".into(),
            name: "A".into(),
            playing,
            title: title.into(),
            artist: "Hold Music Heroes".into(),
            exe: "a.exe".into(),
        };
        assert_eq!(media_line(&[]), "media");
        assert_eq!(
            media_line(&[
                session("Paper\u{2028}weight\nWaltz\u{1f}", true),
                session("", false)
            ]),
            "media\u{1e}1:a.exe\u{1f}a.exe\u{1f}A\u{1f}playing\u{1f}Paper weight Waltz\u{1f}Hold Music Heroes\u{1f}a.exe\u{1e}1:a.exe\u{1f}a.exe\u{1f}A\u{1f}paused\u{1f}\u{1f}Hold Music Heroes\u{1f}a.exe"
        );
        assert_eq!(field(&"é".repeat(400)).chars().count(), MAX_MEDIA_CHARS);
    }

    #[test]
    fn parses_music_lines_and_words_the_entry() {
        let playing = Music {
            playing: true,
            title: "Salt & Copper".into(),
        };
        assert_eq!(
            parse_line("music playing Salt & Copper\r\n"),
            Some(CoreLine::Music(Some(playing.clone())))
        );
        assert_eq!(parse_line("music none"), Some(CoreLine::Music(None)));
        assert_eq!(parse_line("music sideways"), None);
        assert_eq!(music_entry(None), ("Pause music".into(), false));
        assert_eq!(
            music_entry(Some(&Music {
                playing: false,
                title: "".into()
            })),
            ("Play music".into(), true)
        );
        let (words, can_be_chosen) = music_entry(Some(&playing));
        assert!(words.starts_with("Pause music"));
        assert!(words.contains("Salt && Copper"));
        assert!(can_be_chosen);
    }

    #[test]
    fn an_entry_sends_what_it_says() {
        assert_eq!(alerts_entry(false), ("Pause alerts", "pause-alerts"));
        assert_eq!(alerts_entry(true), ("Resume alerts", "resume-alerts"));
        assert_eq!(panic_entry(false), ("Panic", "panic"));
        assert_eq!(panic_entry(true), ("Undo the panic button", "undo-panic"));
        assert_eq!(music_command(true), "pause-music");
        assert_eq!(music_command(false), "play-music");
    }

    #[test]
    fn the_dot_is_red_while_panic_is_on() {
        for core in [State::Ok, State::Degraded, State::Failed] {
            assert_eq!(dot(core, true), State::Failed);
            assert_eq!(dot(core, false), core);
        }
    }

    #[test]
    fn tooltip_is_cut_on_a_character_boundary() {
        assert_eq!(tooltip("Running"), "ShowSteward: Running");
        let long = tooltip(&"é".repeat(300));
        assert_eq!(long.chars().count(), MAX_TOOLTIP_CHARS);
        assert!(long.ends_with('…'));
    }

    #[test]
    fn heading_says_live_while_live() {
        assert_eq!(
            heading(Some("live 1:42"), "Running"),
            "ShowSteward · live 1:42"
        );
        assert_eq!(heading(None, "Running"), "ShowSteward · Running");
        assert_eq!(heading(Some(""), "Running"), "ShowSteward · Running");
    }
}
