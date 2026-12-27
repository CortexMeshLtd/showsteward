//! What is done to a sound: filters, gate, levelling, noise removal, fades and the last limiter.
//! Everything works on blocks of `BLOCK` frames (10 ms at 48 kHz), the size noise removal needs.
use nnnoiseless::DenoiseState;
use std::f32::consts::PI;

pub const RATE: f32 = 48_000.0;
pub const BLOCK: usize = 480;

pub fn from_db(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}
pub fn to_db(level: f32) -> f32 {
    20.0 * level.max(1e-9).log10()
}
/// How far a value goes towards its target in one step, to be there (63%) after `ms`.
fn step(ms: f32, steps_per_second: f32) -> f32 {
    1.0 - (-1000.0 / (ms.max(0.01) * steps_per_second)).exp()
}

/// The Audio EQ Cookbook's filters (Robert Bristow-Johnson), one channel.
#[derive(Clone, Copy, Default)]
pub struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}
impl Biquad {
    fn set(&mut self, b: [f32; 3], a: [f32; 3]) {
        self.b = b.map(|x| x / a[0]);
        self.a = [a[1] / a[0], a[2] / a[0]];
    }
    fn angle(hz: f32, q: f32) -> (f32, f32) {
        let w = 2.0 * PI * hz / RATE;
        (w.cos(), w.sin() / (2.0 * q))
    }
    pub fn low_cut(&mut self, hz: f32) {
        let (c, alpha) = Self::angle(hz, 0.707);
        self.set(
            [(1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0],
            [1.0 + alpha, -2.0 * c, 1.0 - alpha],
        );
    }
    pub fn peak(&mut self, hz: f32, q: f32, db: f32) {
        let (a, (c, alpha)) = (from_db(db / 2.0), Self::angle(hz, q));
        self.set(
            [1.0 + alpha * a, -2.0 * c, 1.0 - alpha * a],
            [1.0 + alpha / a, -2.0 * c, 1.0 - alpha / a],
        );
    }
    /// `sign`: 1 lifts the low end, -1 the high end.
    pub fn shelf(&mut self, hz: f32, db: f32, sign: f32) {
        let (a, (c, alpha)) = (from_db(db / 2.0), Self::angle(hz, 0.707));
        let (c, r) = (c * sign, 2.0 * a.sqrt() * alpha);
        self.set(
            [
                a * ((a + 1.0) - (a - 1.0) * c + r),
                sign * 2.0 * a * ((a - 1.0) - (a + 1.0) * c),
                a * ((a + 1.0) - (a - 1.0) * c - r),
            ],
            [
                (a + 1.0) + (a - 1.0) * c + r,
                sign * -2.0 * ((a - 1.0) + (a + 1.0) * c),
                (a + 1.0) + (a - 1.0) * c - r,
            ],
        );
    }
    pub fn run(&mut self, x: f32) -> f32 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        y
    }
}

/// The numbers behind a voice, as the Core sends them.
#[derive(Clone, Copy, PartialEq, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    pub low_cut_hz: f32,
    pub bass_db: f32,
    pub mid_db: f32,
    pub treble_db: f32,
    pub gate_db: f32,
    /// 0 to 100.
    pub richness: f32,
    pub soften_s: f32,
    pub noise: bool,
    pub breaths: bool,
}

