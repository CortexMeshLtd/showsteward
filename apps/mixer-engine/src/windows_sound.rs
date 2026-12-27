//! Windows: the programs there are, one program's sound (process loopback, Windows 10 2004 or later), microphones and capture cards.
use std::collections::{HashMap, HashSet};
use std::mem::{ManuallyDrop, size_of};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::*;
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows::Win32::System::Com::StructuredStorage::{
    PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
};
use windows::Win32::System::Com::{
    BLOB, CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, STGM_READ,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::*;
use windows::Win32::System::Variant::VT_BLOB;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
};
use windows::core::{BOOL, HSTRING, IUnknown, Interface, PCWSTR, PWSTR, Ref, Result, implement, w};

use crate::dsp::Feed;
use crate::wire::{App, Device};

pub fn init() {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}
/// Windows' "Pro Audio" priority for the thread that asks, while it lives.
pub fn hurry() {
    let mut task = 0u32;
    let _ = unsafe { AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut task) };
}
fn format() -> WAVEFORMATEX {
    const FLOAT: u16 = 3; // WAVE_FORMAT_IEEE_FLOAT
    WAVEFORMATEX {
        wFormatTag: FLOAT,
        nChannels: 2,
        nSamplesPerSec: 48_000,
        nAvgBytesPerSec: 48_000 * 8,
        nBlockAlign: 8,
        wBitsPerSample: 32,
        cbSize: 0,
    }
}
fn devices() -> Result<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}
fn name_of(device: &IMMDevice) -> String {
    unsafe {
        device
            .OpenPropertyStore(STGM_READ)
            .and_then(|p| p.GetValue(&PKEY_Device_FriendlyName))
            .map(|v| v.to_string())
            .unwrap_or_default()
    }
}
fn id_of(device: &IMMDevice) -> String {
    unsafe {
        device.GetId().map_or_else(
            |_| String::new(),
            |id| {
                let text = id.to_string().unwrap_or_default();
                windows::Win32::System::Com::CoTaskMemFree(Some(id.0.cast()));
                text
            },
        )
    }
}

// ---------------------------------------------------------------- programs

#[derive(Clone, Debug)]
pub struct Program {
    pub pid: u32,
    pub parent: u32,
    pub exe: String,
    /// A store app's own folder: everything in it is that app. None for any other program.
    pub package: Option<Arc<str>>,
}
/// The folder a store app was installed in, from the path of one of its programs.
fn package_in(path: &str) -> Option<Arc<str>> {
    let path = path.to_lowercase();
    let (folder, _) = path.split_once("\\windowsapps\\")?.1.split_once('\\')?;
    (!folder.is_empty()).then(|| folder.into())
}
/// Asked of Windows once for each process: the list is made every second.
fn package_of(
    pid: u32,
    exe: &str,
    all: &mut HashMap<(u32, String), Option<Arc<str>>>,
) -> Option<Arc<str>> {
    all.entry((pid, exe.to_owned()))
        .or_insert_with(|| path_of(pid).and_then(|path| package_in(&path)))
        .clone()
}
static PACKAGES: Mutex<Option<HashMap<(u32, String), Option<Arc<str>>>>> = Mutex::new(None);

