/**
 * Stand-in for tests: the page the music plays in. OBS has one, which viewers hear, and ShowSteward has another for me. It does as the
 * real one is told (packages/player/src/music): it fetches the song, says that it started, where it is and that it ended, and begins
 * the next when the one before it ends. It plays nothing: it keeps what would be heard.
 */
import { musicServerMessageSchema, PROTOCOL_VERSION, type MixerPageLink, type PlaybackCommand } from "@showsteward/protocol";
import WebSocket from "ws";

type Load = Extract<PlaybackCommand, { type: "load" }>;
interface Song {
  seq: number;
  title: string;
  seconds: number;
  /** Where it was, and when that was so. */
  from: number;
  at: number;
  wanted: boolean;
  /** It has been fetched and is heard. */
  sounds: boolean;
  /** Waits for the one before it to end. */
  follows: boolean;
  /** Of one that Plex still converts, which comes bit by bit. */
  player?: Player;
}
/** The real page's own player for one song (packages/player/src/testing/song-player.ts). */
interface Player {
  play(): void;
  pause(): void;
  seek(positionSec: number): void;
  position(): number;
  sounds(): boolean;
  dispose(): void;
}
export type MakePlayer = (
  url: string,
  positionSec: number,
  seconds: number,
  now: () => number,
  events: { ready(): void; failed(detail: string): void; moved(): void },
) => Player;
/** What is heard from a moment on. */
export interface Heard {
  at: number;
  song: string | null;
  /** Where in the song it was then. */
  position: number;
  /** The volume it was told, 0 to 1, and what an alert leaves of it. */
  volume: number;
  loud: number;
}
/** One song giving way to another. `seconds`: how long they fade into each other; 0: the first ended, or was cut. */
export interface Change {
  at: number;
  from: string | null;
  to: string;
  seconds: number;
}

export interface MusicPageStandIn {
  /** Everything heard, oldest first: a new one whenever the song, its place or how loud it is changes. */
  readonly heard: readonly Heard[];
  readonly changes: readonly Change[];
  /** Every command it was told, and when. */
  readonly told: readonly { at: number; command: PlaybackCommand }[];
  /** Tones it was asked to play, in ms. */
  readonly tones: readonly { at: number; ms: number }[];
  /** The sound device it plays through, by name; null: the computer's default. */
  readonly device: string | null;
  /** The connection by which the web player's sound comes here, by its key, or null: heard at the same volume, and lowered as much. */
  readonly live: string | null;
  /** Where in the mixer it sends its sound; null: it plays it itself. */
  readonly mixer: MixerPageLink;
  /** The window process's end is there too, so that sound comes through. */
  liveArrives(key: string): void;
  /** What is heard now, or was at an earlier moment, with its place then. */
  hears(at?: number): Heard;
  /** Songs that won't load here, by title, whatever their file is like. */
  readonly refuses: Set<string>;
  /** Songs whose file takes this many ms to come. */
  readonly slow: Map<string, number>;
  /** The computer's sound devices came or went. */
  devicesChanged(): void;
  close(): void;
}

/** The first bytes of a WAV, FLAC, Ogg or MP3: with others a browser says it can't play it. */
const isMusic = (start: Buffer): boolean => /^(RIFF|fLaC|OggS|ID3|\xff)/.test(start.toString("latin1"));
/** How often the real page says where it is. */
const REPORT_MS = 1_000;

