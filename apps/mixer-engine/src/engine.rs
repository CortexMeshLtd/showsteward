//! Every 10 ms: each sound is taken, worked on, turned to its volume and added up, and the mix is sent to OBS.
use crate::dsp::{BLOCK, Glide, Level, Limiter, Mic, peak, to_db};
use crate::server::{Joined, Page};
use crate::windows_sound::{self as sound, Beat, Capture, From, Headphones, Health};
use crate::wire::{Channel, Command, Kind, Message, Settings, Status, What};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

const MIC_BLOCKS: usize = 500;
const MIX_BLOCKS: usize = 1_000;
const KEPT_FOR: Duration = Duration::from_secs(600);

/// "Record 5 seconds and listen" and "Preview mix". In memory only, and never on stream.
#[derive(Default)]
pub struct Sample {
    now: Doing,
    /// The microphone before anything is done to it, so the same words can be heard with another voice.
    mic: Vec<f32>,
    mix: Vec<f32>,
    at: Option<Instant>,
    /// To tell the Core.
    said: bool,
    failed: bool,
}
#[derive(Clone, Copy, PartialEq, Default, Debug)]
enum Doing {
    #[default]
    Nothing,
    Record(bool),
    /// From this block on.
    Play(bool, usize),
}
impl Sample {
    fn ask(&mut self, what: What) {
        self.failed = false;
        match what {
            What::Mic => {
                self.mic.clear();
                self.now = Doing::Record(true);
            }
            What::Mix => {
                self.mix.clear();
                self.now = Doing::Record(false);
            }
            What::Again if self.mic.is_empty() => self.failed = true,
            What::Again => self.now = Doing::Play(true, 0),
            What::Stop => {
                if self.now == Doing::Record(true) {
                    self.mic.clear();
                }
                self.now = Doing::Nothing;
            }
        }
        self.said = false;
    }
    /// The next block of what is being recorded.
    fn hear(&mut self, mic: bool, block: &[f32], now: Instant) {
        if self.now != Doing::Record(mic) {
            return;
        }
        let (held, blocks) = if mic {
            (&mut self.mic, MIC_BLOCKS)
        } else {
            (&mut self.mix, MIX_BLOCKS)
        };
        held.extend_from_slice(block);
        if held.len() >= blocks * BLOCK * 2 {
            (self.now, self.at, self.said) = (Doing::Play(mic, 0), Some(now), false);
        }
    }
    /// The next block to play, and whether it is the microphone's, which still needs its voice.
    fn next(&mut self, now: Instant) -> Option<(bool, [f32; BLOCK * 2])> {
        if self
            .at
            .is_some_and(|t| now.saturating_duration_since(t) > KEPT_FOR)
            && self.now == Doing::Nothing
        {
            *self = Self::default();
        }
        let Doing::Play(mic, n) = self.now else {
            return None;
        };
        let held = if mic { &self.mic } else { &self.mix };
        let Some(block) = held.get(n * BLOCK * 2..(n + 1) * BLOCK * 2) else {
            if !mic {
                self.mix = Vec::new();
            }
            (self.now, self.said) = (Doing::Nothing, false);
            return None;
        };
        let block = block.try_into().ok()?;
        self.now = Doing::Play(mic, n + 1);
        Some((mic, block))
    }
    fn message(&mut self, last: &mut bool) -> Option<Message> {
        if std::mem::replace(&mut self.said, true) {
            return None;
        }
        let (mic, state) = match self.now {
            Doing::Record(mic) => (mic, "recording"),
            Doing::Play(mic, _) => (mic, "playing"),
            Doing::Nothing => (*last, if self.failed { "failed" } else { "done" }),
        };
        *last = mic;
        Some(Message::Sample {
            what: if mic { "mic" } else { "mix" },
            state,
            kept: !self.mic.is_empty() && self.now != Doing::Record(true),
        })
    }
}

pub struct Shared {
    settings: Mutex<Option<Settings>>,
    /// What is heard for each channel, by its id.
    captures: Mutex<HashMap<String, Vec<Capture>>>,
    sample: Mutex<Sample>,
    pub headphones: Headphones,
    previewing: AtomicBool,
    programs: Mutex<Arc<Vec<sound::Program>>>,
    sessions: Mutex<Arc<Vec<sound::Session>>>,
    /// Where Windows' sliders are on their way to, by program.
    aims: Mutex<HashMap<u32, f32>>,
    /// Windows' slider for each program moved here, as it was.
    before: Mutex<BTreeMap<String, f32>>,
}
impl Shared {
    pub fn new() -> Self {
        Self {
            settings: Mutex::default(),
            captures: Mutex::default(),
            sample: Mutex::default(),
            headphones: Headphones::new(),
            previewing: AtomicBool::new(false),
            programs: Mutex::default(),
            sessions: Mutex::default(),
            aims: Mutex::default(),
            before: Mutex::default(),
        }
    }
}

