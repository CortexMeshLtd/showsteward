//! Which program an app's media session belongs to, by its file's name ("spotify.exe"), so the mixer can take its sound.
//!
//! Windows names a session's app by an id: often the program's own name, but also a store app's
//! ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify") or one its maker chose ("com.squirrel.TIDAL.TIDAL"). It is looked up
//! where Windows itself keeps it, and never guessed from how names look: a wrong one would send another program's sound.

/// The file's name in small letters, when it is a program's.
fn file_name(path: &str) -> Option<String> {
    let last = path
        .trim()
        .trim_matches('"')
        .rsplit(['\\', '/'])
        .next()?
        .to_lowercase();
    (last.len() > 4
        && last.ends_with(".exe")
        && !last.contains([':', '*', '?', '"', '<', '>', '|']))
    .then_some(last)
}

/// The program a Start menu shortcut opens. One made by Squirrel opens "Update.exe" and names the real one after `--processStart`.
fn from_shortcut(target: &str, arguments: &str) -> Option<String> {
    let file = file_name(target)?;
    if file != "update.exe" {
        return Some(file);
    }
    let after = arguments
        .split_once("--processStart")?
        .1
        .trim_start_matches(['=', ' ']);
    let named = match after.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next(),
        None => after.split_whitespace().next(),
    };
    file_name(named?)
}

/// None: Windows doesn't say, or not while the app is closed.
#[cfg(windows)]
pub fn of(app: &str) -> Option<String> {
    // An app with no id of its own goes by its file.
    if let Some(file) = file_name(app) {
        return Some(file);
    }
    // A website installed as an app has a store app's id, and its window is a browser's.
    let found = if app.contains('!') {
        look::packaged(app)
    } else {
        look::shortcut(app)
    };
    found.or_else(|| look::window(app))
}

