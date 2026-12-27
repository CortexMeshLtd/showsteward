//! What other apps on this PC are playing, from Windows' own media sessions (the ones behind the
//! volume flyout), and play, pause, next and previous for one of them.
//!
//! Nothing is read until the Core asks, and reading stops when it says so. The Core names the apps
//! it wants: only their titles and artists are read at all. When it also asks which other apps have
//! a session ("Add an app"), they are named without what they play. Each comes with the program it is (program.rs).
//!
//! macOS offers apps nothing like it, so there the answer is always `media-none`.
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::Duration;

use crate::protocol::{CoreLine, MEDIA_NONE};

/// The thread that reads the sessions, started by the first request.
#[derive(Default)]
pub struct Media {
    to: Option<Sender<Message>>,
}

pub enum Message {
    Core(CoreLine),
    /// A session came or went (true), or one plays something else (false).
    Changed(bool),
}

impl Media {
    pub fn ask(&mut self, line: CoreLine) {
        if self.to.is_none() {
            if line == CoreLine::MediaOff {
                return;
            }
            let (to, from) = channel();
            let me = to.clone();
            thread::spawn(move || run(from, me));
            self.to = Some(to);
        }
        if let Some(to) = &self.to {
            let _ = to.send(Message::Core(line));
        }
    }
}

#[cfg(not(windows))]
fn run(from: Receiver<Message>, _me: Sender<Message>) {
    while let Ok(message) = from.recv() {
        if let Message::Core(CoreLine::Media { .. }) = message {
            crate::send(MEDIA_NONE);
        }
    }
}

#[cfg(windows)]
use windows_media::run;

/// A name for an app Windows has none for: "Spotify.exe" is "Spotify", and a store app's
/// "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" is "SpotifyMusic".
#[cfg_attr(not(windows), allow(dead_code))]
fn name_from_id(app: &str) -> String {
    let last = app.rsplit(['\\', '/']).next().unwrap_or(app);
    let last = match last.split_once('!') {
        Some((package, _)) => package
            .split('_')
            .next()
            .unwrap_or(package)
            .rsplit('.')
            .next()
            .unwrap_or(package),
        None => last
            .strip_suffix(".exe")
            .or_else(|| last.strip_suffix(".EXE"))
            .unwrap_or(last),
    };
    let mut chars = last.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => app.to_string(),
    }
}

/// A session's id: which one of its app's sessions, in Windows' order, and the app.
#[cfg_attr(not(windows), allow(dead_code))]
fn session_id(nth: usize, app: &str) -> String {
    format!("{nth}:{app}")
}

/// Read again this often whatever Windows says, for an app whose change it did not pass on.
#[cfg_attr(not(windows), allow(dead_code))]
const LOOK_AGAIN: Duration = Duration::from_secs(5);
/// Windows' media service may only be starting, as when the PC has just been signed in to: the Core
/// is told it has nothing only after it has failed this often.
#[cfg_attr(not(windows), allow(dead_code))]
const TRIES: u32 = 4;

/// How long to wait for a message before looking again, after Windows has failed `failed` times in a
/// row. It is never given up on while the Core asks.
#[cfg_attr(not(windows), allow(dead_code))]
fn look_again(failed: u32) -> Duration {
    match failed {
        0 => LOOK_AGAIN,
        1..TRIES => Duration::from_secs(3),
        _ => Duration::from_secs(60),
    }
}

#[cfg(windows)]
mod windows_media {
    use std::collections::HashMap;
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::Instant;