/// One channel's sound on its way through.
struct Strip {
    mic: Option<Mic>,
    level: Level,
    back: HashMap<usize, f32>,
    volume: Glide,
    heard: Glide,
    duck: Glide,
    ears: Glide,
    /// The music's programs, under an alert.
    dip: Glide,
    peak: f32,
    /// The loudest there was of it before its volume, mute, scene and ducking.
    input: f32,
}
impl Strip {
    fn new(channel: &Channel) -> Self {
        Self {
            mic: channel.voice.map(Mic::new),
            level: Level::new(),
            back: HashMap::new(),
            volume: Glide {
                now: gain(channel.volume01),
            },
            heard: Glide { now: 0.0 },
            duck: Glide { now: 1.0 },
            ears: Glide { now: 0.0 },
            dip: Glide { now: 1.0 },
            peak: 0.0,
            input: 0.0,
        }
    }
}
/// A slider's place as a gain: the square is close to how loud it seems.
fn gain(volume01: f32) -> f32 {
    volume01 * volume01
}
/// Gives back what Windows' slider took: less at once, more by at most 1 dB a millisecond. In steps of so many times, not so much:
/// it goes from 1 to 33,000.
fn give(block: &mut [f32], now: &mut f32, target: f32) {
    const UP: f32 = 1.002_402; // 1 dB in 48 frames
    const DOWN: f32 = 0.95; // 21 dB in a millisecond
    for frame in block.chunks_exact_mut(2) {
        *now = if target > *now {
            (*now * UP).min(target)
        } else {
            (*now * DOWN).max(target)
        };
        frame[0] = (frame[0] * *now).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * *now).clamp(-1.0, 1.0);
    }
}

/// A meter's length: -60 dB is empty, 0 dB is full.
fn meter(peak: f32) -> f32 {
    ((to_db(peak) + 60.0) / 60.0).clamp(0.0, 1.0)
}

/// Whether the streamer is talking: sure of it at once, and not over until 600 ms after the last word.
struct Talking {
    left: u32,
}
impl Talking {
    fn hear(&mut self, speech: f32, loud: f32) -> bool {
        if speech > 0.7 && loud > 0.004 {
            self.left = 60;
        } else {
            self.left = self.left.saturating_sub(1);
        }
        self.left > 0
    }
}

