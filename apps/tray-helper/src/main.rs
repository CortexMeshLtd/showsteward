//! ShowSteward's tray helper: a tray (menu bar) icon with a small menu (mock-up D-26), and the
//! system notifications the Core asks for while no ShowSteward window is open (X-08). On Windows it
//! also says what other apps are playing, while the Core asks (media.rs). No window, no web view.
//!
//! The Core starts this program as its child and owns its lifetime. They talk over this program's
//! stdin and stdout (see protocol.rs). When stdin reaches its end, the Core has stopped or died:
//! the icon is removed and the program exits, so it can never outlive the Core. Started as
//! `watch <program> [args...]`, it starts that program when the Core stops answering (watch.rs).
#![cfg_attr(not(test), windows_subsystem = "windows")]

mod ending;
mod icon;
mod launch;
mod media;
#[cfg_attr(not(windows), allow(dead_code))]
mod program;
mod protocol;
mod shown;
mod watch;

use std::io::{BufRead, Write};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use protocol::{CoreLine, State};
use shown::Shown;
use tao::event::{Event, StartCause};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use watch::Watch;

/// How soon a change the system refused (Explorer starting or busy) is tried again.
const TRY_AGAIN: Duration = Duration::from_secs(5);

enum UserEvent {
    Menu(MenuEvent),
    Tray(TrayIconEvent),
    Core(CoreLine),
    CoreGone,
}

/// Sends one command to the Core. If the Core has gone, the write fails and the stdin watcher
/// ends this program shortly after, so the error is not worth reporting.
fn send(command: &str) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{command}");
    let _ = out.flush();
}

/// Lets the window program the Core is about to start bring its window to the front. Windows
/// gives the right to take the foreground to the program whose icon was clicked (this one); the
/// window program is started by the Core, so pass the right on.
#[cfg(windows)]
fn allow_foreground_handover() {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn AllowSetForegroundWindow(process_id: u32) -> i32;
    }
    const ASFW_ANY: u32 = u32::MAX;
    // SAFETY: a plain Win32 call with no pointers; failure only means Windows may flash the
    // taskbar button instead of raising the window.
    unsafe {
        AllowSetForegroundWindow(ASFW_ANY);
    }
}

#[cfg(not(windows))]
fn allow_foreground_handover() {}

fn open() {
    allow_foreground_handover();
    send(protocol::OPEN);
}

/// The system's small-icon size in pixels, which is the tray slot (16 at 100 % scaling, 24 at
/// 150 %, 32 at 200 %). Read after the event loop exists, which makes this process DPI-aware.
#[cfg(windows)]
fn tray_pixels() -> u32 {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetSystemMetrics(index: i32) -> i32;
    }
    const SM_CXSMICON: i32 = 49;
    // SAFETY: a plain Win32 query with no pointers.
    let pixels = unsafe { GetSystemMetrics(SM_CXSMICON) };
    if pixels > 0 { pixels as u32 } else { 32 }
}

#[cfg(not(windows))]
fn tray_pixels() -> u32 {
    32
}

fn make_icon(mark: &icon::Rgba, state: State, live: bool) -> Icon {
    let image = icon::with_status(mark.clone(), state, live);
    Icon::from_rgba(image.data, image.size, image.size).expect("icon")
}

/// Brings the icon and its tooltip up to date. False when the system refused either: what it
/// refused is still owed, and is tried again.
fn draw(
    tray: &TrayIcon,
    mark: &icon::Rgba,
    badge: &mut Shown<(State, bool)>,
    tooltip: &mut Shown<String>,
) -> bool {
    let icon_done = badge.bring_up_to_date(|(state, live)| {
        tray.set_icon(Some(make_icon(mark, *state, *live))).is_ok()
    });
    let tooltip_done = tooltip.bring_up_to_date(|text| tray.set_tooltip(Some(text)).is_ok());
    icon_done && tooltip_done
}

/// The installed app's identity for notifications: electron-builder's appId, which its installer
/// puts on the Start menu shortcut (Windows) and the app bundle (macOS). A copy run from source
/// is not installed, so Windows shows its notifications as PowerShell's.
const APP_ID: &str = "com.showsteward.app";

fn installed() -> bool {
    std::env::current_exe()
        .map(|exe| {
            exe.components()
                .any(|part| part.as_os_str().eq_ignore_ascii_case("resources"))
        })
        .unwrap_or(false)
}