pub fn programs() -> Vec<Program> {
    let mut found = Vec::new();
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
            let n = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(0);
            found.push(Program {
                pid: entry.th32ProcessID,
                parent: entry.th32ParentProcessID,
                exe: String::from_utf16_lossy(&entry.szExeFile[..n]).to_lowercase(),
                package: None,
            });
            more = Process32NextW(all, &mut entry).is_ok();
        }
        let _ = CloseHandle(all);
    }
    let mut known = PACKAGES.lock().unwrap();
    let mut before = known.take().unwrap_or_default();
    for p in &mut found {
        p.package = package_of(p.pid, &p.exe, &mut before);
    }
    // Those that have ended go.
    *known = Some(
        found
            .iter()
            .map(|p| ((p.pid, p.exe.clone()), p.package.clone()))
            .collect(),
    );
    found
}
/// All a program's sound can come from: its own processes, and for a store app the others in its folder that they didn't start.
/// Apple Music's sound is made by "AMPLibraryAgent.exe", which Windows starts for it. `left_out`: a program that has a place of its own.
pub fn heard_as(all: &[Program], exe: &str, left_out: impl Fn(&str) -> bool) -> Vec<u32> {
    let mut found = roots(all, exe);
    let packages: HashSet<&Arc<str>> = all
        .iter()
        .filter(|p| p.exe == exe)
        .filter_map(|p| p.package.as_ref())
        .collect();
    let with_it: Vec<u32> = all
        .iter()
        .filter(|p| {
            p.exe != exe
                && p.package.as_ref().is_some_and(|x| packages.contains(x))
                && !left_out(&p.exe)
        })
        .map(|p| p.pid)
        .collect();
    // One over or under another would be heard twice.
    let over_own: HashSet<u32> = found.iter().flat_map(|pid| over(all, *pid)).collect();
    let more: Vec<u32> = with_it
        .iter()
        .copied()
        .filter(|pid| {
            !over_own.contains(pid)
                && !over(all, *pid)
                    .iter()
                    .skip(1)
                    .any(|up| found.contains(up) || with_it.contains(up))
        })
        .collect();
    found.extend(more);
    found
}
/// The first of a program's own processes: the ones it started are captured with it.
pub fn roots(all: &[Program], exe: &str) -> Vec<u32> {
    let mine: HashSet<u32> = all.iter().filter(|p| p.exe == exe).map(|p| p.pid).collect();
    all.iter()
        .filter(|p| p.exe == exe && (!mine.contains(&p.parent) || p.parent == p.pid))
        .map(|p| p.pid)
        .collect()
}
/// Everything over a process, itself first. A parent that has gone may have had its number used again, so it stops at a ring.
pub fn over(all: &[Program], pid: u32) -> Vec<u32> {
    let parents: HashMap<u32, u32> = all.iter().map(|p| (p.pid, p.parent)).collect();
    let (mut line, mut at) = (vec![pid], pid);
    while let Some(&up) = parents.get(&at) {
        if up == 0 || line.contains(&up) || line.len() > 40 {
            break;
        }
        line.push(up);
        at = up;
    }
    line
}

/// One program's row in Windows' volume mixer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Session {
    pub pid: u32,
    pub volume: f32,
    pub muted: bool,
    pub playing: bool,
    /// The highest it has been lately (`Sliders`): what is giving it back must never be more than the sound on its way still needs.
    pub lately: f32,
}
pub fn sessions() -> Vec<Session> {
    let mut found = Vec::new();
    each_session(|pid, session, slider| found.push(read(pid, session, slider)));
    found
}
fn read(pid: u32, session: &IAudioSessionControl2, slider: &ISimpleAudioVolume) -> Session {
    unsafe {
        let (volume, muted) = (
            slider.GetMasterVolume().unwrap_or(1.0),
            slider.GetMute().is_ok_and(BOOL::as_bool),
        );
        Session {
            pid,
            volume,
            muted,
            playing: session.GetState() == Ok(AudioSessionStateActive),
            lately: if muted { 0.0 } else { volume },
        }
    }
}