pub fn mix(shared: &Shared, joined: &Joined) {
    sound::hurry();
    let mut beat = Beat::new();
    let mut strips: HashMap<String, Strip> = HashMap::new();
    let (mut main, mut music, mut yours) = (Limiter::new(), Limiter::new(), Limiter::new());
    let mut talking = Talking { left: 0 };
    // How long ago an alert last sounded, in blocks.
    let mut quiet = u32::MAX;
    let mut said = Instant::now();
    // The recording is played through a voice and levelling of its own, so what is on stream isn't touched.
    let mut again: Option<(Mic, Level)> = None;
    let mut last = true;
    loop {
        beat.wait();
        let Some(settings) = shared.settings.lock().unwrap().clone() else {
            continue;
        };
        strips.retain(|id, _| settings.channels.iter().any(|c| c.id == *id));
        let mut out = [0f32; BLOCK * 2];
        let mut split = [0f32; BLOCK * 2];
        let mut ears = [0f32; BLOCK * 2];
        let (mut talks, mut tried) = (false, false);
        // The microphone and the alerts first: the others need to know whether they sound.
        let mut order: Vec<&Channel> = settings.channels.iter().collect();
        order.sort_by_key(|c| !matches!(c.kind, Kind::Mic | Kind::Alerts));
        for channel in order {
            let strip = strips
                .entry(channel.id.clone())
                .or_insert_with(|| Strip::new(channel));
            let mut block = [0f32; BLOCK * 2];
            {
                let captures = shared.captures.lock().unwrap();
                let there = captures.get(&channel.id).map_or(&[][..], Vec::as_slice);
                strip
                    .back
                    .retain(|at, _| there.iter().any(|c| Arc::as_ptr(&c.feed) as usize == *at));
                for capture in there {
                    let mut one = [0f32; BLOCK * 2];
                    capture.feed.lock().unwrap().add(&mut one, 1.0);
                    let back = f32::from_bits(capture.back.load(Ordering::Relaxed));
                    give(
                        &mut one,
                        strip
                            .back
                            .entry(Arc::as_ptr(&capture.feed) as usize)
                            .or_insert(back),
                        back,
                    );
                    block.iter_mut().zip(one).for_each(|(b, x)| *b += x);
                }
            }
            if channel.kind == Kind::Music {
                let under = quiet < 30;
                strip.dip.run(
                    &mut block,
                    if under {
                        1.0 - settings.dip_music01
                    } else {
                        1.0
                    },
                    if under { 150.0 } else { 600.0 },
                );
            }
            if let Some(page) = Page::of(channel.kind) {
                for (_, feed) in joined
                    .sending
                    .lock()
                    .unwrap()
                    .iter()
                    .filter(|(p, _)| *p == page)
                {
                    feed.lock().unwrap().add(&mut block, 1.0);
                }
            }
            if channel.kind == Kind::Alerts {
                quiet = if channel.heard && peak(&block) > 0.003 {
                    0
                } else {
                    quiet.saturating_add(1)
                };
            }
            if let (Some(mic), Some(voice)) = (strip.mic.as_mut(), channel.voice) {
                if mic.voice() != voice {
                    mic.set(voice);
                }
                shared
                    .sample
                    .lock()
                    .unwrap()
                    .hear(true, &block, Instant::now());
                mic.run(&mut block);
                let speaks = talking.hear(mic.speech, crate::dsp::rms(&block));
                talks = speaks && channel.heard;
                // With the mixer off nobody hears it, and the meter is there to try it with.
                tried = speaks && !settings.mixing;
            }
            if channel.even01 > 0.0 {
                strip.level.run(&mut block, channel.even01);
            }
            strip.input = strip.input.max(peak(&block));
            // Before the stream's volume, mute, scenes and ducking: none of them changes what the streamer hears.
            if played_here(channel.kind) {
                let mut one = block;
                strip.ears.run(&mut one, gain(channel.ears01), 60.0);
                ears.iter_mut().zip(one).for_each(|(e, x)| *e += x);
            }
            strip.volume.run(&mut block, gain(channel.volume01), 30.0);
            if !settings.mixing {
                strip.peak = strip.peak.max(peak(&block));
            }
            strip.heard.run(
                &mut block,
                if channel.heard { 1.0 } else { 0.0 },
                settings.fade_ms,
            );
            let ducked = talks && channel.kind != Kind::Mic && channel.duck01 > 0.0;
            strip.duck.run(
                &mut block,
                if ducked { 1.0 - channel.duck01 } else { 1.0 },
                if ducked { 120.0 } else { 700.0 },
            );
            strip.peak = strip.peak.max(peak(&block));
            let to = if channel.kind == Kind::Music && settings.split_music {
                &mut split
            } else {
                &mut out
            };
            to.iter_mut().zip(block).for_each(|(o, x)| *o += x);
        }
        main.run(&mut out);
        Joined::send(&joined.mix, &out);
        music.run(&mut split);
        {
            let mut sample = shared.sample.lock().unwrap();
            let mut whole = out;
            whole.iter_mut().zip(split).for_each(|(w, x)| *w += x);
            sample.hear(false, &whole, Instant::now());
            match sample.next(Instant::now()) {
                Some((mic, mut block)) => {
                    if let Some((voice, channel)) = settings
                        .channels
                        .iter()
                        .find_map(|c| c.voice.filter(|_| mic).map(|v| (v, c)))
                    {
                        let (one, level) =
                            again.get_or_insert_with(|| (Mic::new(voice), Level::new()));
                        if one.voice() != voice {
                            one.set(voice);
                        }
                        one.run(&mut block);
                        if channel.even01 > 0.0 {
                            level.run(&mut block, channel.even01);
                        }
                    }
                    // By itself: what is going on now would only be in the way.
                    ears = block;
                }
                None => again = None,
            }
            if let Some(message) = sample.message(&mut last) {
                joined.tell(&message);
            }
            shared
                .previewing
                .store(matches!(sample.now, Doing::Play(..)), Ordering::Relaxed);
        }
        if shared.headphones.on.load(Ordering::Relaxed) {
            yours.run(&mut ears);
            shared.headphones.feed.lock().unwrap().push(&ears);
        }
        // While it isn't split off its page hears silence, so it knows it is still joined.
        Joined::send(&joined.music_back, &split);
        if settings.levels && said.elapsed() >= Duration::from_millis(80) {
            said = Instant::now();
            let levels = strips
                .iter_mut()
                .map(|(id, s)| {
                    (
                        id.clone(),
                        (meter(std::mem::take(&mut s.peak)) * 1000.0).round() / 1000.0,
                    )
                })
                .collect();
            let inputs = strips
                .iter_mut()
                .map(|(id, s)| {
                    (
                        id.clone(),
                        (std::mem::take(&mut s.input).min(1.0) * 10000.0).round() / 10000.0,
                    )
                })
                .collect();
            joined.tell(&Message::Levels {
                levels,
                inputs,
                talking: talks || tried,
            });
        }
    }
}