    use windows::Foundation::TypedEventHandler;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as WindowsSession,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
    };
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoTaskMemFree};
    use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};
    use windows::core::HSTRING;

    use super::*;
    use crate::protocol::{MediaAction, Session, media_line};

    /// An app often sends a new title and its artist one after the other: they are read together.
    const SETTLE: Duration = Duration::from_millis(80);
    /// An app that does not answer is left out this time.
    const ANSWER: Duration = Duration::from_secs(2);

    /// Waits for a Windows operation, but not for ever. None: it failed, or the app did not answer.
    macro_rules! finish {
        ($operation:expr) => {
            $operation.ok().and_then(|operation| {
                let (done, answer) = channel();
                operation
                    .when(move |result| {
                        let _ = done.send(result.ok());
                    })
                    .ok()?;
                answer.recv_timeout(ANSWER).ok().flatten()
            })
        };
    }

    /// What was found out about each app. A program that couldn't be told is looked for again now and then: the app may not have
    /// had its window yet.
    #[derive(Default)]
    struct Known {
        names: HashMap<String, String>,
        programs: HashMap<String, (Option<String>, Instant)>,
    }

    impl Known {
        fn name(&mut self, app: &str) -> String {
            self.names
                .entry(app.to_string())
                .or_insert_with(|| app_name(app))
                .clone()
        }
        fn program(&mut self, app: &str) -> String {
            let known = self
                .programs
                .get(app)
                .filter(|(exe, at)| exe.is_some() || at.elapsed() < LOOK_AGAIN);
            let exe = match known {
                Some((exe, _)) => exe.clone(),
                None => {
                    let exe = crate::program::of(app);
                    self.programs
                        .insert(app.to_string(), (exe.clone(), Instant::now()));
                    exe
                }
            };
            exe.unwrap_or_default()
        }
    }

    struct Watch {
        all: bool,
        apps: Vec<String>,
    }

    impl Watch {
        fn follows(&self, app: &str) -> bool {
            self.apps.iter().any(|a| a.eq_ignore_ascii_case(app))
        }
    }

    struct Held {
        session: WindowsSession,
        app: String,
        id: String,
        tokens: (Option<i64>, Option<i64>),
    }

    impl Drop for Held {
        fn drop(&mut self) {
            if let Some(token) = self.tokens.0 {
                let _ = self.session.RemoveMediaPropertiesChanged(token);
            }
            if let Some(token) = self.tokens.1 {
                let _ = self.session.RemovePlaybackInfoChanged(token);
            }
        }
    }

    /// Windows' list of sessions, and those this program reads.
    struct Open {
        manager: Manager,
        token: Option<i64>,
        held: Vec<Held>,
    }

    impl Drop for Open {
        fn drop(&mut self) {
            if let Some(token) = self.token {
                let _ = self.manager.RemoveSessionsChanged(token);
            }
        }
    }

    impl Open {
        fn new(me: &Sender<Message>) -> Option<Open> {
            let manager = finish!(Manager::RequestAsync())?;
            let to = me.clone();
            let token = manager
                .SessionsChanged(&TypedEventHandler::new(move |_, _| {
                    let _ = to.send(Message::Changed(true));
                    Ok(())
                }))
                .ok();
            Some(Open {
                manager,
                token,
                held: Vec::new(),
            })
        }

        /// The sessions there are now, with word of each change to them.
        fn gather(&mut self, watch: &Watch, me: &Sender<Message>) {
            self.held.clear();
            let Ok(sessions) = self.manager.GetSessions() else {
                return;
            };
            let mut counted: HashMap<String, usize> = HashMap::new();
            for session in sessions {
                let Ok(app) = session.SourceAppUserModelId().map(|id| id.to_string()) else {
                    continue;
                };
                let nth = counted
                    .entry(app.clone())
                    .and_modify(|n| *n += 1)
                    .or_insert(1);
                let id = session_id(*nth, &app);
                let follows = watch.follows(&app);
                if !follows && !watch.all {
                    continue;
                }
                let told = || {
                    let to = me.clone();
                    move || {
                        let _ = to.send(Message::Changed(false));
                        Ok(())
                    }
                };
                let (titles, playback) = (told(), told());
                let tokens = (
                    if follows {
                        session
                            .MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| titles()))
                            .ok()
                    } else {
                        None
                    },
                    session
                        .PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| playback()))
                        .ok(),
                );
                self.held.push(Held {
                    session,
                    app,
                    id,
                    tokens,
                });
            }
        }

        fn read(&self, watch: &Watch, known: &mut Known) -> Vec<Session> {
            let one = |held: &Held| {
                let playing = held
                    .session
                    .GetPlaybackInfo()
                    .and_then(|info| info.PlaybackStatus())
                    .is_ok_and(|s| s == PlaybackStatus::Playing);
                let (title, artist) = if watch.follows(&held.app) {
                    let words = finish!(held.session.TryGetMediaPropertiesAsync())?;
                    (
                        words.Title().unwrap_or_default().to_string(),
                        words.Artist().unwrap_or_default().to_string(),
                    )
                } else {
                    (String::new(), String::new())
                };
                let (name, exe) = (known.name(&held.app), known.program(&held.app));
                Some(Session {
                    id: held.id.clone(),
                    app: held.app.clone(),
                    name,
                    playing,
                    title,
                    artist,
                    exe,
                })
            };
            self.held.iter().filter_map(one).collect()
        }

        fn control(&self, watch: &Watch, action: MediaAction, id: &str) {
            let Some(held) = self
                .held
                .iter()
                .find(|h| h.id == id && watch.follows(&h.app))
            else {
                return;
            };
            let _ = match action {
                MediaAction::Play => finish!(held.session.TryPlayAsync()),
                MediaAction::Pause => finish!(held.session.TryPauseAsync()),
                MediaAction::Next => finish!(held.session.TrySkipNextAsync()),
                MediaAction::Previous => finish!(held.session.TrySkipPreviousAsync()),
            };
        }
    }

    /// The app's name on the Start menu, else one made from its id.
    fn app_name(app: &str) -> String {
        if app.contains("..") {
            return name_from_id(app);
        }
        // SAFETY: plain COM calls on this thread, which is in an apartment; the name is copied
        // before the memory Windows gave for it is handed back, once.
        let found = unsafe {
            SHCreateItemFromParsingName::<_, _, IShellItem>(
                &HSTRING::from(format!("shell:AppsFolder\\{app}")),
                None,
            )
            .and_then(|item| item.GetDisplayName(SIGDN_NORMALDISPLAY))
            .ok()
            .and_then(|name| {
                let text = name.to_string().ok();
                CoTaskMemFree(Some(name.0 as *const _));
                text
            })
        };
        found
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| name_from_id(app))
    }

    pub fn run(from: Receiver<Message>, me: Sender<Message>) {
        // SAFETY: this thread is new; it joins the process's multithreaded apartment.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let mut known = Known::default();
        let mut watch: Option<Watch> = None;
        let mut open: Option<Open> = None;
        let mut last = String::new();
        let mut failed = 0;
        loop {
            let first = if watch.is_some() {
                match from.recv_timeout(look_again(failed)) {
                    Err(RecvTimeoutError::Timeout) => Message::Changed(true),
                    Err(RecvTimeoutError::Disconnected) => return,
                    Ok(message) => message,
                }
            } else {
                let Ok(message) = from.recv() else { return };
                message
            };
            if matches!(first, Message::Changed(_)) {
                thread::sleep(SETTLE);
            }
            let mut gather = false;
            for message in std::iter::once(first).chain(from.try_iter()) {
                match message {
                    Message::Core(CoreLine::MediaOff) => {
                        watch = None;
                        open = None;
                        failed = 0;
                    }
                    Message::Core(CoreLine::Media { all, apps }) => {
                        watch = Some(Watch { all, apps });
                        // Said again even when it is the same: the Core waits for an answer.
                        last.clear();
                        gather = true;
                    }
                    Message::Core(CoreLine::MediaDo { action, session }) => {
                        if let (Some(open), Some(watch)) = (&open, &watch) {
                            open.control(watch, action, &session);
                        }
                    }
                    Message::Core(_) => {}
                    Message::Changed(sessions) => gather = gather || sessions,
                }
            }
            let Some(wanted) = &watch else { continue };
            if open.is_none() {
                open = Open::new(&me);
                gather = true;
            }
            let Some(open) = &mut open else {
                failed += 1;
                if failed >= TRIES && last != MEDIA_NONE {
                    crate::send(MEDIA_NONE);
                    last = MEDIA_NONE.to_string();
                }
                continue;
            };
            failed = 0;
            if gather {
                open.gather(wanted, &me);
            }
            let line = media_line(&open.read(wanted, &mut known));
            if line != last {
                crate::send(&line);
                last = line;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_not_ready_is_asked_again_soon_then_now_and_then() {
        let waits: Vec<u64> = (0..6).map(|failed| look_again(failed).as_secs()).collect();
        assert_eq!(waits, [5, 3, 3, 3, 60, 60]);
    }

    #[test]
    fn an_app_windows_has_no_name_for_still_gets_a_readable_one() {
        assert_eq!(name_from_id("Spotify.exe"), "Spotify");
        assert_eq!(name_from_id("chrome.exe"), "Chrome");
        assert_eq!(
            name_from_id(r"{6D809377-6AF0-444B-8957-A3773F02200E}\VideoLAN\VLC\vlc.exe"),
            "Vlc"
        );
        assert_eq!(
            name_from_id("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"),
            "SpotifyMusic"
        );
        assert_eq!(name_from_id(""), "");
    }
}