/// Shows one system notification, off the event loop (macOS may wait for the user).
fn notify(sound: bool, title: String, text: String) {
    thread::spawn(move || {
        // WinRT needs COM on the calling thread; this thread is new, so join the process's MTA.
        #[cfg(windows)]
        // SAFETY: a plain Win32 call; a failure only means the notification may not show.
        unsafe {
            use windows_sys::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
            let _ = CoInitializeEx(std::ptr::null(), COINIT_MULTITHREADED as u32);
        }
        let mut note = notify_rust::Notification::new();
        note.appname("ShowSteward").summary(&title).body(&text);
        #[cfg(windows)]
        if installed() {
            note.app_id(APP_ID);
        }
        #[cfg(target_os = "macos")]
        if installed() {
            let _ = notify_rust::set_application(APP_ID);
        }
        #[cfg(any(windows, target_os = "macos"))]
        if sound {
            note.sound_name("Default");
        }
        let _ = (sound, note.show());
    });
}

fn with<T>(watch: &Mutex<Watch>, run: impl FnOnce(&mut Watch) -> T) -> T {
    run(&mut watch
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()))
}

/// Starts this program whenever the watch says the Core has stopped answering.
fn watch_core(watch: Arc<Mutex<Watch>>, program: String, args: Vec<String>) {
    thread::spawn(move || {
        loop {
            thread::sleep(watch::CHECK);
            if with(&watch, |w| w.check(Instant::now())) {
                // One that can't be started is tried again after the same wait as one that didn't help.
                let _ = launch::start(&program, &args);
            }
        }
    });
}

