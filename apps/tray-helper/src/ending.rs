//! Windows is signing out, restarting or shutting down. The Core has no window and no console, so
//! Windows ends it without a word and what it saves only now and then (viewer points, who has chatted)
//! would be lost. Windows does ask every program with a window: this one has a hidden window for that,
//! tells the Core (`ending`), and keeps Windows waiting until the Core says `saved`, a few seconds at most.
//!
//! The window is an ordinary one that is never shown: Windows doesn't ask message-only windows. It lives on
//! a thread of its own, so waiting there holds up nothing else.

use std::sync::{Condvar, Mutex};
use std::time::Duration;

/// Windows gives a program 5 seconds before it says that it is stopping the shutdown.
const WAIT: Duration = Duration::from_secs(3);

/// Whether the Core has answered since it was last asked.
static SAVED: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());

/// The Core said `saved`.
pub fn saved() {
    if let Ok(mut done) = SAVED.0.lock() {
        *done = true;
        SAVED.1.notify_all();
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn ask(tell: impl Fn()) {
    if let Ok(mut done) = SAVED.0.lock() {
        *done = false;
    }
    tell();
}

/// True once the Core has answered; false when it took longer than `limit`.
#[cfg_attr(not(windows), allow(dead_code))]
fn wait(limit: Duration) -> bool {
    let Ok(done) = SAVED.0.lock() else {
        return false;
    };
    SAVED
        .1
        .wait_timeout_while(done, limit, |done| !*done)
        .is_ok_and(|(done, _)| *done)
}

/// Elsewhere the system tells the Core itself (SIGTERM).
#[cfg(not(windows))]
pub fn watch(_tell: fn()) {}

/// Listens for the end of the session from now on. `tell` says `ending` to the Core.
#[cfg(windows)]
pub fn watch(tell: fn()) {
    use std::sync::OnceLock;

    static TELL: OnceLock<fn()> = OnceLock::new();
    if TELL.set(tell).is_err() {
        return;
    }

    type Handle = *mut core::ffi::c_void;
    #[repr(C)]
    struct Class {
        style: u32,
        procedure: unsafe extern "system" fn(Handle, u32, usize, isize) -> isize,
        class_extra: i32,
        window_extra: i32,
        instance: Handle,
        icon: Handle,
        cursor: Handle,
        background: Handle,
        menu_name: *const u16,
        class_name: *const u16,
    }
    #[repr(C)]
    struct Message {
        window: Handle,
        message: u32,
        w: usize,
        l: isize,
        time: u32,
        x: i32,
        y: i32,
        private: u32,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn RegisterClassW(class: *const Class) -> u16;
        fn CreateWindowExW(
            ex_style: u32,
            class_name: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: Handle,
            menu: Handle,
            instance: Handle,
            param: Handle,
        ) -> Handle;
        fn DefWindowProcW(window: Handle, message: u32, w: usize, l: isize) -> isize;
        fn GetMessageW(message: *mut Message, window: Handle, first: u32, last: u32) -> i32;
        fn DispatchMessageW(message: *const Message) -> isize;
    }
    const WM_QUERYENDSESSION: u32 = 0x0011;
    const WM_ENDSESSION: u32 = 0x0016;

    unsafe extern "system" fn procedure(window: Handle, message: u32, w: usize, l: isize) -> isize {
        match message {
            // Asked first, while everything still runs. Always yes: this program never holds a shutdown up for long.
            WM_QUERYENDSESSION => {
                if let Some(tell) = TELL.get() {
                    ask(tell);
                }
                1
            }
            // It happens (1), or another program called it off (0). Once this answers, Windows may end both programs.
            WM_ENDSESSION => {
                if w != 0 {
                    wait(WAIT);
                }
                0
            }
            // SAFETY: the values Windows gave, passed on unchanged.
            _ => unsafe { DefWindowProcW(window, message, w, l) },
        }
    }

    std::thread::spawn(|| {
        let name: Vec<u16> = "ShowStewardSessionEnd\0".encode_utf16().collect();
        let none = std::ptr::null_mut();
        let class = Class {
            style: 0,
            procedure,
            class_extra: 0,
            window_extra: 0,
            instance: none,
            icon: none,
            cursor: none,
            background: none,
            menu_name: std::ptr::null(),
            class_name: name.as_ptr(),
        };
        // SAFETY: plain Win32 calls. The class and the name outlive the window, which lives as long as this
        // thread's loop. A failure only means that nothing is saved early, as before.
        unsafe {
            if RegisterClassW(&class) == 0 {
                return;
            }
            let window = CreateWindowExW(
                0,
                name.as_ptr(),
                name.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                none,
                none,
                none,
                none,
            );
            if window.is_null() {
                return;
            }
            let mut message: Message = std::mem::zeroed();
            while GetMessageW(&mut message, none, 0, 0) > 0 {
                DispatchMessageW(&message);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_the_core_to_say_saved_but_not_for_ever_and_asks_afresh_each_time() {
        // No time at all: nothing has been said, and it does not wait for ever.
        ask(|| {});
        assert!(!wait(Duration::ZERO));
        // The Core answers from another thread, before the wait or during it; the limit is only for a test that fails.
        ask(|| {
            std::thread::spawn(saved);
        });
        assert!(wait(Duration::from_secs(60)));
        assert!(wait(Duration::ZERO), "it stays said");
        ask(|| {});
        assert!(!wait(Duration::ZERO));
    }
}