#[cfg(windows)]
mod look {
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, PROPERTYKEY};
    use windows::Win32::Storage::EnhancedStorage::{
        PKEY_AppUserModel_ID, PKEY_Link_Arguments, PKEY_Link_TargetParsingPath,
    };
    use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreForWindow,
    };
    use windows::Win32::UI::Shell::{IShellItem2, SHCreateItemFromParsingName};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId};
    use windows::core::{BOOL, HSTRING, PWSTR};

    struct Process {
        pid: u32,
        parent: u32,
        exe: String,
    }

    fn processes() -> Vec<Process> {
        let mut found = Vec::new();
        // SAFETY: plain Win32 calls on a snapshot this function opens and closes; `entry` says its own size, as they ask.
        unsafe {
            let Ok(all) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return found;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let mut more = Process32FirstW(all, &mut entry).is_ok();
            while more {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|c| *c == 0)
                    .unwrap_or(entry.szExeFile.len());
                found.push(Process {
                    pid: entry.th32ProcessID,
                    parent: entry.th32ParentProcessID,
                    exe: String::from_utf16_lossy(&entry.szExeFile[..end]),
                });
                more = Process32NextW(all, &mut entry).is_ok();
            }
            let _ = CloseHandle(all);
        }
        found
    }

    /// The id of a process that came as a store app.
    fn id_of(pid: u32) -> Option<String> {
        // SAFETY: the handle is this function's own and closed once; `length` is the room there is in `text`.
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut text = [0u16; 512];
            let mut length = text.len() as u32;
            let done =
                GetApplicationUserModelId(process, &mut length, Some(PWSTR(text.as_mut_ptr())));
            let _ = CloseHandle(process);
            (done.0 == 0).then(|| {
                String::from_utf16_lossy(
                    &text[..(length as usize).saturating_sub(1).min(text.len())],
                )
            })
        }
    }

    /// A store app that is open: the first of its processes, which started the others.
    pub fn packaged(app: &str) -> Option<String> {
        let mine: Vec<Process> = processes()
            .into_iter()
            .filter(|p| id_of(p.pid).is_some_and(|id| id.eq_ignore_ascii_case(app)))
            .collect();
        let first = mine
            .iter()
            .find(|p| !mine.iter().any(|q| q.pid == p.parent))
            .or(mine.first())?;
        super::file_name(&first.exe)
    }

    /// Text Windows made room for, copied and given back.
    fn owned(text: PWSTR) -> String {
        // SAFETY: `text` came from a call that hands over its memory, and it is freed once, after it was copied.
        unsafe {
            let copy = text.to_string().unwrap_or_default();
            CoTaskMemFree(Some(text.0 as *const _));
            copy
        }
    }

    /// What the app's place in the Start menu opens.
    pub fn shortcut(app: &str) -> Option<String> {
        if app.contains("..") {
            return None;
        }
        // SAFETY: plain COM calls on this thread, which is in an apartment.
        unsafe {
            let item: IShellItem2 = SHCreateItemFromParsingName(
                &HSTRING::from(format!("shell:AppsFolder\\{app}")),
                None,
            )
            .ok()?;
            let text = |key: &PROPERTYKEY| item.GetString(key).map(owned).unwrap_or_default();
            super::from_shortcut(
                &text(&PKEY_Link_TargetParsingPath),
                &text(&PKEY_Link_Arguments),
            )
        }
    }

    struct Search {
        app: String,
        pid: u32,
    }

    unsafe extern "system" fn is_it(window: HWND, search: LPARAM) -> BOOL {
        // SAFETY: `search` is the one `window()` below holds until EnumWindows has returned.
        unsafe {
            let search = &mut *(search.0 as *mut Search);
            let id = SHGetPropertyStoreForWindow::<IPropertyStore>(window)
                .and_then(|store| store.GetValue(&PKEY_AppUserModel_ID))
                .and_then(|value| PropVariantToStringAlloc(&value))
                .map(owned);
            if id.is_ok_and(|id| id.eq_ignore_ascii_case(&search.app)) {
                GetWindowThreadProcessId(window, Some(&mut search.pid));
            }
            BOOL::from(search.pid == 0)
        }
    }

    /// An open window that says it is this app's.
    pub fn window(app: &str) -> Option<String> {
        let mut search = Search {
            app: app.to_string(),
            pid: 0,
        };
        // SAFETY: `search` outlives the call, which runs `is_it` on this thread. Ended early, it says so as an error.
        unsafe {
            let _ = EnumWindows(Some(is_it), LPARAM(&mut search as *mut Search as isize));
        }
        processes()
            .into_iter()
            .find(|p| search.pid != 0 && p.pid == search.pid)
            .and_then(|p| super::file_name(&p.exe))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_goes_by_its_file_name_in_small_letters_and_nothing_else_does() {
        assert_eq!(file_name("Spotify.exe").as_deref(), Some("spotify.exe"));
        assert_eq!(
            file_name(r"{6D809377-6AF0-444B-8957-A3773F02200E}\VideoLAN\VLC\vlc.exe").as_deref(),
            Some("vlc.exe")
        );
        for id in [
            "Chrome",
            "com.squirrel.TIDAL.TIDAL",
            "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
            ".exe",
            "",
            "a.exe|b.exe",
        ] {
            assert_eq!(file_name(id), None, "{id}");
        }
    }

    #[test]
    fn a_shortcut_to_an_updater_names_the_program_it_starts() {
        assert_eq!(
            from_shortcut(r"C:\Apps\Google\chrome.exe", "").as_deref(),
            Some("chrome.exe")
        );
        assert_eq!(
            from_shortcut(r"C:\Apps\TIDAL\Update.exe", r#"--processStart "TIDAL.exe""#).as_deref(),
            Some("tidal.exe")
        );
        assert_eq!(
            from_shortcut(r"C:\Apps\TIDAL\Update.exe", "--processStart=TIDAL.exe --a").as_deref(),
            Some("tidal.exe")
        );
        assert_eq!(from_shortcut(r"C:\Apps\TIDAL\Update.exe", ""), None);
        assert_eq!(from_shortcut("https://music.example.com/", ""), None);
    }

    /// On a real PC, by hand: SHOWSTEWARD_APPS="Chrome;Microsoft.WindowsTerminal_8wekyb3d8bbwe!App" cargo test -- --ignored --nocapture
    #[cfg(windows)]
    #[test]
    #[ignore = "asks this PC about its own apps"]
    fn what_windows_says_of_real_apps() {
        use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
        // SAFETY: this test's own thread.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        for app in std::env::var("SHOWSTEWARD_APPS")
            .unwrap_or_default()
            .split(';')
        {
            println!("{app} -> {:?}", of(app));
        }
    }
}
