//! ShowSteward's mixer (decision 81): takes the microphone, the chosen programs, and the alerts' and music's own pages, and gives OBS
//! one mix. A program of its own, so the sound goes on when the Core stops. How it is spoken to: packages/protocol/src/mixer.ts.
#![cfg_attr(not(test), windows_subsystem = "windows")]
#[cfg(windows)]
mod dsp;
#[cfg(windows)]
mod engine;
#[cfg(windows)]
mod server;
#[cfg(windows)]
mod windows_sound;
#[cfg(windows)]
mod wire;

#[cfg(not(windows))]
fn main() {
    eprintln!("The mixer is for Windows for now.");
    std::process::exit(2);
}

/// One line in the log. Never a key, nor the name of a program.
#[cfg(windows)]
pub fn log(line: &str) {
    use std::io::Write;
    static FILE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = FILE.lock();
    let Ok(folder) = std::env::var("SHOWSTEWARD_MIXER_LOGS") else {
        return;
    };
    let path = std::path::Path::new(&folder).join("mixer.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 1_000_000) {
        let _ = std::fs::rename(&path, path.with_extension("old.log"));
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(file, "{now} {line}");
    }
}

#[cfg(windows)]
fn main() {
    use std::sync::{Arc, mpsc};
    let from = |name: &str| std::env::var(name).unwrap_or_default();
    std::panic::set_hook(Box::new(|what| {
        // Half a mixer would be silent with nobody told: it ends, and the Core starts it again.
        log(&format!("stopped by a fault: {what}"));
        std::process::exit(101);
    }));
    // Only Windows' sliders, put back as they were.
    if let Ok(before) = std::env::var("SHOWSTEWARD_MIXER_RESTORE") {
        engine::restore(serde_json::from_str(&before).unwrap_or_default());
        std::process::exit(0);
    }
    let keys = server::Keys {
        mix: from("SHOWSTEWARD_MIXER_MIX_KEY"),
        input: from("SHOWSTEWARD_MIXER_INPUT_KEY"),
        control: from("SHOWSTEWARD_MIXER_CONTROL_KEY"),
    };
    let Ok(port) = from("SHOWSTEWARD_MIXER_PORT").parse::<u16>() else {
        std::process::exit(2)
    };
    if [&keys.mix, &keys.input, &keys.control]
        .iter()
        .any(|k| k.len() < 32)
    {
        std::process::exit(2);
    }
    let Ok(listener) = std::net::TcpListener::bind(("127.0.0.1", port)) else {
        std::process::exit(3)
    };
    server::build();
    log("started");
    let (shared, joined) = (
        Arc::new(engine::Shared::new()),
        Arc::new(server::Joined::default()),
    );
    let (send, commands) = mpsc::channel();
    let (s, j) = (shared.clone(), joined.clone());
    std::thread::spawn(move || engine::mix(&s, &j));
    let (s, j) = (shared.clone(), joined.clone());
    std::thread::spawn(move || engine::keep(&s, &j));
    let s = shared.clone();
    std::thread::spawn(move || engine::slide(&s));
    let s = shared.clone();
    std::thread::spawn(move || s.headphones.play());
    let (s, j) = (shared, joined.clone());
    std::thread::spawn(move || engine::follow(&s, &j, commands));
    server::serve(listener, port, keys, joined, send);
}