/// The microphone, on one channel: noise removal, breaths, low cut, three tones, softer S sounds, richness and the gate.
pub struct Mic {
    denoise: Box<DenoiseState<'static>>,
    voice: Voice,
    filters: [Biquad; 4],
    gate: f32,
    open_for: f32,
    breath: Breath,
    hiss: SoftS,
    rich: Rich,
    /// Below this the right-hand side counts as not connected: many interfaces give a microphone on the left only.
    sides: [f32; 2],
    /// How sure it is that somebody is speaking, 0 to 1.
    pub speech: f32,
}
impl Mic {
    pub fn new(voice: Voice) -> Self {
        let mut mic = Self {
            denoise: DenoiseState::new(),
            voice,
            filters: [Biquad::default(); 4],
            gate: 0.0,
            open_for: 0.0,
            breath: Breath::new(),
            hiss: SoftS::new(),
            rich: Rich::new(),
            sides: [0.0; 2],
            speech: 0.0,
        };
        mic.set(voice);
        mic
    }
    pub fn set(&mut self, voice: Voice) {
        self.voice = voice;
        self.filters[0].low_cut(voice.low_cut_hz.max(10.0));
        self.filters[1].shelf(180.0, voice.bass_db, 1.0);
        self.filters[2].peak(1_400.0, 0.8, voice.mid_db);
        self.filters[3].shelf(5_000.0, voice.treble_db, -1.0);
    }
    pub fn voice(&self) -> Voice {
        self.voice
    }
    /// Stereo in and out: one voice, in the middle.
    pub fn run(&mut self, block: &mut [f32]) {
        for side in 0..2 {
            let power = block
                .iter()
                .skip(side)
                .step_by(2)
                .map(|x| x * x)
                .sum::<f32>()
                / BLOCK as f32;
            self.sides[side] += (power - self.sides[side]) * 0.02;
        }
        let [left, right] = self.sides;
        let (l, r) = if right < left * 0.001 {
            (1.0, 0.0)
        } else if left < right * 0.001 {
            (0.0, 1.0)
        } else {
            (0.5, 0.5)
        };
        let mut mono = [0f32; BLOCK];
        for (m, s) in mono.iter_mut().zip(block.chunks_exact(2)) {
            *m = (s[0] * l + s[1] * r) * 32_767.0;
        }
        let mut clean = [0f32; BLOCK];
        // Asked every time, as it also says whether somebody is speaking.
        self.speech = self.denoise.process_frame(&mut clean, &mono);
        let from = if self.voice.noise { &clean } else { &mono };
        let mut out = from.map(|x| x / 32_768.0);
        if self.voice.breaths {
            self.breath.run(&mut out, self.speech);
        }
        for o in &mut out {
            let mut x = *o;
            for (i, filter) in self.filters.iter_mut().enumerate() {
                if i > 0 || self.voice.low_cut_hz > 0.0 {
                    x = filter.run(x);
                }
            }
            *o = x;
        }
        if self.voice.soften_s > 0.0 {
            self.hiss.run(&mut out, self.voice.soften_s / 100.0);
        }
        if self.voice.richness > 0.0 {
            self.rich.run(&mut out, self.voice.richness / 100.0);
        }
        self.gate(&mut out);
        for (s, x) in block.chunks_exact_mut(2).zip(out) {
            s[0] = x;
            s[1] = x;
        }
    }
    /// Opens at once, stays open 250 ms after the last sound over the line, then closes softly. 4 dB apart, so it doesn't flutter.
    fn gate(&mut self, block: &mut [f32]) {
        if self.voice.gate_db <= -80.0 {
            self.gate = 1.0;
            return;
        }
        let loud = to_db(rms(block));
        if loud > self.voice.gate_db {
            self.open_for = 250.0;
        } else if loud < self.voice.gate_db - 4.0 {
            self.open_for -= 10.0;
        }
        let (target, ms) = if self.open_for > 0.0 {
            (1.0, 4.0)
        } else {
            (0.0, 90.0)
        };
        let k = step(ms, RATE);
        for x in block {
            self.gate += (target - self.gate) * k;
            *x *= self.gate;
        }
    }
}

