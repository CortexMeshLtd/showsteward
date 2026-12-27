// Plays what arrives a short time behind, and follows the engine's clock by playing a hair faster or slower. dsp.rs's Feed is the same idea.
/* global AudioWorkletProcessor, registerProcessor */
// 50 ms, so a PC that is busy with a game leaves no gap. MIX_SYNC_OFFSET_MS in the contract takes this out again: change them together.
const WAIT = 2400;
const SIZE = 48000;
const TAPS = 16;
const PHASES = 256;
// A windowed sinc for each place between two frames: drawing a line between them instead dulls the high notes.
const TABLE = Array.from({ length: PHASES + 1 }, (_, p) => {
  const row = Float32Array.from({ length: TAPS }, (_, i) => {
    const t = i - (TAPS / 2 - 1) - p / PHASES;
    const w = 0.42 + 0.5 * Math.cos((Math.PI * t) / (TAPS / 2)) + 0.08 * Math.cos((2 * Math.PI * t) / (TAPS / 2));
    return (Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * Math.max(0, w);
  });
  const sum = row.reduce((a, b) => a + b, 0);
  return row.map((x) => x / sum);
});
class Feed extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(SIZE);
    this.right = new Float32Array(SIZE);
    this.write = 0;
    this.read = 0;
    this.playing = false;
    this.level = WAIT;
    this.last = [0, 0];
    this.port.onmessage = ({ data }) => {
      const samples = new Float32Array(data);
      for (let i = 0; i + 1 < samples.length; i += 2) {
        const at = this.write++ % SIZE;
        this.left[at] = samples[i];
        this.right[at] = samples[i + 1];
      }
    };
  }
  process(_inputs, [[left, right]]) {
    const held = this.write - this.read;
    if (!this.playing) {
      if (held < WAIT) return this.fade(left, right, 0);
      this.read = this.write - WAIT;
      this.playing = true;
      this.level = WAIT;
    } else if (held > WAIT + 9600) {
      this.read = this.write - WAIT;
      this.level = WAIT;
    }
    // Gently: put right over several seconds. Any quicker is heard as a wobble in the pitch.
    this.level += (this.write - this.read - this.level) * 0.0013;
    const rate = 1 + Math.max(-0.002, Math.min(0.002, ((this.level - WAIT) / SIZE) * 0.2));
    for (let i = 0; i < left.length; i++) {
      if (this.write - this.read < TAPS) {
        this.playing = false;
        return this.fade(left, right, i);
      }
      const at = Math.floor(this.read);
      const place = (this.read - at) * PHASES;
      const phase = Math.floor(place);
      const low = TABLE[phase];
      const high = TABLE[phase + 1];
      let l = 0;
      let r = 0;
      for (let n = 0; n < TAPS; n++) {
        const k = low[n] + (high[n] - low[n]) * (place - phase);
        l += this.left[(at + n) % SIZE] * k;
        r += this.right[(at + n) % SIZE] * k;
      }
      this.last[0] = left[i] = l;
      this.last[1] = right[i] = r;
      this.read += rate;
    }
    return true;
  }
  /** Nothing more has come: down to silence with no click. */
  fade(left, right, from) {
    for (let i = from; i < left.length; i++) {
      left[i] = this.last[0] *= 0.99;
      right[i] = this.last[1] *= 0.99;
    }
    return true;
  }
}
registerProcessor("feed", Feed);
