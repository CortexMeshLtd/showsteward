//! Launch mode: `showsteward-tray-helper launch <program> [args...]`
//!
//! Starts the program detached and without inheriting any handle, prints its process id on
//! stdout and exits. The window process uses it to start the Core on Windows.
//!
//! Why: Node starts every child with handle inheritance on, so a Core started straight from the
//! Electron window process gets copies of whatever handles Electron has marked inheritable. Measured
//! in task 1.8: such a window process often cannot exit after app.quit() until that Core exits,
//! even with no pipe between them and after the Core has closed its IPC connections. This program
//! is itself started by Node and so holds those handles for its short life, but passes none on.

/// The Windows command line for a program and its arguments, quoted the way the C runtime and
/// CommandLineToArgvW split it again.
pub fn command_line(program: &str, args: &[String]) -> String {
    let mut line = String::new();
    quote(program, &mut line);
    for arg in args {
        line.push(' ');
        quote(arg, &mut line);
    }
    line
}

fn quote(arg: &str, out: &mut String) {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{b}', '"']) {
        out.push_str(arg);
        return;
    }
    out.push('"');
    let mut backslashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
}

/// Starts the program; Ok(pid).
#[cfg(windows)]
pub fn launch(program: &str, args: &[String]) -> Result<u32, String> {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, GetLastError};
    use windows_sys::Win32::System::Threading::{
        CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP, CreateProcessW, DETACHED_PROCESS,
        PROCESS_INFORMATION, STARTUPINFOW,
    };

    let wide = |s: &str| {
        s.encode_utf16()
            .chain(std::iter::once(0))
            .collect::<Vec<u16>>()
    };
    let application = wide(program);
    let startup = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let base = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
    // Leave any job this program is in (an IDE or terminal may kill its job when it closes);
    // if the job does not allow that, start inside it.
    for flags in [base | CREATE_BREAKAWAY_FROM_JOB, base] {
        let mut line = wide(&command_line(program, args)); // CreateProcessW may write to it
        let mut info = PROCESS_INFORMATION::default();
        // SAFETY: every pointer is valid for the call: NUL-terminated UTF-16 strings that outlive
        // it, a STARTUPINFOW with cb set, and an out-structure. bInheritHandles is FALSE (0).
        let ok = unsafe {
            CreateProcessW(
                application.as_ptr(),
                line.as_mut_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                flags,
                std::ptr::null(),
                std::ptr::null(),
                &startup,
                &mut info,
            )
        };
        if ok != 0 {
            // SAFETY: handles just returned by CreateProcessW, closed once.
            unsafe {
                CloseHandle(info.hThread);
                CloseHandle(info.hProcess);
            }
            return Ok(info.dwProcessId);
        }
        // SAFETY: no arguments.
        let error = unsafe { GetLastError() };
        if error != ERROR_ACCESS_DENIED || flags == base {
            return Err(format!("could not start {program}: Windows error {error}"));
        }
    }
    unreachable!("the second attempt always returns")
}

#[cfg(not(windows))]
pub fn launch(_program: &str, _args: &[String]) -> Result<u32, String> {
    Err(
        "launch mode is for Windows only; elsewhere the window process starts the Core itself"
            .into(),
    )
}

/// Starts the window program for watch.rs, so that it outlives this one.
#[cfg(windows)]
pub fn start(program: &str, args: &[String]) -> Result<(), String> {
    launch(program, args).map(|_| ())
}

#[cfg(not(windows))]
pub fn start(program: &str, args: &[String]) -> Result<(), String> {
    use std::process::{Command, Stdio};
    let quiet = || Stdio::null();
    Command::new(program)
        .args(args)
        .stdin(quiet())
        .stdout(quiet())
        .stderr(quiet())
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Runs launch mode with the arguments after "launch". Returns the exit code.
pub fn run(args: &[String]) -> i32 {
    use std::io::Write;
    let Some((program, rest)) = args.split_first() else {
        let _ = writeln!(
            std::io::stderr(),
            "usage: showsteward-tray-helper launch <program> [args...]"
        );
        return 2;
    };
    match launch(program, rest) {
        Ok(pid) => {
            let mut out = std::io::stdout().lock();
            let _ = writeln!(out, "{pid}");
            let _ = out.flush();
            0
        }
        Err(message) => {
            let _ = writeln!(std::io::stderr(), "{message}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_like_the_c_runtime_splits() {
        let args = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            command_line(
                r"C:\Program Files\ShowSteward\ShowSteward.exe",
                &args(&[r"E:\app\main.js"])
            ),
            r#""C:\Program Files\ShowSteward\ShowSteward.exe" E:\app\main.js"#
        );
        assert_eq!(
            command_line(
                "a.exe",
                &args(&[
                    "",
                    "two words",
                    r"end\",
                    r#"say "hi""#,
                    r"C:\dir with space\"
                ])
            ),
            r#"a.exe "" "two words" end\ "say \"hi\"" "C:\dir with space\\""#
        );
    }
}