/// "Take out breaths": a breath is soft beside the voice, has no note in it, and lasts. It comes down by 20 dB, never to nothing,
/// as a hole between two words is heard more than a breath is. An S or an F is louder or shorter, and is left alone.
struct Breath {
    /// How loud this voice speaks, in dB.
    voice: f32,
    lasted: u32,
    gain: f32,
    low: Biquad,
}
impl Breath {
    fn new() -> Self {
        let mut low = Biquad::default();
        low.low_cut(900.0);
        Self {
            voice: -30.0,
            lasted: 0,
            gain: 1.0,
            low,
        }
    }
    fn run(&mut self, block: &mut [f32; BLOCK], speech: f32) {
        let loud = to_db(rms(block));
        let airy = block.map(|x| self.low.run(x));
        // How much of it is hiss rather than voice: a sung or spoken note is nearly all under 900 Hz.
        let air = rms(&airy) / rms(block).max(1e-9);
        if speech > 0.8 && air < 0.5 && loud > -55.0 {
            self.voice += (loud - self.voice) * if loud > self.voice { 0.05 } else { 0.01 };
        }
        let breathy = loud > -75.0 && loud < self.voice - 13.0 && (air > 0.55 || speech < 0.35);
        self.lasted = if breathy { self.lasted + 1 } else { 0 };
        let (target, ms) = if self.lasted >= 4 {
            (0.1, 18.0)
        } else {
            (1.0, 5.0)
        };
        let k = step(ms, RATE);
        for x in block {
            self.gain += (target - self.gain) * k;
            *x *= self.gain;
        }
    }
}

/// Softer S sounds: what is over 5.5 kHz comes down only while there is a lot of it.
struct SoftS {
    split: Biquad,
    soft: Biquad,
    high: f32,
    all: f32,
    /// How far it is towards the softened sound, 0 to 1.
    much: f32,
}
impl SoftS {
    fn new() -> Self {
        let (mut split, mut soft) = (Biquad::default(), Biquad::default());
        split.low_cut(5_500.0);
        soft.shelf(5_000.0, -14.0, -1.0);
        Self {
            split,
            soft,
            high: 0.0,
            all: 0.0,
            much: 0.0,
        }
    }
    fn run(&mut self, block: &mut [f32; BLOCK], amount: f32) {
        let (follow, quick, back) = (step(3.0, RATE), step(1.5, RATE), step(40.0, RATE));
        for x in block {
            let high = self.split.run(*x);
            self.high += (high * high - self.high) * follow;
            self.all += (*x * *x - self.all) * follow;
            let share = (self.high / self.all.max(1e-9)).sqrt();
            let target = if self.high > 1e-6 && share > 0.45 {
                amount * ((share - 0.45) / 0.35).min(1.0)
            } else {
                0.0
            };
            self.much += (target - self.much) * if target > self.much { quick } else { back };
            *x += (self.soft.run(*x) - *x) * self.much;
        }
    }
}

/// Richness: soft overtones of the voice's own notes, as a valve gives them, laid under it, with a little more chest.
struct Rich {
    chest: Biquad,
    tame: Biquad,
    rest: Biquad,
    loud: f32,
}
impl Rich {
    fn new() -> Self {
        let (mut chest, mut tame, mut rest) =
            (Biquad::default(), Biquad::default(), Biquad::default());
        chest.peak(170.0, 0.9, 4.0);
        tame.shelf(3_500.0, -14.0, -1.0);
        rest.low_cut(60.0);
        Self {
            chest,
            tame,
            rest,
            loud: 0.05,
        }
    }
    fn run(&mut self, block: &mut [f32; BLOCK], amount: f32) {
        let follow = step(60.0, RATE);
        for x in block {
            self.loud += (x.abs() - self.loud) * follow;
            // Worked at one loudness, so a quiet word is as rich as a loud one.
            let scale = (self.loud * 2.2).max(0.002);
            let driven = self.tame.run(*x) / scale;
            // Lopsided on purpose: that gives the even overtones that sound warm. The low cut takes the lean out again.
            let warm = self.rest.run((driven * 1.6 + 0.6).tanh() - 0.6f32.tanh()) * scale * 0.55;
            let full = self.chest.run(*x) * 0.62 + warm * 0.7;
            *x += (full - *x) * amount;
        }
    }
}

pub fn rms(block: &[f32]) -> f32 {
    (block.iter().map(|x| x * x).sum::<f32>() / block.len().max(1) as f32).sqrt()
}
pub fn peak(block: &[f32]) -> f32 {
    block.iter().fold(0.0, |m, x| m.max(x.abs()))
}