fn main() {
    // `launch <program> [args...]`: start a program with no inherited handles and exit (see launch.rs).
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("launch") {
        std::process::exit(launch::run(&args[2..]));
    }
    // The Core's environment has this one for itself; a window process started from here must be Electron, not Node.
    // SAFETY: no other thread is running yet.
    unsafe { std::env::remove_var("ELECTRON_RUN_AS_NODE") };
    let watch = Arc::new(Mutex::new(Watch::new(Instant::now())));
    if let (Some("watch"), Some(program)) = (args.get(1).map(String::as_str), args.get(2)) {
        watch_core(watch.clone(), program.clone(), args[3..].to_vec());
    }

    #[allow(unused_mut)]
    let mut event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();

    // macOS: a menu bar item only, no Dock icon. Untested.
    #[cfg(target_os = "macos")]
    {
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        event_loop.set_activation_policy(ActivationPolicy::Accessory);
    }

    let proxy = Mutex::new(event_loop.create_proxy());
    MenuEvent::set_event_handler(Some(Arc::new(move |e| {
        if let Ok(p) = proxy.lock() {
            let _ = p.send_event(UserEvent::Menu(e));
        }
    })));
    let proxy = event_loop.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |e| {
        let _ = proxy.send_event(UserEvent::Tray(e));
    }));

    ending::watch(|| send(protocol::ENDING));

    // Read the Core's lines until stdin ends; the end means the Core has gone.
    let proxy = event_loop.create_proxy();
    let core = watch.clone();
    thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            match protocol::parse_line(&line) {
                Some(CoreLine::Alive) => with(&core, |w| w.alive(Instant::now())),
                Some(CoreLine::Stopping) => with(&core, Watch::stopping),
                Some(CoreLine::Saved) => ending::saved(),
                Some(parsed) => {
                    if proxy.send_event(UserEvent::Core(parsed)).is_err() {
                        return;
                    }
                }
                None => {}
            }
        }
        let _ = proxy.send_event(UserEvent::CoreGone);
    });

    // D-26. Pause music is greyed while there is nothing to play.
    let heading_item = MenuItem::new(protocol::heading(None, "Starting…"), false, None);
    let open_item = MenuItem::new("Open dashboard", true, None);
    let compact_item = MenuItem::new("Compact mode", true, None);
    let studio_item = MenuItem::new("Open Studio", true, None);
    let alerts_item = MenuItem::new("Pause alerts", true, None);
    let music_item = MenuItem::new(protocol::music_entry(None), false, None);
    let panic_item = MenuItem::new("Panic", true, None);
    let quit_item = MenuItem::new("Quit ShowSteward", true, None);
    let menu = Menu::new();
    menu.append_items(&[
        &heading_item,
        &PredefinedMenuItem::separator(),
        &open_item,
        &compact_item,
        &studio_item,
        &PredefinedMenuItem::separator(),
        &alerts_item,
        &music_item,
        &PredefinedMenuItem::separator(),
        &panic_item,
        &PredefinedMenuItem::separator(),
        &quit_item,
    ])
    .expect("menu");
    let (open_id, compact_id, studio_id) = (
        open_item.id().clone(),
        compact_item.id().clone(),
        studio_item.id().clone(),
    );
    let music_id = music_item.id().clone();
    let (alerts_id, panic_id, quit_id) = (
        alerts_item.id().clone(),
        panic_item.id().clone(),
        quit_item.id().clone(),
    );

    let mark = icon::mark(tray_pixels());
    let mut tray = None;
    let mut menu = Some(menu);
    let mut badge = Shown::new((State::Ok, false));
    let mut tooltip = Shown::new(protocol::tooltip("Starting…"));
    let mut try_again: Option<Instant> = None;
    let mut status_text = String::from("Starting…");
    let mut live_text: Option<String> = None;
    let mut alerts_paused = false;
    let mut music_playing = false;
    let mut core_state = State::Ok;
    let mut panic_on = false;
    let mut media = media::Media::default();

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let mut redraw = try_again.is_some_and(|at| Instant::now() >= at);
        match event {
            // The icon is made once the loop runs (macOS requires that).
            Event::NewEvents(StartCause::Init) => {
                let built = TrayIconBuilder::new()
                    .with_menu(Box::new(menu.take().expect("menu used once")))
                    .with_menu_on_left_click(false)
                    .with_tooltip(protocol::tooltip("Starting…"))
                    .with_icon(make_icon(&mark, State::Ok, false))
                    .build();
                match built {
                    Ok(created) => {
                        tray = Some(created);
                        send(protocol::READY);
                    }
                    // The Core sees the exit and decides whether to try again.
                    Err(_) => *control_flow = ControlFlow::ExitWithCode(2),
                }
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Status { state, text })) => {
                tooltip.want(protocol::tooltip(&text));
                core_state = state;
                badge.want((
                    if panic_on { State::Failed } else { core_state },
                    badge.wanted().1,
                ));
                status_text = text;
                heading_item.set_text(protocol::heading(live_text.as_deref(), &status_text));
                redraw = true;
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Live { on, text })) => {
                live_text = if on { Some(text) } else { None };
                heading_item.set_text(protocol::heading(live_text.as_deref(), &status_text));
                badge.want((badge.wanted().0, on));
                redraw = true;
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Alerts { paused })) => {
                alerts_paused = paused;
                alerts_item.set_text(if paused {
                    "Resume alerts"
                } else {
                    "Pause alerts"
                });
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Music(music))) => {
                music_playing = music.as_ref().is_some_and(|m| m.playing);
                music_item.set_text(protocol::music_entry(music.as_ref()));
                music_item.set_enabled(music.is_some());
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Panic { on })) => {
                panic_on = on;
                panic_item.set_text(if on { "Undo the panic button" } else { "Panic" });
                // Panic's dot is the red one, whatever else is going on.
                badge.want((
                    if panic_on { State::Failed } else { core_state },
                    badge.wanted().1,
                ));
                redraw = true;
            }
            Event::UserEvent(UserEvent::Core(CoreLine::Notify { sound, title, text })) => {
                notify(sound, title, text)
            }
            Event::UserEvent(UserEvent::Core(
                line @ (CoreLine::MediaOff | CoreLine::Media { .. } | CoreLine::MediaDo { .. }),
            )) => {
                media.ask(line);
            }
            Event::UserEvent(UserEvent::Menu(e)) => {
                if e.id == open_id {
                    open();
                } else if e.id == compact_id {
                    // The window program the Core starts brings the dashboard forward as the strip.
                    allow_foreground_handover();
                    send(protocol::COMPACT);
                } else if e.id == studio_id {
                    allow_foreground_handover();
                    send(protocol::STUDIO);
                } else if e.id == alerts_id {
                    // The Core answers with the lane's new state, which changes the label.
                    send(if alerts_paused {
                        protocol::RESUME_ALERTS
                    } else {
                        protocol::PAUSE_ALERTS
                    });
                } else if e.id == music_id {
                    send(if music_playing {
                        protocol::PAUSE_MUSIC
                    } else {
                        protocol::PLAY_MUSIC
                    });
                } else if e.id == panic_id {
                    // At once: there is nothing to hold in a menu (decision record 45).
                    send(if panic_on {
                        protocol::UNDO_PANIC
                    } else {
                        protocol::PANIC
                    });
                } else if e.id == quit_id {
                    with(&watch, |w| w.quit_chosen(Instant::now()));
                    // The Core closes our stdin as it stops, which ends this program.
                    send(protocol::QUIT);
                }
            }
            // Left click on the icon opens the window (Windows and macOS; Linux reports no clicks).
            Event::UserEvent(UserEvent::Tray(TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            })) => open(),
            Event::UserEvent(UserEvent::CoreGone) => {
                tray.take(); // removes the icon
                *control_flow = ControlFlow::Exit;
                return;
            }
            _ => {}
        }
        if let (true, Some(tray)) = (redraw, &tray) {
            let done = draw(tray, &mark, &mut badge, &mut tooltip);
            try_again = if done {
                None
            } else {
                Some(Instant::now() + TRY_AGAIN)
            };
        }
        if let (ControlFlow::Wait, Some(at)) = (*control_flow, try_again) {
            *control_flow = ControlFlow::WaitUntil(at);
        }
    });
}
