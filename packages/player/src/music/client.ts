/**
 * The music page's connection to the Core (`/music-feed`): says who it is, hands the player's commands
 * to the engine and sends its reports back.
 *
 * - The connection lost: the music plays on from what has loaded, and the page tries again at once, then
 *   less and less often. Back within AWAY_MS, the engine carries on; longer, it fades out, as nobody
 *   could stop it.
 * - ShowSteward closing on purpose (close code 1001): it fades out now.
 * - Another page has its place: it is silent, and asks now and then whether the place is free.
 * - A newer page build is being served: it reloads once nothing plays (page-reload.ts).
 */
import {
  MUSIC_CLOSE,
  musicServerMessageSchema,
  PROTOCOL_VERSION,
  type MixerPageLink,
  type MusicPageMessage,
  type MusicServerMessage,
  type WebSoundServerMessage,
} from "@showsteward/protocol";
import type { FeedSocket, OpenSocket, TimerHandle, Timers } from "../ports.js";

export const MUSIC_CLIENT = {
  firstRetryMs: 250,
  maxRetryMs: 5_000,
  /** How often a page without a place asks for it. */
  standByMs: 10_000,
  /** How long the music plays on with no connection. */
  awayMs: 30_000,
  /** The Core greets at once; silence means it is not the Core. */
  helloTimeoutMs: 5_000,
} as const;
const GOING_AWAY = 1001;

export interface MusicClientDeps {
  url: string;
  open: OpenSocket;
  timers: Timers;
  client: "stream" | "listen";
  /** Listen only: the key from the page's address. */
  key: string | null;
  /** Made up for this load of the page. */
  page: string;
  onCommand: (message: Extract<MusicServerMessage, { kind: "command" }>["command"]) => void;
  onTone: (id: string, ms: number) => void;
  onOutput: (device: Extract<MusicServerMessage, { kind: "output" }>["device"]) => void;
  /** The web player's sound: take it, or let go of it. */
  onWebSound: (message: WebSoundServerMessage) => void;
  /** The Core is not there. The track plays on for a while; the web player's sound can't. */
  onLost: () => void;
  /** Where this page's sound goes (decision 81). Null as well when another page has its place, or ShowSteward closes. */
  onMixer: (link: MixerPageLink) => void;
  onHello: (pageBuild: string | null) => void;
  /** Stop the music: another page plays it, or ShowSteward has gone. */
  onSilence: () => void;
}

export interface MusicClient {
  start(): void;
  send(message: Exclude<MusicPageMessage, { kind: "ready" }>): void;
  stop(): void;
}

export function createMusicClient(deps: MusicClientDeps): MusicClient {
  const { timers } = deps;
  let socket: FeedSocket | null = null;
  let greeted = false;
  let stopped = false;
  let standBy = false;
  let wait: number = MUSIC_CLIENT.firstRetryMs;
  let retry: TimerHandle | null = null;
  let hello: TimerHandle | null = null;
  let away: TimerHandle | null = null;
  /** Each connection's number: what an old one still says is dropped. */
  let turn = 0;

  const clear = (handle: TimerHandle | null): null => {
    if (handle !== null) timers.clear(handle);
    return null;
  };

  function lost(code: number): void {
    socket = null;
    hello = clear(hello);
    const was = greeted;
    greeted = false;
    if (was) deps.onLost();
    if (stopped) return;
    if (code === MUSIC_CLOSE.replaced || code === MUSIC_CLOSE.taken) {
      standBy = true;
      away = clear(away);
      deps.onMixer(null);
      deps.onSilence();
      retry = timers.set(connect, MUSIC_CLIENT.standByMs);
      return;
    }
    if (code === GOING_AWAY) {
      away = clear(away);
      deps.onMixer(null);
      deps.onSilence();
    } else if (was) {
      away ??= timers.set(() => {
        away = null;
        deps.onSilence();
      }, MUSIC_CLIENT.awayMs);
    }
    retry = timers.set(connect, wait);
    wait = Math.min(wait * 2, MUSIC_CLIENT.maxRetryMs);
  }

  function connect(): void {
    retry = null;
    const mine = ++turn;
    const current = (): boolean => mine === turn && !stopped;
    const opened = deps.open(deps.url, {
      open: () => undefined,
      message(data) {
        if (!current() || typeof data !== "string") return;
        let parsed;
        try {
          parsed = musicServerMessageSchema.safeParse(JSON.parse(data));
        } catch {
          return;
        }
        // Something this build does not know (a newer Core): the rest still works, and the page reloads for the new build.
        if (!parsed.success) return;
        receive(parsed.data);
      },
      close(code) {
        if (current()) lost(code);
      },
    });
    socket = opened;
    hello = timers.set(() => {
      hello = null;
      if (!current() || greeted) return;
      opened.close();
      lost(0);
      turn++; // its own close event, whenever it comes, is about nothing any more
    }, MUSIC_CLIENT.helloTimeoutMs);
  }

  function receive(message: MusicServerMessage): void {
    switch (message.kind) {
      case "hello": {
        hello = clear(hello);
        greeted = true;
        deps.onHello(message.pageBuild);
        const ready: MusicPageMessage = {
          kind: "ready",
          protocolVersion: PROTOCOL_VERSION,
          client: deps.client,
          page: deps.page,
          ...(deps.key === null ? {} : { key: deps.key }),
          ...(standBy ? { standBy } : {}),
        };
        socket?.send(JSON.stringify(ready));
        return;
      }
      case "command":
        // It has its place.
        standBy = false;
        away = clear(away);
        wait = MUSIC_CLIENT.firstRetryMs;
        return deps.onCommand(message.command);
      case "tone":
        return deps.onTone(message.id, message.ms);
      case "output":
        return deps.onOutput(message.device);
      case "live":
      case "live-end":
        return deps.onWebSound(message);
      case "mixer":
        return deps.onMixer(message.link);
    }
  }

  return {
    start: connect,
    send(message) {
      if (!socket || !greeted) return; // the Core asks for the whole picture again when it is back
      socket.send(JSON.stringify(message));
    },
    stop() {
      stopped = true;
      turn++;
      retry = clear(retry);
      hello = clear(hello);
      away = clear(away);
      socket?.close();
      socket = null;
    },
  };
}