/// "Keep it level": quiet parts come up and loud ones down, towards -20 dB. Slow up, quick down, and it waits in silence.
pub struct Level {
    slow: f32,
    gain_db: f32,
    fast_db: f32,
}
impl Level {
    pub fn new() -> Self {
        Self {
            slow: -20.0,
            gain_db: 0.0,
            fast_db: 0.0,
        }
    }
    pub fn run(&mut self, block: &mut [f32], amount: f32) {
        let loud = to_db(rms(block));
        if loud > -50.0 {
            self.slow +=
                (loud - self.slow) * step(if loud > self.slow { 250.0 } else { 1_500.0 }, 100.0);
        }
        // The slow part brings the whole to one loudness; the quick part takes hold of what jumps out of it.
        let slow = ((-20.0 - self.slow) * amount * 0.8).clamp(-18.0, 12.0);
        let over = (loud + slow + 14.0).max(0.0);
        let fast = -over * amount * 0.7;
        let from = from_db(self.gain_db + self.fast_db);
        self.gain_db +=
            (slow - self.gain_db) * step(if slow < self.gain_db { 80.0 } else { 600.0 }, 100.0);
        self.fast_db +=
            (fast - self.fast_db) * step(if fast < self.fast_db { 10.0 } else { 150.0 }, 100.0);
        let to = from_db(self.gain_db + self.fast_db);
        let frames = (block.len() / 2) as f32;
        for (i, frame) in block.chunks_exact_mut(2).enumerate() {
            let g = from + (to - from) * (i as f32 / frames);
            frame[0] *= g;
            frame[1] *= g;
        }
    }
}

/// A gain that glides, so no change clicks.
#[derive(Clone, Copy)]
pub struct Glide {
    pub now: f32,
}
impl Glide {
    /// Straight to `target` over `ms`, as fades should sound: the same time whichever way.
    pub fn run(&mut self, block: &mut [f32], target: f32, ms: f32) {
        let most = 1.0 / (ms.max(1.0) / 1000.0 * RATE);
        for frame in block.chunks_exact_mut(2) {
            self.now += (target - self.now).clamp(-most, most);
            frame[0] *= self.now;
            frame[1] *= self.now;
        }
    }
}

/// Holds the mix under full scale: it looks 5 ms ahead, so it is down before the peak comes.
pub struct Limiter {
    held: Vec<f32>,
    gain: f32,
}
const CEILING: f32 = 0.89; // -1 dB
const AHEAD: usize = 240;
impl Limiter {
    pub fn new() -> Self {
        Self {
            held: vec![0.0; AHEAD * 2],
            gain: 1.0,
        }
    }
    pub fn run(&mut self, block: &mut [f32]) {
        let mut all = std::mem::take(&mut self.held);
        all.extend_from_slice(block);
        let frames = block.len() / 2;
        // For each frame, the most that is coming in the next 5 ms.
        let level: Vec<f32> = all
            .chunks_exact(2)
            .map(|f| f[0].abs().max(f[1].abs()))
            .collect();
        let (down, up) = (step(1.0, RATE), step(120.0, RATE));
        let mut window: std::collections::VecDeque<usize> = std::collections::VecDeque::new();
        for i in 0..AHEAD {
            while window.back().is_some_and(|&b| level[b] <= level[i]) {
                window.pop_back();
            }
            window.push_back(i);
        }
        for i in 0..frames {
            let next = i + AHEAD;
            while window.back().is_some_and(|&b| level[b] <= level[next]) {
                window.pop_back();
            }
            window.push_back(next);
            while window.front().is_some_and(|&f| f < i) {
                window.pop_front();
            }
            let most = window.front().map_or(0.0, |&f| level[f]);
            let target = if most > CEILING { CEILING / most } else { 1.0 };
            self.gain += (target - self.gain) * if target < self.gain { down } else { up };
            // What slips through the last few percent of the glide is cut.
            block[i * 2] = (all[i * 2] * self.gain).clamp(-0.99, 0.99);
            block[i * 2 + 1] = (all[i * 2 + 1] * self.gain).clamp(-0.99, 0.99);
        }
        self.held = all.split_off(frames * 2);
    }
}

