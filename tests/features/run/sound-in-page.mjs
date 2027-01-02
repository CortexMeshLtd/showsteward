/* eslint-disable no-undef -- run in the browser, not in Node */
/**
 * Run in the real music page before its own code, for the scenarios about the sound itself (sound-page.ts). Everything between the
 * file and the ear is the page's: its volumes, fades, levelling, its cushion. Made up here:
 * - its time, which only `heard.move` moves, a hundredth of a second at a go, with the sound of that hundredth made in it: its
 *   AudioContext is an offline one, stopped after each. Nothing goes to this computer's sound;
 * - its <audio>: the file is really fetched, and then a tone is heard, a pitch for each song. A second, high and faint, grows
 *   louder towards the song's end: that says which place in the song is heard, however late or quiet;
 * - its connection, which the test has the other end of.
 */
export function soundInPage({ now: start, ...given }) {
  let { songs, slow, refuses } = given;
  /** A hundredth of a second is 256 samples. Every pitch goes round a whole number of times in it, so none leaks into another. */
  const [RATE, SLICE, SLICE_MS] = [25_600, 256, 10];
  const LONGEST_SEC = 400;
  /** The faint tone: this much of the first at the song's beginning, and this much more at its end. */
  const [HIGH, MORE] = [0.02, 0.08];
  /** What the browser takes from play() to the first sample, and the silence it hands over after a file's last, for a captured element (measured: quiet-source.ts). */
  const [WAKES, RINGS] = [8, 8];
  const RATE_OF_FILE = 44_100;
  /** Under a half of one in a hundred: nobody hears it. */
  const NOTHING = 0.005;
  /** Neither does anybody hear a sample as low as this. A tone is that low for one at a time, as it goes from up to down. */
  const SILENT = 0.001;

  // ---------------------------------------------------------------- time

  let now = start;
  const timers = new Map();
  let timerId = 0;
  const every =
    (again) =>
    (run, ms = 0, ...args) => {
      timers.set(++timerId, { at: now + Math.max(1, ms), ms: Math.max(1, ms), again, run: () => run(...args) });
      return timerId;
    };
  globalThis.setTimeout = every(false);
  globalThis.setInterval = every(true);
  globalThis.clearTimeout = globalThis.clearInterval = (id) => void timers.delete(id);
  Date.now = () => now;
  performance.now = () => now - start;
  function runTimers(until) {
    for (;;) {
      let due = null;
      for (const [id, timer] of timers) if (timer.at <= until && (!due || timer.at < due.at)) due = { id, ...timer };
      if (!due) break;
      now = Math.max(now, due.at);
      if (due.again) timers.get(due.id).at += due.ms;
      else timers.delete(due.id);
      due.run();
    }
    now = until;
  }
  const { port1, port2 } = new MessageChannel();
  const turns = [];
  port1.onmessage = () => turns.shift()?.();
  /** What the audio thread or a stream has said has been heard. */
  const turn = () => new Promise((go) => (turns.push(go), port2.postMessage(null)));

  // ---------------------------------------------------------------- what is on its way

  let busy = 0;
  const during =
    (work) =>
    (...args) => {
      busy++;
      return work(...args).finally(() => busy--);
    };
  globalThis.fetch = during(fetch.bind(globalThis));
  const { addModule } = AudioWorklet.prototype;
  AudioWorklet.prototype.addModule = function (address) {
    return during(async () => {
      // Fetched here: what the audio thread asks for itself goes past Playwright, to an address that isn't there.
      const code = await (await fetch(address)).blob();
      return addModule.call(this, URL.createObjectURL(code));
    })();
  };

  // ---------------------------------------------------------------- the sound it makes

  let context = null;
  let render = () => Promise.resolve();
  let ear = null;
  const { connect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (to, ...more) {
    if (to instanceof AudioDestinationNode) connect.call(this, ear);
    return connect.call(this, to, ...more);
  };
  globalThis.AudioContext = function () {
    context = new OfflineAudioContext({ numberOfChannels: 1, length: RATE * LONGEST_SEC, sampleRate: RATE });
    const made = context;
    const go = made.resume.bind(made);
    ear = made.createAnalyser();
    ear.fftSize = SLICE;
    let at = 0;
    const standing = made.suspend(0);
    void made.startRendering();
    render = async () => {
      await standing;
      const stops = made.suspend((at += SLICE) / RATE);
      await go();
      await stops;
    };
    Object.defineProperty(made, "state", { get: () => "running" });
    made.resume = () => Promise.resolve();
    made.createMediaElementSource = (element) => element.plainSource();
    return made;
  };
  /** One time round of a tone, to be played over and over. */
  const tone = (hz) => {
    const once = context.createBuffer(1, SLICE, RATE);
    once.getChannelData(0).forEach((_, i, all) => (all[i] = Math.sin((2 * Math.PI * hz * i) / RATE)));
    const plays = context.createBufferSource();
    plays.buffer = once;
    plays.loop = true;
    return plays;
  };

  // ---------------------------------------------------------------- its players

  /** The title of the song at each address, as the page was told it. */
  const titles = new Map();
  const players = [];
  class Player extends EventTarget {
    paused = true;
    muted = false;
    readyState = 0;
    error = null;
    preload = "";
    address = "";
    song = null;
    from = 0;
    /** The sound's own time at which it was at `from`. */
    at = 0;
    loads = 0;
    plain = null;
    /** It moves on: a player told to play before it has loaded waits for that. */
    going = false;
    sounding = [];
    stream = null;
    /** Hundredths of a second until it says it has ended, once it has. */
    ending = null;

    get src() {
      return this.address;
    }
    set src(url) {
      this.address = new URL(url, location.href).href;
      void this.load();
    }
    get duration() {
      return this.readyState > 0 ? this.song.seconds : NaN;
    }
    get seekable() {
      return { length: this.readyState > 0 ? 1 : 0, start: () => 0, end: () => this.song.seconds };
    }
    get currentTime() {
      return !this.going ? this.from : Math.min(this.song.seconds, this.from + Math.max(0, context.currentTime - this.at));
    }
    set currentTime(to) {
      this.dispatchEvent(new Event("seeking"));
      const { going } = this;
      this.stop();
      this.from = to;
      if (going) this.go();
    }
    removeAttribute() {
      this.address = "";
    }
    async load() {
      const mine = ++this.loads;
      this.stop();
      this.paused = true;
      this.readyState = this.from = 0;
      if (this.address === "") return;
      const title = titles.get(this.address);
      const song = songs[title];
      busy++;
      const came = await fetch(this.address, { headers: { Range: "bytes=0-" } }).then(
        async (answer) => answer.ok && (await answer.arrayBuffer()).byteLength > 0,
        () => false,
      );
      busy--;
      if (slow[title] !== undefined) await new Promise((done) => setTimeout(done, slow[title]));
      if (mine !== this.loads) return;
      if (!came || refuses.includes(title)) {
        this.error = { code: 4, message: "It can't be played" };
        return void this.dispatchEvent(new Event("error"));
      }
      this.song = { ...song, title };
      this.readyState = 4;
      if (this.stream) this.stream.next();
      this.dispatchEvent(new Event("loadedmetadata"));
      this.dispatchEvent(new Event("canplay"));
      if (!this.paused && !this.going) this.go();
    }
    play() {
      if (this.paused) {
        const ready = this.readyState > 0;
        if (ready && this.from >= this.song.seconds) this.from = 0;
        this.paused = false;
        this.dispatchEvent(new Event("play"));
        if (ready) this.go();
      }
      return Promise.resolve();
    }
    pause() {
      if (this.paused) return;
      this.from = this.currentTime;
      this.stop();
      this.paused = true;
    }
    stop() {
      for (const one of this.sounding.splice(0)) one.disconnect();
      this.ending = null;
      this.going = false;
    }
    go() {
      this.going = true;
      this.at = context.currentTime + (this.stream ? (WAKES * SLICE_MS) / 1_000 : 0);
      if (!this.plain) return;
      const { hz, seconds, level } = this.song;
      const [low, high, much, little] = [tone(hz), tone(this.song.high), context.createGain(), context.createGain()];
      const ends = this.at + seconds - this.from;
      much.gain.value = level;
      little.gain.setValueAtTime(level * (HIGH + (MORE * this.from) / seconds), this.at);
      little.gain.linearRampToValueAtTime(level * (HIGH + MORE), ends);
      low.connect(much).connect(this.plain);
      high.connect(little).connect(this.plain);
      for (const one of [low, high]) {
        one.start(this.at);
        one.stop(ends);
      }
      this.sounding = [low, high, much, little];
    }
    plainSource() {
      return (this.plain = context.createGain());
    }
    captureStream() {
      this.stream = Object.assign(new EventTarget(), {
        track: null,
        next() {
          this.track = { waiting: [], wants: null, over: false };
          this.dispatchEvent(new Event("addtrack"));
        },
        getAudioTracks() {
          return this.track ? [this.track] : [];
        },
      });
      return this.stream;
    }
    /** What a captured one hands over for the hundredth of a second before now: samples at the file's own rate. */
    hands(silent) {
      const { track } = this.stream;
      if (track.over) return;
      const { hz, high, seconds, level } = this.song;
      const many = (RATE_OF_FILE * SLICE_MS) / 1_000;
      const first = Math.round((this.currentTime - SLICE_MS / 1_000) * RATE_OF_FILE);
      const samples = Float32Array.from({ length: many }, (_, i) => {
        const place = (first + i) / RATE_OF_FILE;
        if (silent || place < 0) return 0;
        return level * (Math.sin(2 * Math.PI * hz * place) + (HIGH + (MORE * place) / seconds) * Math.sin(2 * Math.PI * high * place));
      });
      const piece = { sampleRate: RATE_OF_FILE, numberOfChannels: 2, numberOfFrames: many, copyTo: (to) => to.set(samples), close: () => undefined };
      if (track.wants) track.wants(piece);
      else track.waiting.push(piece);
    }
    /** A hundredth of a second has gone by. */
    async tick() {
      if (!this.going) return;
      const over = context.currentTime >= this.at + this.song.seconds - this.from - 1e-6;
      if (this.stream && context.currentTime > this.at + 1e-6) this.hands(this.ending !== null);
      if (!over) return;
      this.ending ??= this.stream ? RINGS : 0;
      if (this.ending-- > 0) return;
      await turn();
      this.stop();
      this.from = this.song.seconds;
      this.paused = true;
      // The browser gives no more of it after that, until it is loaded again.
      if (this.stream) this.stream.track.over = true;
      this.dispatchEvent(new Event("ended"));
    }
  }
  globalThis.MediaStreamTrackProcessor = class {
    constructor({ track }) {
      this.readable = {
        getReader: () => ({
          read: () =>
            new Promise((give) => {
              const wants = (value) => ((track.wants = null), give({ value }));
              if (track.waiting.length > 0) wants(track.waiting.shift());
              else track.wants = wants;
            }),
          cancel: () => Promise.resolve(),
        }),
      };
    }
  };
  const make = document.createElement.bind(document);
  document.createElement = (tag, ...more) => {
    if (tag !== "audio") return make(tag, ...more);
    const player = new Player();
    players.push(player);
    return player;
  };

  // ---------------------------------------------------------------- its connection

  let said = 0;
  const sockets = new Map();
  const say = (what) => {
    said++;
    void globalThis.musicPageSays(what);
  };
  globalThis.WebSocket = class extends EventTarget {
    constructor(url, key) {
      super();
      this.id = sockets.size + 1;
      sockets.set(this.id, this);
      say({ socket: this.id, opens: url, key: key ?? "" });
    }
    send(text) {
      say({ socket: this.id, text });
    }
    close() {
      say({ socket: this.id, closes: true });
    }
  };

  // ---------------------------------------------------------------- what the test asks of it

  /** How loud a pitch was in the last hundredth of a second, as the highest it reaches. */
  function loud(samples, hz) {
    let [re, im] = [0, 0];
    for (let i = 0; i < SLICE; i++) {
      const angle = (2 * Math.PI * hz * i) / RATE;
      // Less of its two ends: a fade then doesn't spill into the other songs' pitches.
      const much = samples[i] * (1 - Math.cos((2 * Math.PI * i) / SLICE));
      re += much * Math.cos(angle);
      im += much * Math.sin(angle);
    }
    return (2 * Math.hypot(re, im)) / SLICE;
  }
  /** How long it has been silent, in samples. */
  let silent = 0;
  let owed = 0;
  let last = -1;
  globalThis.heard = {
    /** Moves its time on, and gives back what was heard in each hundredth of a second of it. */
    async move(ms) {
      const heard = [];
      const samples = new Float32Array(SLICE);
      const until = now + ms;
      for (owed += ms; owed >= SLICE_MS; owed -= SLICE_MS) {
        runTimers(until - owed + SLICE_MS);
        if (!context) continue;
        await turn();
        await render();
        await turn();
        ear.getFloatTimeDomainData(samples);
        const sounds = [];
        for (const [title, { hz, high, seconds, level }] of Object.entries(songs)) {
          const much = loud(samples, hz) / level;
          if (much < NOTHING) continue;
          const place = ((loud(samples, high) / level / much - HIGH) / MORE) * seconds;
          sounds.push({ title, loud: much, place, players: players.filter((player) => player.going && player.song.title === title).length });
        }
        let [peak, silence] = [0, 0];
        for (const sample of samples) {
          peak = Math.max(peak, Math.abs(sample));
          silent = Math.abs(sample) < SILENT ? silent + 1 : 0;
          silence = Math.max(silence, silent);
        }
        heard.push({ at: now, sounds, peak, silentMs: (silence / RATE) * 1_000 });
        for (const player of players) await player.tick();
        await turn();
      }
      runTimers(until);
      return heard;
    },
    /** Once nothing goes on in it: how much it has said; null while something is on its way. */
    async rest() {
      for (let quiet = 0; quiet < 3; quiet++) await turn();
      const still = said === last && busy === 0;
      last = said;
      return { said, still };
    },
    gives(now, socket, type, data) {
      ({ songs, slow, refuses } = now);
      const { kind, command } = type === "message" ? JSON.parse(data) : {};
      if (kind === "command" && command.type === "load") titles.set(new URL(command.url, location.href).href, command.track.title);
      const event = type === "close" ? new CloseEvent("close", { code: data }) : type === "message" ? new MessageEvent("message", { data }) : new Event(type);
      sockets.get(socket)?.dispatchEvent(event);
    },
    /** What Windows would show as something playing: a player that can be heard by itself. */
    seenByWindows: () => players.some(({ muted }) => !muted) || navigator.mediaSession.metadata !== null || navigator.mediaSession.playbackState !== "none",
  };
}
