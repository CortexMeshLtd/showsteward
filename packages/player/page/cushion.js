/**
 * Plays the pieces of sound it is sent, one after another, keeping a moment in hand so that a late piece
 * is never heard (quiet-source.ts says why the browser's own node for this will not do). Runs in the
 * audio thread; copied beside the music page by scripts/build-page.mjs.
 *
 * Messages to it: an array of samples for each channel, or
 * - "clear": what is left is from before a pause or a skip;
 * - "ending": nothing more is on its way but what is in the post. It answers { ends }: the audio clock's
 *   sample at which it runs dry, again each time a late piece moves that;
 * - "stop": the track has been let go. It ends, or the browser would keep it, and its track, as long as the page;
 * - { start }: a cushion made `waiting` begins at that very sample; "go": it begins now.
 * A waiting one says "full" once it holds `prime` samples.
 */
/* global AudioWorkletProcessor, currentFrame, registerProcessor */
registerProcessor(
  "cushion",
  class extends AudioWorkletProcessor {
    constructor({ processorOptions }) {
      super();
      /** In samples. */
      this.cushion = processorOptions.cushion;
      this.prime = processorOptions.prime;
      /** It keeps what it is sent until `start`, so that it follows another track with nothing between. */
      this.waiting = processorOptions.waiting;
      this.start = Infinity;
      this.stopped = false;
      this.clear();
      this.port.onmessage = ({ data }) => {
        if (data === "clear") return this.clear();
        if (data === "ending") {
          this.ending = true;
          this.ends = -1;
          return;
        }
        if (data === "go") return this.go();
        if (data === "stop") {
          this.stopped = true;
          return this.port.close();
        }
        if (data.start !== undefined) {
          this.start = data.start;
          return;
        }
        const wasFull = this.held >= this.prime;
        this.pieces.push(data);
        this.held += data[0].length;
        if (this.waiting) {
          if (!wasFull && this.held >= this.prime) this.port.postMessage("full");
        } else if (this.held >= this.cushion) this.playing = true;
        // Far too much: two sound cards' clocks that differ for hours. It goes back to one cushion.
        while (this.held > this.cushion * 4) this.drop();
      };
    }
    clear() {
      this.pieces = [];
      this.held = 0;
      /** How far into the first piece it is. */
      this.at = 0;
      this.playing = false;
      this.ending = false;
      this.ends = -1;
    }
    go() {
      this.waiting = false;
      this.playing = this.held >= this.cushion;
    }
    drop() {
      this.held -= this.pieces.shift()[0].length - this.at;
      this.at = 0;
    }
    process(_inputs, [out]) {
      if (this.stopped) return false;
      let from = 0;
      if (this.waiting && this.start < currentFrame + out[0].length) {
        from = Math.max(0, this.start - currentFrame);
        this.go();
      }
      for (let i = from; this.playing && i < out[0].length;) {
        const piece = this.pieces[0];
        if (!piece) {
          this.playing = false; // run dry: it waits for a whole cushion again, so there is one gap and not many
          break;
        }
        const many = Math.min(out[0].length - i, piece[0].length - this.at);
        out.forEach((channel, c) => channel.set((piece[c] ?? piece[0]).subarray(this.at, this.at + many), i));
        i += many;
        this.at += many;
        this.held -= many;
        if (this.at === piece[0].length) {
          this.pieces.shift();
          this.at = 0;
        }
      }
      if (this.ending) {
        const ends = currentFrame + out[0].length + this.held;
        // Dry already: that moment has gone, and stays what it was.
        if (this.ends === -1 || (this.held > 0 && ends !== this.ends)) {
          this.ends = ends;
          this.port.postMessage({ ends });
        }
      }
      return true;
    }
  },
);