const TAPS: usize = 16;
const PHASES: usize = 256;
/// A windowed sinc for each place between two frames. Drawing a line between them instead dulls everything over 8 kHz.
fn sinc() -> &'static [[f32; TAPS]; PHASES + 1] {
    static TABLE: std::sync::OnceLock<Box<[[f32; TAPS]; PHASES + 1]>> = std::sync::OnceLock::new();
    TABLE.get_or_init(|| {
        let mut all = Box::new([[0f32; TAPS]; PHASES + 1]);
        for (p, row) in all.iter_mut().enumerate() {
            let part = p as f64 / PHASES as f64;
            for (i, x) in row.iter_mut().enumerate() {
                let t = i as f64 - (TAPS / 2 - 1) as f64 - part;
                let angle = std::f64::consts::PI * t;
                let window = 0.42
                    + 0.5 * (angle / (TAPS / 2) as f64).cos()
                    + 0.08 * (2.0 * angle / (TAPS / 2) as f64).cos();
                *x = (if t.abs() < 1e-9 {
                    1.0
                } else {
                    angle.sin() / angle
                } * window.max(0.0)) as f32;
            }
            let sum: f32 = row.iter().sum();
            row.iter_mut().for_each(|x| *x /= sum);
        }
        all
    })
}

/// A sound's own clock against the mix's: what it sends waits here, and is played a hair faster or slower to keep `wait` frames.
pub struct Feed {
    held: std::collections::VecDeque<[f32; 2]>,
    wait: f32,
    level: f32,
    part: f32,
    running: bool,
    /// The last frame played, faded out when nothing more comes.
    last: [f32; 2],
    pub gaps: u32,
}
impl Feed {
    pub fn new(wait_ms: f32) -> Self {
        let wait = wait_ms * RATE / 1000.0;
        Self {
            held: std::collections::VecDeque::new(),
            wait,
            level: wait,
            part: 0.0,
            running: false,
            last: [0.0; 2],
            gaps: 0,
        }
    }
    pub fn push(&mut self, samples: &[f32]) {
        self.held
            .extend(samples.chunks_exact(2).map(|f| [f[0], f[1]]));
        // Far too much is waiting (the PC slept, or was too busy): start again from the newest.
        let most = self.wait as usize + 9_600;
        if self.held.len() > most {
            self.held.drain(..self.held.len() - self.wait as usize);
            self.level = self.wait;
        }
    }
    /// Adds one block to `out`, at `gain`.
    pub fn add(&mut self, out: &mut [f32], gain: f32) {
        if !self.running {
            if (self.held.len() as f32) < self.wait {
                return self.fade(out, gain);
            }
            self.running = true;
            self.level = self.held.len() as f32;
        }
        // Gently: put right over several seconds. Any quicker is heard as a wobble in the pitch.
        self.level += (self.held.len() as f32 - self.level) * 0.005;
        let rate = 1.0 + ((self.level - self.wait) / RATE * 0.2).clamp(-0.002, 0.002);
        let table = sinc();
        self.held.make_contiguous();
        for (at, frame) in out.chunks_exact_mut(2).enumerate() {
            let Some(near) = self.held.as_slices().0.get(..TAPS) else {
                self.running = false;
                self.gaps += 1;
                return self.fade(&mut out[at * 2..], gain);
            };
            let place = self.part * PHASES as f32;
            let (low, between) = (&table[place as usize], place.fract());
            let high = &table[place as usize + 1];
            let mut sum = [0f32; 2];
            for ((x, l), h) in near.iter().zip(low).zip(high) {
                let k = l + (h - l) * between;
                sum[0] += x[0] * k;
                sum[1] += x[1] * k;
            }
            self.last = sum;
            frame[0] += self.last[0] * gain;
            frame[1] += self.last[1] * gain;
            self.part += rate;
            while self.part >= 1.0 {
                self.part -= 1.0;
                self.held.pop_front();
            }
        }
    }
    fn fade(&mut self, out: &mut [f32], gain: f32) {
        for frame in out.chunks_exact_mut(2) {
            self.last = self.last.map(|x| x * 0.99);
            frame[0] += self.last[0] * gain;
            frame[1] += self.last[1] * gain;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f32, level: f32, blocks: usize) -> Vec<[f32; BLOCK * 2]> {
        let mut t = 0.0f32;
        (0..blocks)
            .map(|_| {
                let mut b = [0f32; BLOCK * 2];
                for f in b.chunks_exact_mut(2) {
                    f[0] = (t * 2.0 * PI * hz / RATE).sin() * level;
                    f[1] = f[0];
                    t += 1.0;
                }
                b
            })
            .collect()
    }
    fn plain() -> Voice {
        Voice {
            low_cut_hz: 0.0,
            bass_db: 0.0,
            mid_db: 0.0,
            treble_db: 0.0,
            gate_db: -80.0,
            richness: 0.0,
            soften_s: 0.0,
            noise: false,
            breaths: false,
        }
    }
    fn through(voice: Voice, hz: f32, level: f32) -> f32 {
        let mut mic = Mic::new(voice);
        let mut end = Vec::new();
        for (i, mut b) in tone(hz, level, 100).into_iter().enumerate() {
            mic.run(&mut b);
            // Half a second, so a low note is measured over many turns.
            if i >= 50 {
                end.extend_from_slice(&b);
            }
        }
        to_db(rms(&end)) - to_db(level / 2f32.sqrt())
    }

    #[test]
    fn a_voice_with_no_change_changes_nothing_and_each_tone_moves_its_own_part() {
        for hz in [60.0, 1_000.0, 9_000.0] {
            assert!(through(plain(), hz, 0.1).abs() < 0.2, "{hz}");
        }
        assert!(
            (through(
                Voice {
                    bass_db: 6.0,
                    ..plain()
                },
                60.0,
                0.1
            ) - 6.0)
                .abs()
                < 1.0
        );
        assert!(
            through(
                Voice {
                    bass_db: 6.0,
                    ..plain()
                },
                5_000.0,
                0.1
            )
            .abs()
                < 0.3
        );
        assert!(
            (through(
                Voice {
                    treble_db: 6.0,
                    ..plain()
                },
                14_000.0,
                0.1
            ) - 6.0)
                .abs()
                < 1.0
        );
        assert!(
            through(
                Voice {
                    treble_db: 6.0,
                    ..plain()
                },
                200.0,
                0.1
            )
            .abs()
                < 0.3
        );
        assert!(
            (through(
                Voice {
                    mid_db: -6.0,
                    ..plain()
                },
                1_400.0,
                0.1
            ) + 6.0)
                .abs()
                < 0.5
        );
        assert!(
            through(
                Voice {
                    low_cut_hz: 100.0,
                    ..plain()
                },
                30.0,
                0.1
            ) < -15.0
        );
    }

    #[test]
    fn a_microphone_on_one_side_is_as_loud_as_on_both() {
        let mut mic = Mic::new(plain());
        let mut last = 0.0;
        for mut b in tone(400.0, 0.2, 300) {
            b.iter_mut().skip(1).step_by(2).for_each(|x| *x = 0.0);
            mic.run(&mut b);
            assert_eq!(b[100], b[101]);
            last = rms(&b);
        }
        assert!((to_db(last) - to_db(0.2 / 2f32.sqrt())).abs() < 0.3);
    }

    #[test]
    fn the_gate_shuts_on_quiet_and_opens_on_a_word() {
        let gated = Voice {
            gate_db: -45.0,
            ..plain()
        };
        assert!(through(gated, 400.0, 0.002) < -40.0);
        assert!(through(gated, 400.0, 0.1).abs() < 0.3);
    }

    #[test]
    fn noise_removal_takes_a_fan_away_and_knows_it_is_nobody_speaking() {
        for level in [0.2f32, 0.05, 0.02] {
            let mut mic = Mic::new(Voice {
                noise: true,
                ..plain()
            });
            let (mut seed, mut low, mut before, mut after) = (1u32, 0f32, 0.0, 0.0);
            for _ in 0..500 {
                let mut b = [0f32; BLOCK * 2];
                for f in b.chunks_exact_mut(2) {
                    seed ^= seed << 13;
                    seed ^= seed >> 17;
                    seed ^= seed << 5;
                    low += ((seed as f32 / u32::MAX as f32 - 0.5) * level - low) * 0.05;
                    *f.first_mut().unwrap() = low;
                    f[1] = low;
                }
                before = to_db(rms(&b));
                mic.run(&mut b);
                after = to_db(rms(&b));
            }
            assert!(after < before - 25.0, "{level}: {before} to {after}");
            assert!(mic.speech < 0.3);
        }
    }

    /// How much of `hz` is in a block, in dB.
    fn part(blocks: &[f32], hz: f32) -> f32 {
        let (mut re, mut im) = (0f32, 0f32);
        for (i, x) in blocks.iter().step_by(2).enumerate() {
            let w = i as f32 * 2.0 * PI * hz / RATE;
            re += x * w.cos();
            im += x * w.sin();
        }
        to_db((re * re + im * im).sqrt() * 2.0 / (blocks.len() / 2) as f32)
    }

    #[test]
    fn richness_adds_overtones_at_any_loudness_and_keeps_the_voice_as_loud() {
        for level in [0.02, 0.3] {
            let mut mic = Mic::new(Voice {
                richness: 100.0,
                ..plain()
            });
            let mut out = Vec::new();
            for mut b in tone(200.0, level, 120) {
                mic.run(&mut b);
                out.extend_from_slice(&b);
            }
            let end = &out[out.len() - BLOCK * 2 * 50..];
            let note = part(end, 200.0);
            assert!(
                (note - to_db(level)).abs() < 3.0,
                "{level}: {}",
                note - to_db(level)
            );
            assert!(
                part(end, 400.0) > note - 30.0,
                "second {}",
                part(end, 400.0) - note
            );
            assert!(part(end, 0.0) < note - 40.0, "no lean");
        }
    }

    #[test]
    fn a_soft_hiss_between_words_comes_down_and_a_word_does_not() {
        let mut breath = Breath::new();
        let mut seed = 7u32;
        let mut noise = |level: f32| -> [f32; BLOCK] {
            std::array::from_fn(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                (seed as f32 / u32::MAX as f32 - 0.5) * level
            })
        };
        let word = || -> [f32; BLOCK] {
            std::array::from_fn(|i| (i as f32 * 2.0 * PI * 200.0 / RATE).sin() * 0.15)
        };
        for _ in 0..200 {
            breath.run(&mut word(), 0.95);
        }
        let mut last = [0f32; BLOCK];
        for _ in 0..30 {
            last = noise(0.03);
            breath.run(&mut last, 0.2);
        }
        assert!(to_db(rms(&last)) < to_db(0.03 / 12f32.sqrt()) - 17.0);
        let mut next = word();
        breath.run(&mut next, 0.95);
        breath.run(&mut next, 0.95);
        assert!(breath.gain > 0.9, "the next word is whole at once");
        // An F or an S: as airy, but over before it counts as a breath.
        for _ in 0..3 {
            breath.run(&mut noise(0.03), 0.6);
        }
        assert!(breath.gain > 0.9);
    }