/// Windows' sliders, looked at every 5 ms, and moved in small steps.
///
/// A program's sound takes 25 to 40 ms from its slider to the mix. Turned up, the engine has to give back less before the louder sound
/// arrives, or viewers hear a bang (up to 90 dB too much); turned down, it may give back more only after the last loud sound has gone
/// by. So it goes by the highest the slider has been in the last `BEHIND` looks, which errs to the quiet side both ways.
#[derive(Default)]
pub struct Sliders {
    all: Vec<(
        u32,
        IAudioSessionControl2,
        ISimpleAudioVolume,
        std::collections::VecDeque<f32>,
    )>,
    looks: u32,
}
const BEHIND: usize = 10;
/// Down 1.5 dB a look, and up 0.5: on the way up the sound in the mix is 7 looks behind its slider, and that much too quiet meanwhile.
const DOWN: f32 = 1.189;
const UP: f32 = 1.06;
impl Sliders {
    /// `aims`: where each program's slider is to go; taken out once it is there.
    pub fn look(&mut self, aims: &mut HashMap<u32, f32>) -> Vec<Session> {
        if self.looks % 100 == 0 {
            let mut old = std::mem::take(&mut self.all);
            each_session(|pid, session, slider| {
                // The same session is another object each time it is asked for: its history is found by its place among the program's.
                let nth = self.all.iter().filter(|s| s.0 == pid).count();
                let history = old
                    .iter_mut()
                    .filter(|s| s.0 == pid)
                    .nth(nth)
                    .map(|s| std::mem::take(&mut s.3))
                    .unwrap_or_default();
                self.all
                    .push((pid, session.clone(), slider.clone(), history));
            });
        }
        self.looks = self.looks.wrapping_add(1);
        let mut there: HashSet<u32> = HashSet::new();
        let found = self
            .all
            .iter_mut()
            .map(|(pid, session, slider, history)| {
                let mut now = read(*pid, session, slider);
                if let Some(&aim) = aims.get(pid) {
                    // Silent before its mute is taken off.
                    let from = if now.muted {
                        SILENT_FOR_YOU
                    } else {
                        now.volume.max(SILENT_FOR_YOU)
                    };
                    let next = if aim > from {
                        (from * UP).min(aim)
                    } else {
                        (from / DOWN).max(aim)
                    };
                    unsafe {
                        let _ = slider.SetMasterVolume(next, std::ptr::null());
                        let _ = slider.SetMute(false, std::ptr::null());
                    }
                    (now.volume, now.muted, now.lately) = (next, false, next);
                    if (next - aim).abs() > aim * 0.001 {
                        there.insert(*pid);
                    }
                }
                history.push_back(now.lately);
                if history.len() > BEHIND {
                    history.pop_front();
                }
                now.lately = history.iter().copied().fold(0.0, f32::max);
                now
            })
            .collect();
        aims.retain(|pid, _| there.contains(pid));
        found
    }
}
fn each_session(mut each: impl FnMut(u32, &IAudioSessionControl2, &ISimpleAudioVolume)) {
    unsafe {
        // Every output, as a program may play to another than the default.
        let Ok(outputs) =
            devices().and_then(|d| d.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE))
        else {
            return;
        };
        for i in 0..outputs.GetCount().unwrap_or(0) {
            let Ok(manager) = outputs
                .Item(i)
                .and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
            else {
                continue;
            };
            let Ok(all) = manager.GetSessionEnumerator() else {
                continue;
            };
            for n in 0..all.GetCount().unwrap_or(0) {
                let Ok(session) = all
                    .GetSession(n)
                    .and_then(|s| s.cast::<IAudioSessionControl2>())
                else {
                    continue;
                };
                let (Ok(pid), Ok(slider)) =
                    (session.GetProcessId(), session.cast::<ISimpleAudioVolume>())
                else {
                    continue;
                };
                if pid == 0 {
                    continue; // Windows' own sounds
                }
                each(pid, &session, &slider);
            }
        }
    }
}
/// Windows' slider for a program the streamer doesn't want to hear: 90 dB down. At nothing, or muted, viewers would lose it too.
pub const SILENT_FOR_YOU: f32 = 0.000_03;

/// "Your headphones" as Windows' slider has it, and back: the same curve as every other volume here.
pub fn to_slider(ears01: f32) -> f32 {
    (ears01 * ears01).clamp(SILENT_FOR_YOU, 1.0)
}
pub fn from_slider(slider: f32) -> f32 {
    if slider <= SILENT_FOR_YOU * 1.5 {
        0.0
    } else {
        slider.min(1.0).sqrt()
    }
}
/// Moves the sliders of these programs' sessions at once, on every output, and takes a mute off.
pub fn move_sliders(slider_of: impl Fn(u32) -> Option<f32>) {
    each_session(|pid, _, volume| {
        if let Some(to) = slider_of(pid) {
            unsafe {
                let _ = volume.SetMasterVolume(to, std::ptr::null());
                let _ = volume.SetMute(false, std::ptr::null());
            }
        }
    });
}