/// Sounds the streamer hears from the engine. The rest they hear already, from the program itself or ShowSteward's own player.
fn played_here(kind: Kind) -> bool {
    matches!(kind, Kind::Alerts | Kind::Mic | Kind::Device)
}

/// The program a session belongs to, among those a channel hears.
fn root_of(captures: &[Capture], all: &[sound::Program], pid: u32) -> Option<u32> {
    let line = sound::over(all, pid);
    captures.iter().find_map(|c| {
        if let From::Program(root) = c.from {
            line.contains(&root).then_some(root)
        } else {
            None
        }
    })
}
/// Moves Windows' sliders to what "Your headphones" says, and notes how they were. Only when that has changed: moved in Windows
/// afterwards, a slider stays where the streamer put it.
fn move_ears(
    shared: &Shared,
    channel: &Channel,
    captures: &[Capture],
    all: &[sound::Program],
    sessions: &[sound::Session],
) {
    let mut before = shared.before.lock().unwrap();
    for s in sessions {
        let Some(root) = root_of(captures, all, s.pid) else {
            continue;
        };
        let Some(exe) = all.iter().find(|p| p.pid == root).map(|p| p.exe.clone()) else {
            continue;
        };
        before
            .entry(exe)
            .or_insert(if s.muted { 0.0 } else { s.volume });
    }
    drop(before);
    let to = sound::to_slider(channel.ears01);
    shared.aims.lock().unwrap().extend(
        sessions
            .iter()
            .filter(|s| root_of(captures, all, s.pid).is_some())
            .map(|s| (s.pid, to)),
    );
}
/// Follows Windows' sliders and moves them, on a thread of its own, and says what each capture has to be given back.
pub fn slide(shared: &Shared) {
    sound::init();
    sound::hurry();
    let mut sliders = sound::Sliders::default();
    loop {
        std::thread::sleep(Duration::from_millis(5));
        if shared.settings.lock().unwrap().is_none() {
            continue;
        }
        let sessions = sliders.look(&mut shared.aims.lock().unwrap());
        let all = shared.programs.lock().unwrap().clone();
        for capture in shared.captures.lock().unwrap().values().flatten() {
            if let From::Program(root) = capture.from {
                capture.back.store(
                    sound::give_back(&all, &sessions, root).to_bits(),
                    Ordering::Relaxed,
                );
            }
        }
        *shared.sessions.lock().unwrap() = Arc::new(sessions);
    }
}
/// Every slider moved here goes back to how it was. Says which programs it found: Windows remembers the slider of one that is closed,
/// and it can only be put back once that is open and makes sound again.
pub fn put_back(before: &BTreeMap<String, f32>) -> Vec<String> {
    let mut found = Vec::new();
    if !before.is_empty() {
        let all = sound::programs();
        let of = |pid: u32| {
            sound::over(&all, pid)
                .iter()
                .find_map(|p| {
                    all.iter()
                        .find(|q| q.pid == *p)
                        .filter(|q| before.contains_key(&q.exe))
                })
                .map(|q| q.exe.clone())
        };
        found = sound::sessions().iter().filter_map(|s| of(s.pid)).collect();
        found.sort();
        found.dedup();
        sound::move_sliders(|pid| of(pid).and_then(|exe| before.get(&exe).copied()));
    }
    found
}
/// The engine started only for that: it puts back what is open, waits for the rest to be opened, and says each on a line. It ends when
/// all are done, or when the Core closes its input.
pub fn restore(mut before: BTreeMap<String, f32>) {
    sound::init();
    std::thread::spawn(|| {
        let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
        std::process::exit(0);
    });
    while !before.is_empty() {
        for exe in put_back(&before) {
            before.remove(&exe);
            println!("{exe}");
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

/// Which programs and inputs each channel should hear now.
fn wanted(
    settings: &Settings,
    all: &[sound::Program],
    sessions: &[sound::Session],
) -> BTreeMap<String, Vec<From>> {
    let me = std::process::id();
    let never = |exe: &str| settings.never.iter().any(|n| n == exe);
    let named = |exe: &str| {
        settings.channels.iter().any(|c| {
            matches!(c.kind, Kind::Game | Kind::App | Kind::Music)
                && c.apps.iter().any(|a| a == exe)
        })
    };
    let picked = |c: &Channel| -> Vec<u32> {
        // Two apps of one store package can share a program: once is enough.
        let mut once = HashSet::new();
        c.apps
            .iter()
            .filter(|exe| !never(exe))
            .flat_map(|exe| sound::heard_as(all, exe, |other| never(other) || named(other)))
            .filter(|pid| once.insert(*pid))
            .collect()
    };
    let claimed: HashSet<u32> = settings
        .channels
        .iter()
        .filter(|c| matches!(c.kind, Kind::Game | Kind::App | Kind::Music))
        .flat_map(picked)
        .collect();
    settings
        .channels
        .iter()
        .map(|c| {
            let from = match c.kind {
                Kind::Mic | Kind::Device => vec![From::Input(c.device.clone())],
                // A game's sound can come from a capture card as well.
                Kind::Game | Kind::App | Kind::Music => picked(c)
                    .into_iter()
                    .map(From::Program)
                    .chain(c.device.clone().map(|d| From::Input(Some(d))))
                    .collect(),
                Kind::Rest => {
                    let name = |pid: u32| all.iter().find(|p| p.pid == pid).map(|p| p.exe.as_str());
                    let mut tops: Vec<u32> = Vec::new();
                    for s in sessions {
                        let line = sound::over(all, s.pid);
                        let Some(exe) = name(s.pid) else { continue };
                        if s.pid == me
                            || never(exe)
                            || c.apps.iter().any(|a| a == exe)
                            || line
                                .iter()
                                .any(|p| claimed.contains(p) || name(*p).is_some_and(never))
                        {
                            continue;
                        }
                        let top = line
                            .iter()
                            .copied()
                            .filter(|p| name(*p) == Some(exe))
                            .last()
                            .unwrap_or(s.pid);
                        if !tops.contains(&top) {
                            tops.push(top);
                        }
                    }
                    // A launcher's sound brings that of everything it started: with a game under it, it would be heard twice.
                    let under: Vec<u32> = claimed
                        .iter()
                        .chain(&tops)
                        .flat_map(|p| sound::over(all, *p).into_iter().skip(1))
                        .collect();
                    tops.into_iter()
                        .filter(|p| !under.contains(p))
                        .map(From::Program)
                        .collect()
                }
                Kind::Alerts => Vec::new(),
            };
            (c.id.clone(), from)
        })
        .collect()
}

/// Starts and ends what is heard, follows Windows' sliders, and tells the Core how each is.
pub fn keep(shared: &Shared, joined: &Joined) {
    sound::init();
    let (mut all, mut looked, mut told) = (Arc::default(), None::<Instant>, None);
    let mut last: Option<Settings> = None;
    loop {
        std::thread::sleep(Duration::from_millis(40));
        if joined.alone_for() > Duration::from_secs(60) {
            put_back(&shared.before.lock().unwrap());
            crate::log("nobody has been here for a minute: stopping");
            std::process::exit(0);
        }
        let Some(settings) = shared.settings.lock().unwrap().clone() else {
            continue;
        };
        let changed = last.as_ref() != Some(&settings);
        let sessions = shared.sessions.lock().unwrap().clone();
        if changed || looked.is_none_or(|t| t.elapsed() > Duration::from_secs(1)) {
            (all, looked) = (Arc::new(sound::programs()), Some(Instant::now()));
            *shared.programs.lock().unwrap() = all.clone();
            let want = wanted(&settings, &all, &sessions);
            shared.before.lock().unwrap().extend(
                settings
                    .ears_before
                    .iter()
                    .filter(|_| last.is_none())
                    .map(|(exe, v)| (exe.clone(), *v)),
            );
            *shared.headphones.wanted.lock().unwrap() = settings.headphones.clone();
            let mut captures = shared.captures.lock().unwrap();
            captures.retain(|id, _| want.contains_key(id));
            for (id, from) in want {
                let there = captures.entry(id).or_default();
                there.retain(|c| from.contains(&c.from));
                for one in from {
                    if !there.iter().any(|c| c.from == one) {
                        there.push(Capture::start(one));
                    }
                }
            }
            for channel in &settings.channels {
                // The first one sent is what is saved, and Windows remembers its sliders by itself: nothing to move.
                let was = last
                    .as_ref()
                    .and_then(|s| s.channels.iter().find(|c| c.id == channel.id))
                    .map(|c| c.ears01);
                if was.is_some_and(|was| was != channel.ears01) && !played_here(channel.kind) {
                    move_ears(
                        shared,
                        channel,
                        captures.get(&channel.id).map_or(&[], Vec::as_slice),
                        &all,
                        &sessions,
                    );
                }
            }
            last = Some(settings.clone());
        }
        let captures = shared.captures.lock().unwrap();
        // Muted in Windows, a program is lost to viewers as well. It is made silent for the streamer only.
        for (id, there) in captures.iter() {
            if sessions
                .iter()
                .any(|s| s.muted && root_of(there, &all, s.pid).is_some())
            {
                if let Some(channel) = settings.channels.iter().find(|c| c.id == *id) {
                    move_ears(
                        shared,
                        &Channel {
                            ears01: 0.0,
                            ..channel.clone()
                        },
                        there,
                        &all,
                        &sessions,
                    );
                }
            }
        }
        let anything = settings
            .channels
            .iter()
            .any(|c| played_here(c.kind) && c.ears01 > 0.0)
            || shared.previewing.load(Ordering::Relaxed);
        shared.headphones.on.store(anything, Ordering::Relaxed);
        let pages = joined.pages();
        let channels = settings
            .channels
            .iter()
            .map(|c| {
                (
                    c.id.clone(),
                    how(
                        c,
                        captures.get(&c.id).map_or(&[], Vec::as_slice),
                        &all,
                        &sessions,
                        pages,
                    ),
                )
            })
            .collect();
        drop(captures);
        let headphones_missing = shared.headphones.on.load(Ordering::Relaxed)
            && shared.headphones.missing.load(Ordering::Relaxed);
        let now = Message::Status {
            channels,
            headphones_missing,
            ears_before: shared.before.lock().unwrap().clone(),
            pages,
        };
        // Said again to a Core that has just come.
        let to = joined.core.lock().unwrap().len();
        if told.as_ref() != Some(&(now.clone(), to)) {
            joined.tell(&now);
            told = Some((now, to));
        }
    }
}

fn how(
    channel: &Channel,
    captures: &[Capture],
    all: &[sound::Program],
    sessions: &[sound::Session],
    pages: crate::wire::Pages,
) -> Status {
    let page = match channel.kind {
        Kind::Alerts => pages.alerts > 0,
        Kind::Music => pages.music > 0,
        _ => false,
    };
    let open: Vec<String> = channel
        .apps
        .iter()
        .filter(|exe| channel.kind != Kind::Rest && all.iter().any(|p| p.exe == **exe))
        .cloned()
        .collect();
    let health: Vec<Health> = captures.iter().map(|c| *c.health.lock().unwrap()).collect();
    let (state, why) = if page || health.contains(&Health::Ok) {
        ("ok", None)
    } else if health.contains(&Health::Missing) {
        ("missing", None)
    } else if let Some(code) = health.iter().find_map(|h| {
        if let Health::Failed(code) = h {
            Some(*code)
        } else {
            None
        }
    }) {
        // 0x80070005: Windows' own privacy setting.
        (
            "failed",
            Some(if code == 0x8007_0005_u32 as i32 {
                "Windows doesn't let desktop apps use the microphone. Allow it in Windows Settings, Privacy and security, Microphone.".into()
            } else {
                format!("Windows refused it (error {code:#010x}).")
            }),
        )
    } else {
        ("waiting", None)
    };
    let sliders: Vec<f32> = sessions
        .iter()
        .filter(|s| root_of(captures, all, s.pid).is_some())
        .map(|s| if s.muted { 0.0 } else { s.volume })
        .collect();
    let same = sliders.windows(2).all(|w| (w[0] - w[1]).abs() < 0.005);
    let ears01 = sliders
        .first()
        .filter(|_| same)
        .map(|v| (sound::from_slider(*v) * 1000.0).round() / 1000.0);
    Status {
        state,
        why,
        open,
        ears01,
    }
}

pub fn follow(shared: &Arc<Shared>, joined: &Arc<Joined>, commands: mpsc::Receiver<Command>) {
    for command in commands {
        match command {
            Command::Set(settings) => {
                joined
                    .overlay_port
                    .store(settings.overlay_port, Ordering::Relaxed);
                let mixing = settings.mixing;
                // Shut before settings that aren't for viewers are in use, and open only after those that are.
                if !mixing {
                    joined.set_mixing(false);
                }
                *shared.settings.lock().unwrap() = Some(settings);
                if mixing {
                    joined.set_mixing(true);
                }
            }
            Command::Choices => {
                let (joined, shared) = (joined.clone(), shared.clone());
                std::thread::spawn(move || {
                    sound::init();
                    let never = shared
                        .settings
                        .lock()
                        .unwrap()
                        .as_ref()
                        .map(|s| s.never.clone())
                        .unwrap_or_default();
                    joined.tell(&Message::Choices {
                        devices: sound::inputs(),
                        outputs: sound::outputs(),
                        apps: sound::apps(&never),
                    });
                });
            }
            Command::Sample { what } => shared.sample.lock().unwrap().ask(what),
            Command::Stop => {
                sound::init();
                put_back(&shared.before.lock().unwrap());
                crate::log("told to stop");
                std::process::exit(0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::windows_sound::{Program, Session};

    fn channel(id: &str, kind: Kind, apps: &[&str]) -> Channel {
        Channel {
            id: id.into(),
            kind,
            volume01: 1.0,
            heard: true,
            duck01: 0.0,
            even01: 0.0,
            ears01: 1.0,
            apps: apps.iter().map(ToString::to_string).collect(),
            device: None,
            voice: None,
        }
    }

    #[test]
    fn only_the_games_picked_are_heard_and_the_rest_leaves_out_what_others_have() {
        let p = |pid, parent, exe: &str| Program {
            pid,
            parent,
            exe: exe.into(),
            package: None,
        };
        let all = [
            p(1, 0, "explorer.exe"),
            p(5, 1, "steam.exe"),
            p(6, 5, "game.exe"),
            p(7, 1, "other-game.exe"),
            p(8, 1, "discord.exe"),
            p(9, 8, "discord.exe"),
            p(10, 1, "obs64.exe"),
            p(11, 1, "chrome.exe"),
            p(12, 11, "chrome.exe"),
            p(13, 1, "spotify.exe"),
        ];
        let sessions: Vec<Session> = [5, 6, 7, 9, 10, 12, 13]
            .map(|pid| Session {
                pid,
                volume: 1.0,
                muted: false,
                playing: true,
                lately: 1.0,
            })
            .to_vec();
        let settings = Settings {
            channels: vec![
                channel("game", Kind::Game, &["game.exe", "not-open.exe"]),
                channel("chat", Kind::App, &["discord.exe"]),
                channel("music", Kind::Music, &["spotify.exe"]),
                channel("rest", Kind::Rest, &["game.exe", "discord.exe"]),
            ],
            mixing: true,
            split_music: true,
            dip_music01: 0.6,
            headphones: None,
            ears_before: BTreeMap::new(),
            fade_ms: 0.0,
            overlay_port: 1,
            never: vec!["obs64.exe".into()],
            levels: false,
        };
        let want = wanted(&settings, &all, &sessions);
        assert_eq!(want["game"], [From::Program(6)]);
        assert_eq!(want["chat"], [From::Program(8)]);
        assert_eq!(want["music"], [From::Program(13)]);
        // Not Steam, which would bring the game with it a second time; not OBS.
        assert_eq!(want["rest"], [From::Program(7), From::Program(11)]);
    }

    #[test]
    fn a_store_app_is_heard_with_the_programs_that_windows_started_for_it() {
        let p = |pid, parent, exe: &str, package: Option<&str>| Program {
            pid,
            parent,
            exe: exe.into(),
            package: package.map(Into::into),
        };
        let (music, tv) = (Some("applemusicwin"), Some("appletvwin"));
        let all = [
            p(1, 0, "svchost.exe", None),
            p(2, 1, "applemusic.exe", music),
            p(3, 1, "amplibraryagent.exe", music),
            p(4, 2, "helper.exe", music),
            p(5, 3, "helper.exe", music),
            // Another app's, of the same name.
            p(6, 1, "amplibraryagent.exe", tv),
            // What started the game in its own folder brings the game with it.
            p(7, 1, "starter.exe", Some("a-game")),
            p(8, 7, "game.exe", Some("a-game")),
        ];
        let heard = |exe: &str, others: &[&str]| {
            sound::heard_as(&all, exe, |other| others.contains(&other))
        };
        assert_eq!(heard("applemusic.exe", &[]), [2, 3]);
        assert_eq!(heard("game.exe", &[]), [8]);
        assert_eq!(heard("applemusic.exe", &["amplibraryagent.exe"]), [2, 5]);
        assert_eq!(heard("not-open.exe", &[]), [0u32; 0]);
    }

    /// On a real PC, by hand, while the app plays: SHOWSTEWARD_APP=applemusic.exe cargo test -- --ignored --nocapture
    /// It only listens: nothing is played, moved or kept.
    #[test]
    #[ignore = "listens to an app on this PC"]
    fn how_loud_a_real_app_is() {
        sound::init();
        let app = std::env::var("SHOWSTEWARD_APP").unwrap_or_default();
        let all = sound::programs();
        for pid in sound::heard_as(&all, &app, |_| false) {
            let capture = Capture::start(From::Program(pid));
            let mut loudest = 0f32;
            for _ in 0..200 {
                std::thread::sleep(Duration::from_millis(10));
                let mut block = [0f32; BLOCK * 2];
                capture.feed.lock().unwrap().add(&mut block, 1.0);
                loudest = loudest.max(peak(&block));
            }
            let exe = all.iter().find(|p| p.pid == pid).map(|p| p.exe.as_str());
            println!("{exe:?}: loudest {loudest:.4}");
        }
        for app in sound::apps(&[]).iter().filter(|a| a.playing) {
            println!("offered as playing: {} ({})", app.name, app.exe);
        }
    }

    #[test]
    fn what_is_given_back_goes_down_at_once_and_comes_up_without_a_jump() {
        let (mut now, mut block) = (33_333.0, [1e-5f32; BLOCK * 2]);
        give(&mut block, &mut now, 1.0);
        assert!(now == 1.0 && block[480] == 1e-5, "there within 5 ms");
        let mut quiet = [1e-3f32; BLOCK * 2];
        give(&mut quiet, &mut now, 33_333.0);
        assert!((to_db(now) - 10.0).abs() < 0.2, "10 dB in 10 ms");
        // Whatever goes wrong, never over full scale.
        let mut loud = [0.5f32; BLOCK * 2];
        give(&mut loud, &mut 33_333.0, 33_333.0);
        assert_eq!(peak(&loud), 1.0);
    }

    #[test]
    fn a_recording_is_played_can_be_played_again_and_the_mix_is_forgotten() {
        let (mut sample, mut last, block) = (Sample::default(), true, [0.25f32; BLOCK * 2]);
        let mut say = |s: &mut Sample| {
            s.message(&mut last)
                .map(|m| serde_json::to_string(&m).unwrap())
        };
        let now = Instant::now();
        sample.said = true;
        sample.ask(What::Again);
        assert!(say(&mut sample).unwrap().contains("failed"));
        sample.ask(What::Mic);
        assert_eq!(
            say(&mut sample).unwrap(),
            r#"{"kind":"sample","what":"mic","state":"recording","kept":false}"#
        );
        for _ in 0..MIC_BLOCKS {
            assert!(sample.next(now).is_none());
            sample.hear(false, &block, now);
            sample.hear(true, &block, now);
        }
        assert_eq!(
            say(&mut sample).unwrap(),
            r#"{"kind":"sample","what":"mic","state":"playing","kept":true}"#
        );
        assert_eq!(
            std::iter::from_fn(|| sample.next(now))
                .filter(|(mic, b)| *mic && *b == block)
                .count(),
            MIC_BLOCKS
        );
        assert_eq!(
            say(&mut sample).unwrap(),
            r#"{"kind":"sample","what":"mic","state":"done","kept":true}"#
        );
        assert!(say(&mut sample).is_none());
        sample.ask(What::Again);
        assert!(sample.next(now).is_some());
        sample.ask(What::Mix);
        for _ in 0..MIX_BLOCKS {
            sample.hear(false, &block, now);
        }
        assert_eq!(
            std::iter::from_fn(|| sample.next(now))
                .filter(|(mic, _)| !mic)
                .count(),
            MIX_BLOCKS
        );
        assert!(sample.mix.is_empty() && !sample.mic.is_empty());
        assert!(sample.next(now + KEPT_FOR).is_none() && !sample.mic.is_empty());
        let later = now + KEPT_FOR + Duration::from_secs(1);
        assert!(sample.next(later).is_none() && sample.mic.is_empty());
    }

    #[test]
    fn talking_lasts_past_the_gaps_between_words() {
        let mut talking = Talking { left: 0 };
        assert!(!talking.hear(0.2, 0.1) && !talking.hear(0.9, 0.001));
        assert!(talking.hear(0.9, 0.1));
        assert!((0..59).all(|_| talking.hear(0.0, 0.0)));
        assert!(!talking.hear(0.0, 0.0));
    }

    #[test]
    fn a_meter_is_empty_in_silence_and_full_at_the_top() {
        assert_eq!((meter(0.0), meter(1.0), meter(2.0)), (0.0, 1.0, 1.0));
    }
}