    #[test]
    fn a_harsh_s_is_softened_and_a_vowel_is_not() {
        let soft = Voice {
            soften_s: 100.0,
            ..plain()
        };
        assert!(through(soft, 7_500.0, 0.2) < -6.0);
        assert!(through(soft, 400.0, 0.2).abs() < 0.3);
    }

    #[test]
    fn levelling_brings_quiet_and_loud_together_and_leaves_silence() {
        let end = |level: f32| {
            let mut l = Level::new();
            let mut last = 0.0;
            for mut b in tone(300.0, level, 800) {
                l.run(&mut b, 0.75);
                last = to_db(rms(&b));
            }
            last
        };
        let (quiet, loud) = (end(0.03), end(0.7));
        assert!(loud - quiet < 13.0 && loud > quiet, "{quiet} {loud}"); // 27 dB apart before
        assert!(end(0.0002) < -65.0);
    }

    #[test]
    fn the_limiter_never_lets_a_peak_past_and_leaves_what_is_under_alone() {
        let mut limiter = Limiter::new();
        for mut b in tone(100.0, 3.0, 100) {
            limiter.run(&mut b);
            assert!(peak(&b) <= 0.99);
        }
        let mut limiter = Limiter::new();
        let blocks = tone(100.0, 0.5, 20);
        let (sent, mut got) = (blocks.concat(), Vec::new());
        for mut b in blocks {
            limiter.run(&mut b);
            got.extend_from_slice(&b);
        }
        assert!(
            sent.iter()
                .zip(&got[AHEAD * 2..])
                .all(|(a, b)| (a - b).abs() < 1e-4)
        );
    }