/** An answer as a page's browser gives it: sound only. */
const ANSWER = ["v=0", "o=- 3 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "m=audio 9 UDP/TLS/RTP/SAVPF 111", "c=IN IP4 0.0.0.0", "a=recvonly", ""].join("\r\n");
/** The connection of a real music page that runs in a browser (tests/features/run/sound-page.ts), made here: a test sees it come to rest, and can cut it. */
export function musicSocket(
  url: string,
  key: string,
  told: { open: () => void; message: (text: string) => void; close: (code: number) => void },
): { send(text: string): void; close(): void; cut(): void } {
  const socket = new WebSocket(url, key, { headers: { Origin: `http://${new URL(url).host}` } });
  socket.on("open", told.open);
  socket.on("message", (data: Buffer) => told.message(data.toString()));
  socket.on("close", told.close);
  // Followed by its close, always.
  socket.on("error", () => undefined);
  return { send: (text) => socket.send(text), close: () => socket.close(), cut: () => socket.terminate() };
}

/** What is around the page, and may differ from the usual. */
export interface MusicPageSurroundings {
  refuses: Set<string>;
  slow: Map<string, number>;
  /** Whether this sound device is plugged in: always, when left out. */
  plugged?: (device: string) => boolean;
  /** A tone sounds here, for this long. */
  onTone?: (ms: number) => void;
}

/** `player`: plays the songs that come bit by bit. Without it they are taken for whole. `onHeard`: called whenever what is heard changes. */
export function openMusicPage(
  address: string,
  now: () => number,
  trouble: MusicPageSurroundings = { refuses: new Set<string>(), slow: new Map<string, number>() },
  player?: MakePlayer,
  onHeard: () => void = () => undefined,
): MusicPageStandIn {
  const { host, searchParams } = new URL(address);
  const listenKey = searchParams.get("listen");
  const heard: Heard[] = [{ at: now(), song: null, position: 0, volume: 0, loud: 0 }];
  const changes: Change[] = [];
  const told: { at: number; command: PlaybackCommand }[] = [];
  const tones: { at: number; ms: number }[] = [];
  /** The one it was told to use, and the one it does. */
  let wanted: string | null = null;
  let device: string | null = null;
  let leader = false;
  let volume = 0;
  let ducked = false;
  let sound = { crossfadeSec: 0, duckBy: 0 };
  let song: Song | null = null;
  /** Still heard while the song after it is fetched or waits for its end. */
  let before: Song | null = null;
  let ending: ReturnType<typeof setTimeout> | null = null;
  let saying: ReturnType<typeof setInterval> | null = null;
  let live: { key: string; arrives: boolean } | null = null;
  let mixer: MixerPageLink = null;

  const socket = new WebSocket(`ws://${host}/music-feed`, searchParams.get("key") ?? "", {
    // The one viewers hear is in OBS, whose browser says so.
    headers: { Origin: `http://${host}`, ...(listenKey === null ? { "User-Agent": "Mozilla/5.0 Chrome/127 OBS/33.0.3" } : {}) },
  });
  // Turned away, as with a key of before: its close follows.
  socket.on("error", () => undefined);
  const say = (message: object): void => void (socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message)));
  function useDevice(): void {
    device = wanted !== null && (trouble.plugged?.(wanted) ?? true) ? wanted : null;
    say({ kind: "output", name: device, fallback: wanted !== device });
  }
  const report = (what: object): void => void (leader && say({ kind: "report", report: what }));

  const sounding = (): Song | null => (before?.sounds ? before : song?.sounds ? song : null);
  const place = (of: Song, at = now()): number => Math.min(of.seconds, of.from + (at - of.at) / 1000);
  function note(): void {
    const on = sounding();
    const is = on?.player?.sounds() === false ? null : on;
    const last = heard.at(-1)!;
    const next = { at: now(), song: is?.title ?? null, position: is ? place(is) : 0, volume, loud: volume * (ducked ? 1 - sound.duckBy : 1) };
    const same = last.song === next.song && last.volume === next.volume && last.loud === next.loud;
    if (!same || (is && Math.abs(last.position + (next.at - last.at) / 1000 - next.position) > 0.05)) {
      heard.push(next);
      onHeard();
    }
  }
  function stopTimers(): void {
    if (ending) clearTimeout(ending);
    if (saying) clearInterval(saying);
    ending = saying = null;
  }
  /** The song that is heard now ends by itself when its time is up. */
  function arm(): void {
    stopTimers();
    const is = sounding();
    if (!is) return;
    ending = setTimeout(() => ended(is), Math.max(0, (is.seconds - place(is)) * 1000));
    saying = setInterval(() => song === is && report({ type: "position", seq: is.seq, positionSec: place(is), durationSec: is.seconds }), REPORT_MS);
  }
  function ended(which: Song): void {
    which.sounds = false;
    if (which === before) {
      before = null;
      if (song?.follows && song.wanted) return begin(song, which.title, 0);
    } else report({ type: "ended", seq: which.seq });
    stopTimers();
    note();
  }
  function begin(it: Song, from: string | null, seconds: number): void {
    // Joining it part of the way through: it went on while it was fetched.
    it.from = it.from > 1 ? place(it) : it.from;
    if (it.player) {
      if (Math.abs(it.player.position() - it.from) > 1) it.player.seek(it.from);
      it.player.play();
      it.from = it.player.position();
    }
    it.at = now();
    it.sounds = true;
    it.follows = false;
    before = null;
    if (from !== null) changes.push({ at: now(), from, to: it.title, seconds });
    note();
    arm();
    report({ type: "started", seq: it.seq, positionSec: it.from });
  }
  /** It gets ready to play, and says whether it will. Joined in the middle, it may wait for the rest first. */
  const getsReady = (it: Song, url: URL, make: MakePlayer): Promise<boolean> =>
    new Promise((resolve) => {
      it.player = make(url.href, it.from, it.seconds, now, {
        ready: () => resolve(true),
        failed: () => resolve(false),
        moved() {
          // Its first place is told while it is being made, and matters to nobody.
          if (!it.player || song !== it || !it.sounds) return;
          it.from = it.player.position();
          it.at = now();
          note();
          arm();
        },
      });
    });
  async function load(command: Load): Promise<void> {
    if (song?.seq === command.seq) {
      song.from = command.positionSec;
      song.at = now();
      song.wanted = song.sounds = command.playing;
      note();
      return arm();
    }
    const it: Song = {
      seq: command.seq,
      title: command.track.title,
      seconds: command.track.durationSec || 600,
      from: command.positionSec,
      at: now(),
      wanted: command.playing,
      sounds: false,
      follows: command.follows === true,
    };
    const was = sounding();
    song = it;
    before = command.playing ? was : null;
    if (!command.playing) stopTimers();
    note();
    const wait = trouble.slow.get(it.title);
    // eslint-disable-next-line showsteward/no-real-waiting -- in the scenario's pretend time: how long this song takes to load
    if (wait !== undefined) await new Promise((resolve) => setTimeout(resolve, wait));
    const url = new URL(command.url, `http://${host}`);
    // One of another server's (Plex's) is that server's own affair.
    let whole = true;
    let there =
      url.host !== host ||
      // Asked of this stand-in's own server only, whatever the address said: only the path is the command's.
      (await fetch(new URL(`${url.pathname}${url.search}`, `http://${host}`), { headers: { Range: "bytes=0-3", Origin: `http://${host}` } }).then(
        async (answer) => {
          whole = answer.headers.get("accept-ranges") !== "none";
          // The end of one that isn't whole may be a long while coming.
          const reader = answer.body?.getReader();
          const first = (await reader?.read())?.value as Uint8Array | undefined;
          await reader?.cancel();
          return answer.ok && isMusic(Buffer.from(first ?? []));
        },
        () => false,
      ));
    if (song !== it) return;
    if (there && !whole && player) {
      there = await getsReady(it, url, player);
      if (song !== it) return it.player?.dispose();
    }
    if (!there || trouble.refuses.has(it.title)) {
      report({ type: "error", seq: it.seq, detail: "It would not load" });
      if (!it.follows) before = null;
      note();
      return;
    }
    if (!it.wanted) return;
    if (it.follows && before?.sounds) return;
    begin(it, before?.title ?? null, before?.sounds ? sound.crossfadeSec : 0);
  }

  function obey(command: PlaybackCommand): void {
    told.push({ at: now(), command });
    if ("volume" in command) volume = command.volume;
    if ("ducked" in command) ducked = command.ducked;
    if ("sound" in command) sound = command.sound;
    if (command.type === "role") {
      const took = command.leader && !leader;
      leader = command.leader;
      if (took && song?.sounds) report({ type: "position", seq: song.seq, positionSec: place(song), durationSec: song.seconds });
    } else if (command.type === "load") return void load(command);
    else if (command.type === "idle" && command.reason !== "loading") {
      song = before = null;
      stopTimers();
    } else if (song && "seq" in command && command.seq === song.seq) {
      if (song.player && command.type === "seek") {
        // It goes there when it can, and says where it is until then.
        song.player.seek(command.positionSec);
        return report({ type: "position", seq: song.seq, positionSec: song.player.position(), durationSec: song.seconds });
      }
      if (command.type === "pause") song.player?.pause();
      if (command.type === "play") song.player?.play();
      const resumed = command.type === "play" && !song.sounds;
      song.from = command.positionSec;
      song.at = now();
      if (command.type === "pause") song.wanted = song.sounds = false;
      if (command.type === "play") song.wanted = song.sounds = true;
      if (command.type !== "seek" || song.sounds) before = null;
      note();
      arm();
      if (resumed) report({ type: "started", seq: song.seq, positionSec: song.from });
      return;
    }
    note();
  }

  socket.on("message", (data: Buffer) => {
    const message = musicServerMessageSchema.parse(JSON.parse(data.toString()));
    if (message.kind === "hello")
      say({
        kind: "ready",
        protocolVersion: PROTOCOL_VERSION,
        page: `page-${listenKey === null ? "in-obs" : "of-my-own"}`,
        ...(listenKey === null ? { client: "stream" } : { client: "listen", key: listenKey }),
      });
    if (message.kind === "command") obey(message.command);
    if (message.kind === "output") {
      wanted = message.device?.name ?? null;
      useDevice();
    }
    if (message.kind === "mixer") mixer = message.link;
    if (message.kind === "live") {
      live = { key: message.key, arrives: false };
      say({ kind: "live", key: message.key, sdp: ANSWER });
    }
    if (message.kind === "live-end") {
      live = null;
      onHeard();
    }
    if (message.kind === "tone") {
      tones.push({ at: now(), ms: message.ms });
      trouble.onTone?.(message.ms);
      // No tone is longer than a minute, whatever the message says.
      setTimeout(() => say({ kind: "tone", id: message.id, ok: true }), Math.min(Math.max(0, message.ms), 60_000));
    }
  });
  socket.on("close", () => {
    // ShowSteward or OBS has gone, and the sound with it.
    song?.player?.dispose();
    song = before = live = mixer = null;
    stopTimers();
    note();
    onHeard();
  });

  return {
    heard,
    changes,
    told,
    tones,
    get device() {
      return device;
    },
    get live() {
      return live?.arrives ? live.key : null;
    },
    get mixer() {
      return mixer;
    },
    liveArrives(key) {
      if (live?.key !== key) return;
      live.arrives = true;
      say({ kind: "live-state", key, state: "connected" });
      onHeard();
    },
    hears(at = now()) {
      const then = heard.findLast((one) => one.at <= at) ?? heard[0]!;
      return { ...then, at, position: then.song === null ? 0 : then.position + (at - then.at) / 1000 };
    },
    refuses: trouble.refuses,
    slow: trouble.slow,
    devicesChanged: useDevice,
    close: () => socket.close(),
  };
}