/// What a program's slider in Windows takes away, given back: turned down for yourself isn't turned down for viewers.
/// Windows hands the sound over after that slider. Measured: at a ten-thousandth, turned up again here,
/// everything that isn't the sound itself is 145 dB under it.
pub fn give_back(all: &[Program], sessions: &[Session], root: u32) -> f32 {
    let most = sessions
        .iter()
        .filter(|s| over(all, s.pid).contains(&root))
        .map(|s| s.lately)
        .reduce(f32::max);
    match most {
        Some(v) if v >= SILENT_FOR_YOU * 0.5 => 1.0 / v.min(1.0),
        _ => 1.0,
    }
}

fn path_of(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let (mut text, mut n) = ([0u16; 1024], 1024u32);
        let read = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(text.as_mut_ptr()),
            &mut n,
        );
        let _ = CloseHandle(process);
        read.ok()?;
        Some(String::from_utf16_lossy(&text[..n as usize]))
    }
}
/// What the program calls itself: "Discord", "Google Chrome".
fn description(path: &str) -> Option<String> {
    unsafe {
        let path = HSTRING::from(path);
        let size = GetFileVersionInfoSizeW(&path, None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(&path, None, size, data.as_mut_ptr().cast()).ok()?;
        let (mut at, mut n) = (std::ptr::null_mut(), 0u32);
        let mut language = String::from("040904b0");
        if VerQueryValueW(
            data.as_ptr().cast(),
            w!("\\VarFileInfo\\Translation"),
            &mut at,
            &mut n,
        )
        .as_bool()
            && n >= 4
        {
            let pair = std::slice::from_raw_parts(at.cast::<u16>(), 2);
            language = format!("{:04x}{:04x}", pair[0], pair[1]);
        }
        let ask = HSTRING::from(format!("\\StringFileInfo\\{language}\\FileDescription"));
        if !VerQueryValueW(data.as_ptr().cast(), PCWSTR(ask.as_ptr()), &mut at, &mut n).as_bool()
            || n == 0
        {
            return None;
        }
        let text =
            String::from_utf16_lossy(std::slice::from_raw_parts(at.cast::<u16>(), n as usize));
        Some(text.trim_end_matches('\0').trim().to_owned()).filter(|t| !t.is_empty())
    }
}
fn windows_by_program() -> HashMap<u32, String> {
    unsafe extern "system" fn each(window: HWND, found: LPARAM) -> BOOL {
        unsafe {
            let found = &mut *(found.0 as *mut HashMap<u32, String>);
            let mut text = [0u16; 200];
            let n = GetWindowTextW(window, &mut text);
            if n > 0 && IsWindowVisible(window).as_bool() {
                let mut pid = 0;
                GetWindowThreadProcessId(window, Some(&mut pid));
                found
                    .entry(pid)
                    .or_insert_with(|| String::from_utf16_lossy(&text[..n as usize]));
            }
        }
        true.into()
    }
    let mut found = HashMap::new();
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut found as isize)) };
    found
}
/// These run other people's programs, so their own name says nothing: the window's title does ("Minecraft 1.21.1").
const RUNNERS: [&str; 5] = [
    "javaw.exe",
    "java.exe",
    "python.exe",
    "pythonw.exe",
    "love.exe",
];
/// What can be chosen: programs with a window or making sound. Never Windows itself.
pub fn apps(never: &[String]) -> Vec<App> {
    const SYSTEM: [&str; 8] = [
        "explorer.exe",
        "applicationframehost.exe",
        "textinputhost.exe",
        "svchost.exe",
        "systemsettings.exe",
        "shellexperiencehost.exe",
        "searchhost.exe",
        "audiodg.exe",
    ];
    let (all, windows) = (programs(), windows_by_program());
    let playing: HashSet<u32> = sessions()
        .iter()
        .filter(|s| s.playing)
        .map(|s| s.pid)
        .collect();
    let heard: HashSet<u32> = sessions().iter().map(|s| s.pid).collect();
    let mut found: Vec<App> = Vec::new();
    // A store app's program with no window belongs to the one that has: offered by itself nobody would know what it is.
    let part_of = |p: &Program| -> Option<&str> {
        let package = p
            .package
            .as_ref()
            .filter(|_| !windows.contains_key(&p.pid))?;
        all.iter()
            .find(|q| {
                q.exe != p.exe
                    && q.package.as_ref() == Some(package)
                    && windows.contains_key(&q.pid)
            })
            .map(|q| q.exe.as_str())
    };
    for p in &all {
        let title = windows.get(&p.pid);
        if part_of(p).is_some() {
            continue;
        }
        if (title.is_none() && !heard.contains(&p.pid))
            || SYSTEM.contains(&p.exe.as_str())
            || never.contains(&p.exe)
            || p.exe.len() > 120
        {
            continue;
        }
        let now = playing.contains(&p.pid)
            || all
                .iter()
                .any(|q| playing.contains(&q.pid) && part_of(q) == Some(p.exe.as_str()));
        if let Some(there) = found.iter_mut().find(|a| a.exe == p.exe) {
            there.playing |= now;
            continue;
        }
        let own = path_of(p.pid).and_then(|path| description(&path));
        let named = if RUNNERS.contains(&p.exe.as_str()) {
            title.cloned().or(own)
        } else {
            own.or_else(|| title.cloned())
        };
        let name: String = named
            .unwrap_or_else(|| p.exe.trim_end_matches(".exe").to_owned())
            .chars()
            .take(110)
            .collect();
        found.push(App {
            exe: p.exe.clone(),
            name,
            playing: now,
        });
    }
    found.sort_by(|a, b| {
        b.playing
            .cmp(&a.playing)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    found.truncate(200);
    found
}
pub fn inputs() -> Vec<Device> {
    list(eCapture)
}
pub fn outputs() -> Vec<Device> {
    list(eRender)
}
fn list(flow: EDataFlow) -> Vec<Device> {
    let Ok(all) =
        devices().and_then(|d| unsafe { d.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) })
    else {
        return Vec::new();
    };
    (0..unsafe { all.GetCount() }.unwrap_or(0))
        .filter_map(|i| unsafe { all.Item(i) }.ok())
        .map(|d| Device {
            id: id_of(&d),
            name: name_of(&d).chars().take(100).collect(),
        })
        .filter(|d| !d.id.is_empty() && d.id.len() <= 300)
        .take(100)
        .collect()
}

// ---------------------------------------------------------------- hearing one

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Activated(mpsc::Sender<()>);
impl IActivateAudioInterfaceCompletionHandler_Impl for Activated_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }
}
fn program_client(pid: u32) -> Result<IAudioClient> {
    let mut wanted = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: pid,
                ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
            },
        },
    };
    // Never dropped: the blob is `wanted`, not memory for PropVariantClear to free.
    let params = ManuallyDrop::new(PROPVARIANT {
        Anonymous: PROPVARIANT_0 {
            Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                vt: VT_BLOB,
                wReserved1: 0,
                wReserved2: 0,
                wReserved3: 0,
                Anonymous: PROPVARIANT_0_0_0 {
                    blob: BLOB {
                        cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                        pBlobData: (&raw mut wanted).cast(),
                    },
                },
            }),
        },
    });
    let (tell, told) = mpsc::channel();
    let handler: IActivateAudioInterfaceCompletionHandler = Activated(tell).into();
    unsafe {
        let asked = ActivateAudioInterfaceAsync(
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            &IAudioClient::IID,
            Some(&raw const *params),
            &handler,
        )?;
        // It reads `wanted` until it is done, so there is no giving up on it.
        let _ = told.recv();
        let (mut result, mut client) = (windows::core::HRESULT(0), None::<IUnknown>);
        asked.GetActivateResult(&mut result, &mut client)?;
        result.ok()?;
        client.ok_or_else(windows::core::Error::empty)?.cast()
    }
}
/// By its id, else by its name (Windows gives some a new id in another socket), else none. Null: the default one.
fn input_client(wanted: Option<&Device>) -> Option<(String, IAudioClient)> {
    device_client(eCapture, wanted)
}
fn device_client(flow: EDataFlow, wanted: Option<&Device>) -> Option<(String, IAudioClient)> {
    let all = devices().ok()?;
    let device = match wanted {
        None => unsafe { all.GetDefaultAudioEndpoint(flow, eConsole) }.ok()?,
        Some(wanted) => {
            let there = list(flow);
            let found = there.iter().find(|d| d.id == wanted.id).or_else(|| {
                there
                    .iter()
                    .find(|d| !d.name.is_empty() && d.name == wanted.name)
            })?;
            unsafe { all.GetDevice(&HSTRING::from(&found.id)) }.ok()?
        }
    };
    let client = unsafe { device.Activate::<IAudioClient>(CLSCTX_ALL, None) }.ok()?;
    Some((id_of(&device), client))
}