    #[test]
    fn a_feed_changes_no_note_high_or_low_whatever_the_clocks_do() {
        for (hz, ppm) in [
            (50.0f64, 0.0f64),
            (1_000.0, 200.0),
            (12_000.0, 80.0),
            (16_000.0, -200.0),
        ] {
            let mut feed = Feed::new(14.0);
            let (mut t, mut owed, mut end) = (0f64, 700.0f64, Vec::new());
            for n in 0..3_000 {
                owed += BLOCK as f64 * (1.0 + ppm / 1e6);
                let mut more = Vec::new();
                while owed >= 1.0 {
                    let x = (t * 2.0 * std::f64::consts::PI * hz / 48_000.0).sin() as f32 * 0.5;
                    more.extend([x, x]);
                    (t, owed) = (t + 1.0, owed - 1.0);
                }
                feed.push(&more);
                let mut out = [0f32; BLOCK * 2];
                feed.add(&mut out, 1.0);
                if n >= 2_900 {
                    end.extend_from_slice(&out);
                }
            }
            assert_eq!(feed.gaps, 0);
            let loss = to_db(rms(&end)) - to_db(0.5 / 2f32.sqrt());
            assert!(loss.abs() < 0.3, "{hz} Hz: {loss} dB");
        }
    }

    #[test]
    fn a_feed_follows_a_clock_that_runs_fast_or_slow_without_a_gap() {
        for ppm in [-300i32, 0, 300] {
            let mut feed = Feed::new(15.0);
            let mut owed = 0.0f64;
            let mut most = 0;
            feed.push(&vec![0.1; 720 * 2]);
            for _ in 0..60_000 {
                owed += BLOCK as f64 * (1.0 + f64::from(ppm) / 1e6);
                let n = owed as usize;
                owed -= n as f64;
                feed.push(&vec![0.1; n * 2]);
                let mut out = [0f32; BLOCK * 2];
                feed.add(&mut out, 1.0);
                most = most.max(feed.held.len());
            }
            assert_eq!(feed.gaps, 0, "{ppm}");
            assert!(most < 2_400, "{ppm}: {most}");
        }
        // Nothing more comes: it fades, and starts again by itself.
        let mut feed = Feed::new(15.0);
        feed.push(&vec![0.5; 800 * 2]);
        let mut out = [0f32; BLOCK * 2];
        for _ in 0..4 {
            out = [0f32; BLOCK * 2];
            feed.add(&mut out, 1.0);
        }
        assert!(peak(&out) < 0.01 && feed.gaps == 1);
        feed.push(&vec![0.5; 1_500 * 2]);
        out = [0f32; BLOCK * 2];
        feed.add(&mut out, 1.0);
        assert!(peak(&out) > 0.4);
    }

    #[test]
    fn a_fade_takes_its_time() {
        let mut glide = Glide { now: 0.0 };
        let mut b = [1f32; BLOCK * 2];
        glide.run(&mut b, 1.0, 100.0);
        assert!((glide.now - 0.1).abs() < 0.001);
    }
}
