/**
 * The last step of a page's sound while the mixer may take it (decision 81). Runs in the audio thread; copied beside the
 * overlay's and the music's pages by scripts/build-page.mjs, and put in by src/mixer-link/outlet.ts.
 *
 *   the page's sound ─┬─ x (1 - m) ───────────┬─> the page's own output, as without a mixer
 *                     └─ x m ──> the mixer     │   (the second input when there is one: the music before its volume)
 *   the music, back from the mixer ─ x m ──────┘   (only while it has a source of its own in OBS)
 *
 * One number, m, says where the sound goes, so it is never in both places nor in neither. It goes to 1 only once
 * mixer-socket.js (a worker, so a busy page doesn't hold the sound up) has said "open", and back to 0 when that says
 * "closed", or stops handing back what it was given: then it has died, or stands still.
 *
 * From the worker, by the port handed in as { port }: "open", "closed", { free: a block it has sent }, or a block of sound
 * that came back. To the worker: blocks of 10 ms. Blocks are stereo, interleaved, 32-bit float.
 */
/* global AudioWorkletProcessor, registerProcessor */
const BLOCK = 480 * 2;
/** m goes from one end to the other in 50 ms. */
const STEP = 1 / 2400;
/** Blocks out at once, 120 ms, before the worker is given up on; and how few there must be before it is trusted again. */
const MOST_OUT = 12;
const FEW_OUT = 2;
const SILENT = 1e-5;

/** What comes back is kept this long, in frames (40 ms): the engine and the browser each hand sound over in lumps. */
const WAIT = 1920;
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

/** Plays what arrives a short time behind, and follows the engine's clock. The same as apps/mixer-engine/src/page/feed.js. */
class Back {
  constructor() {
    this.left = new Float32Array(SIZE);
    this.right = new Float32Array(SIZE);
    this.write = 0;
    this.read = 0;
    this.playing = false;
    this.level = WAIT;
    this.last = [0, 0];
  }
  push(samples) {
    for (let i = 0; i + 1 < samples.length; i += 2) {
      const at = this.write++ % SIZE;
      this.left[at] = samples[i];
      this.right[at] = samples[i + 1];
    }
  }
  silent() {
    return !this.playing && Math.max(Math.abs(this.last[0]), Math.abs(this.last[1])) < SILENT;
  }
  fill(left, right) {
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
  }
  /** Nothing more has come: down to silence with no click. */
  fade(left, right, from) {
    for (let i = from; i < left.length; i++) {
      left[i] = this.last[0] *= 0.99;
      right[i] = this.last[1] *= 0.99;
    }
  }
}

registerProcessor(
  "mixer-sound",
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.worker = null;
      this.open = false;
      this.stuck = false;
      /** Blocks the worker has and hasn't handed back. */
      this.out = 0;
      this.spare = [];
      this.block = new Float32Array(BLOCK);
      this.at = 0;
      this.m = 0;
      this.back = new Back();
      this.wasSilent = true;
      this.port.onmessage = ({ data }) => this.join(data.port);
    }
    /** A worker, in place of any before it; null: the one there was has died. */
    join(port) {
      if (this.worker) this.worker.onmessage = null;
      this.worker = port;
      this.open = false;
      this.stuck = false;
      this.out = 0;
      if (!port) return;
      port.onmessage = ({ data }) => {
        if (data === "open" || data === "closed") this.open = data === "open";
        else if (data.free) {
          this.out--;
          this.spare.push(data.free);
        } else if (this.open) this.back.push(new Float32Array(data));
      };
    }
    /** Where the sound should go now. */
    wanted() {
      if (this.out > MOST_OUT) this.stuck = true;
      else if (this.out <= FEW_OUT) this.stuck = false;
      return this.open && !this.stuck ? 1 : 0;
    }
    post() {
      this.at = 0;
      if (!this.worker) return;
      const { buffer } = this.block;
      this.worker.postMessage(buffer, [buffer]);
      this.out++;
      const spare = this.spare.pop();
      this.block = spare ? new Float32Array(spare) : new Float32Array(BLOCK);
    }
    process([input, full], [[left, right]]) {
      const inLeft = input[0];
      const inRight = input[1] ?? inLeft;
      const fullLeft = full?.[0] ?? inLeft;
      const fullRight = full?.[0] ? (full[1] ?? fullLeft) : inRight;
      let peak = 0;
      if (inLeft) for (let i = 0; i < inLeft.length; i++) peak = Math.max(peak, Math.abs(inLeft[i]), Math.abs(inRight[i]));
      if (full?.[0]) for (let i = 0; i < fullLeft.length; i++) peak = Math.max(peak, Math.abs(fullLeft[i]), Math.abs(fullRight[i]));
      const silent = peak < SILENT;
      const to = this.wanted();
      // Nothing sounds, so nothing can click: an alert that comes next is whole wherever it goes.
      if (silent && this.wasSilent && this.back.silent()) this.m = to;
      this.wasSilent = silent;
      this.back.fill(left, right);
      for (let i = 0; i < left.length; i++) {
        this.m = to > this.m ? Math.min(to, this.m + STEP) : Math.max(to, this.m - STEP);
        const l = inLeft ? inLeft[i] : 0;
        const r = inRight ? inRight[i] : 0;
        left[i] = l * (1 - this.m) + left[i] * this.m;
        right[i] = r * (1 - this.m) + right[i] * this.m;
        if (this.m === 0) {
          this.at = 0;
          continue;
        }
        this.block[this.at++] = (fullLeft ? fullLeft[i] : 0) * this.m;
        this.block[this.at++] = (fullRight ? fullRight[i] : 0) * this.m;
        if (this.at === BLOCK) this.post();
      }
      return true;
    }
  },
);