#[derive(Clone, PartialEq, Debug)]
pub enum From {
    Program(u32),
    Input(Option<Device>),
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Health {
    Starting,
    Ok,
    /// Not plugged in.
    Missing,
    Failed(i32),
}

/// One thing being heard, on a thread of its own, until it is dropped.
pub struct Capture {
    pub from: From,
    pub feed: Arc<Mutex<Feed>>,
    pub health: Arc<Mutex<Health>>,
    /// What Windows' own slider took away (f32 bits).
    pub back: Arc<AtomicU32>,
    stop: Arc<AtomicBool>,
}
impl Capture {
    pub fn start(from: From) -> Self {
        let capture = Self {
            feed: Arc::new(Mutex::new(Feed::new(20.0))),
            health: Arc::new(Mutex::new(Health::Starting)),
            back: Arc::new(AtomicU32::new(1f32.to_bits())),
            stop: Arc::new(AtomicBool::new(false)),
            from: from.clone(),
        };
        let (feed, health, stop) = (
            capture.feed.clone(),
            capture.health.clone(),
            capture.stop.clone(),
        );
        std::thread::spawn(move || {
            init();
            hurry();
            while !stop.load(Ordering::Relaxed) {
                let end = hear(&from, &feed, &health, &stop);
                if let Err(health_now) = end {
                    *health.lock().unwrap() = health_now;
                }
                // Unplugged, or the default changed: look again, soon but not all the time.
                for _ in 0..10 {
                    if !stop.load(Ordering::Relaxed) {
                        std::thread::sleep(Duration::from_millis(100));
                    }
                }
            }
        });
        capture
    }
}
impl Drop for Capture {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// Until it is told to stop, the device goes, or another becomes the default.
fn hear(
    from: &From,
    feed: &Mutex<Feed>,
    health: &Mutex<Health>,
    stop: &AtomicBool,
) -> std::result::Result<(), Health> {
    let failed = |e: windows::core::Error| Health::Failed(e.code().0);
    let (used, client, loopback) = match from {
        From::Program(pid) => (
            None,
            program_client(*pid).map_err(failed)?,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
        ),
        From::Input(device) => {
            let (id, client) = input_client(device.as_ref()).ok_or(Health::Missing)?;
            (device.is_none().then_some(id), client, 0)
        }
    };
    let ready = Event::new().map_err(failed)?;
    let packets: IAudioCaptureClient = unsafe {
        let flags = loopback
            | AUDCLNT_STREAMFLAGS_EVENTCALLBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
            | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
        client
            .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 200_000, 0, &format(), None)
            .map_err(failed)?;
        client.SetEventHandle(ready.0).map_err(failed)?;
        let packets = client.GetService().map_err(failed)?;
        client.Start().map_err(failed)?;
        packets
    };
    *health.lock().unwrap() = Health::Ok;
    let mut silence = Vec::new();
    let mut looked = Instant::now();
    let end = loop {
        if stop.load(Ordering::Relaxed) {
            break Ok(());
        }
        if unsafe { WaitForSingleObject(ready.0, 200) } == WAIT_OBJECT_0 {
            if let Err(e) = take(&packets, feed, &mut silence) {
                break Err(
                    if e.code() == AUDCLNT_E_DEVICE_INVALIDATED && matches!(from, From::Input(_)) {
                        Health::Missing
                    } else {
                        failed(e)
                    },
                );
            }
        }
        if used.is_some() && looked.elapsed() > Duration::from_secs(1) {
            looked = Instant::now();
            let now = devices()
                .and_then(|d| unsafe { d.GetDefaultAudioEndpoint(eCapture, eConsole) })
                .map(|d| id_of(&d))
                .ok();
            if now != used {
                break Ok(());
            }
        }
    };
    let _ = unsafe { client.Stop() };
    end
}
fn take(packets: &IAudioCaptureClient, feed: &Mutex<Feed>, silence: &mut Vec<f32>) -> Result<()> {
    unsafe {
        while packets.GetNextPacketSize()? > 0 {
            let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0u32, 0u32);
            packets.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            let n = frames as usize * 2;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
                silence.resize(n, 0.0);
                feed.lock().unwrap().push(&silence[..n]);
            } else {
                feed.lock()
                    .unwrap()
                    .push(std::slice::from_raw_parts(data.cast::<f32>(), n));
            }
            packets.ReleaseBuffer(frames)?;
        }
    }
    Ok(())
}
struct Event(HANDLE);
impl Event {
    fn new() -> Result<Self> {
        unsafe { CreateEventW(None, false, false, None).map(Self) }
    }
}
impl Drop for Event {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

/// What the engine plays to the streamer: the alerts, a capture card, their own microphone. The output is open only while something
/// is wanted there, so nothing keeps a pair of wireless headphones awake.
pub struct Headphones {
    pub feed: Mutex<Feed>,
    pub wanted: Mutex<Option<Device>>,
    pub on: AtomicBool,
    /// The one chosen isn't plugged in: it plays on the default one.
    pub missing: AtomicBool,
}
impl Headphones {
    pub fn new() -> Self {
        Self {
            feed: Mutex::new(Feed::new(16.0)),
            wanted: Mutex::new(None),
            on: AtomicBool::new(false),
            missing: AtomicBool::new(false),
        }
    }
    /// Runs for good, on a thread of its own.
    pub fn play(&self) {
        init();
        hurry();
        loop {
            if self.on.load(Ordering::Relaxed) {
                let _ = self.play_on_one();
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    /// Until nothing is wanted, another output is chosen, or this one goes.
    fn play_on_one(&self) -> Option<()> {
        let wanted = self.wanted.lock().unwrap().clone();
        let chosen = wanted
            .as_ref()
            .and_then(|w| device_client(eRender, Some(w)));
        self.missing
            .store(wanted.is_some() && chosen.is_none(), Ordering::Relaxed);
        let (used, client) = chosen.or_else(|| device_client(eRender, None))?;
        let ready = Event::new().ok()?;
        let (size, out): (u32, IAudioRenderClient) = unsafe {
            let flags = AUDCLNT_STREAMFLAGS_EVENTCALLBACK
                | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
            client
                .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, &format(), None)
                .ok()?;
            client.SetEventHandle(ready.0).ok()?;
            let both = (client.GetBufferSize().ok()?, client.GetService().ok()?);
            client.Start().ok()?;
            both
        };
        let mut looked = Instant::now();
        let mut samples = Vec::new();
        while self.on.load(Ordering::Relaxed) && *self.wanted.lock().unwrap() == wanted {
            unsafe { WaitForSingleObject(ready.0, 200) };
            let free = size - unsafe { client.GetCurrentPadding() }.ok()?;
            if free > 0 {
                samples.clear();
                samples.resize(free as usize * 2, 0.0);
                self.feed.lock().unwrap().add(&mut samples, 1.0);
                unsafe {
                    std::slice::from_raw_parts_mut(
                        out.GetBuffer(free).ok()?.cast::<f32>(),
                        samples.len(),
                    )
                    .copy_from_slice(&samples);
                    out.ReleaseBuffer(free, 0).ok()?;
                }
            }
            // Plugged in again, or another default: start again on that one.
            if looked.elapsed() > Duration::from_secs(1) {
                looked = Instant::now();
                let now = wanted
                    .as_ref()
                    .and_then(|w| {
                        list(eRender)
                            .into_iter()
                            .find(|d| d.id == w.id || (!d.name.is_empty() && d.name == w.name))
                    })
                    .map(|d| d.id);
                let now = now.or_else(|| {
                    devices()
                        .and_then(|d| unsafe { d.GetDefaultAudioEndpoint(eRender, eConsole) })
                        .map(|d| id_of(&d))
                        .ok()
                });
                if now.is_some_and(|id| id != used) {
                    break;
                }
            }
        }
        unsafe { client.Stop() }.ok()
    }
}

/// Wakes every 10 ms, by Windows' finest timer. It never drifts: each time is worked out from the first.
pub struct Beat {
    timer: HANDLE,
    from: Instant,
    n: u64,
}
impl Beat {
    pub fn new() -> Self {
        let timer = unsafe {
            CreateWaitableTimerExW(
                None,
                PCWSTR::null(),
                CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                TIMER_ALL_ACCESS.0,
            )
        }
        .unwrap_or_default();
        Self {
            timer,
            from: Instant::now(),
            n: 0,
        }
    }
    pub fn wait(&mut self) {
        self.n += 1;
        let next = self.from + Duration::from_millis(self.n * 10);
        let now = Instant::now();
        if next > now {
            let due = -(((next - now).as_nanos() / 100) as i64);
            unsafe {
                if self.timer.is_invalid()
                    || SetWaitableTimer(self.timer, &due, 0, None, None, false).is_err()
                {
                    std::thread::sleep(next - now);
                } else {
                    WaitForSingleObject(self.timer, 100);
                }
            }
        } else if now - next > Duration::from_millis(500) {
            // The PC slept.
            self.from = now;
            self.n = 0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, parent: u32, exe: &str) -> Program {
        Program {
            pid,
            parent,
            exe: exe.into(),
            package: None,
        }
    }

    #[test]
    fn a_program_is_captured_once_from_its_first_process() {
        let all = [
            p(1, 0, "explorer.exe"),
            p(10, 1, "chrome.exe"),
            p(11, 10, "chrome.exe"),
            p(12, 10, "chrome.exe"),
            p(20, 1, "chrome.exe"),
            p(30, 99, "steam.exe"),
            p(31, 30, "game.exe"),
        ];
        assert_eq!(roots(&all, "chrome.exe"), [10, 20]);
        assert!(roots(&all, "nothing.exe").is_empty());
        assert_eq!(over(&all, 31), [31, 30, 99]);
        assert_eq!(over(&[p(5, 6, "a"), p(6, 5, "b")], 5), [5, 6]);
    }

    #[test]
    fn your_headphones_and_windows_slider_say_the_same_both_ways() {
        for percent in [1, 5, 30, 85, 100] {
            let ears = percent as f32 / 100.0;
            assert!(
                (from_slider(to_slider(ears)) - ears).abs() < 0.001,
                "{percent}"
            );
        }
        assert_eq!(
            (
                to_slider(0.0),
                from_slider(SILENT_FOR_YOU),
                from_slider(0.0)
            ),
            (SILENT_FOR_YOU, 0.0, 0.0)
        );
    }

    #[test]
    fn the_slider_in_windows_is_given_back_but_never_a_mute() {
        let all = [p(10, 1, "game.exe"), p(11, 10, "sound.exe")];
        let s = |volume, muted| {
            [Session {
                pid: 11,
                volume,
                muted,
                playing: true,
                lately: if muted { 0.0 } else { volume },
            }]
        };
        assert_eq!(give_back(&all, &s(0.5, false), 10), 2.0);
        assert!(
            (give_back(&all, &s(SILENT_FOR_YOU, false), 10) * SILENT_FOR_YOU - 1.0).abs() < 0.001
        );
        assert_eq!(give_back(&all, &s(0.0, false), 10), 1.0);
        assert_eq!(give_back(&all, &s(0.5, true), 10), 1.0);
        assert_eq!(give_back(&all, &[], 10), 1.0);
    }
}
