/**
 * The music channel: the Core's end of `/music-feed`, where the music page connects from OBS ("stream")
 * and from the window process's hidden Listen player ("listen"). It turns each page into a playback
 * client of the player (music/player.ts) and passes its reports on.
 *
 * What keeps it narrow:
 * - Only a page with the page key gets this far (overlay-server/server.ts), so no other program on this PC can take OBS's place, hear
 *   the music's addresses or be told where the mixer takes sound. Of web pages only the server's own are let in, in OBS too.
 * - A page is one of two clients and nothing else: OBS's or the app's. One of each at a time.
 * - The app's own needs this run's key, which only the window process is told, so a music page opened in
 *   a browser cannot take the streamer's headphones away.
 * - OBS's place is never given to a page that is not in OBS while OBS's own is there. Between two pages in
 *   OBS the newer one plays; the other is silent and asks now and then whether the place is free.
 * - It may say only `musicPageMessageSchema`: who it is, reports about the track it was told to play
 *   (the player ignores any other), and answers about a tone, a device or the web player's sound (which
 *   web-player/sound-link.ts checks). Anything else, anything too
 *   big (server.ts) or too often closes it. So the worst a false page can do is skip tracks.
 *
 * Page lifecycle: attach -> hello -> page sends ready -> role, then a load at the live position or idle
 * -> commands one way, reports the other. A page that comes back (same `page` id) takes its own place
 * over at once.
 */
import { randomUUID } from "node:crypto";
import {
  MUSIC_CLOSE,
  MUSIC_PAGE_MAX_INBOUND_BYTES,
  musicPageMessageSchema,
  PROTOCOL_VERSION,
  type MixerPageLink,
  type MusicOutputDevice,
  type MusicPageMessage,
  type MusicServerMessage,
  type WebSoundServerMessage,
} from "@showsteward/protocol";
import type { Music, PlaybackClientKind, PlaybackConnection } from "../music/index.js";
import { PAGE_CLOSE, type MusicFeed, type PageHandle, type PageSocket } from "../overlay-server/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { SoundReceiver } from "../web-player/index.js";

/** The player's ids for its two clients. */
const CLIENT_IDS: Readonly<Record<PlaybackClientKind, string>> = { stream: "obs-music", listen: "app-listen" };
/** More messages than this in a second is not one of our pages: it reports about once a second. */
const MAX_MESSAGES_A_SECOND = 40;
const MAX_BUFFERED_BYTES = 1_000_000;
const READY_TIMEOUT_MS = 10_000;
/** How long after a tone should have ended its page is given up on. */
const TONE_GRACE_MS = 3_000;

export interface MusicChannelDeps {
  player: Pick<Music, "attachClient">;
  /** This run's key for the Listen player's page. */
  listenKey: string;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** The music page build being served; a page running an older one reloads itself. */
  pageBuild?: () => string | null;
  /** The web player's sound (S-M17) goes to the same pages: joined when a page gets its place, left when it loses it. */
  joinWebSound?: (kind: PlaybackClientKind, send: (message: WebSoundServerMessage) => void) => SoundReceiver;
  /** A page came or went, or the Listen player's device changed. */
  onChange: () => void;
}

/** What the Listen player said it plays to. */
export interface ListenOutput {
  /** The device's name; null: the computer's default. */
  readonly name: string | null;
  /** The chosen device is not there, so the computer's default is used. */
  readonly fallback: boolean;
}

export interface MusicChannel extends MusicFeed {
  connected(kind: PlaybackClientKind): boolean;
  /** Plays a soft tone there. "played" once the page says so; "away": no page is connected. */
  tone(kind: PlaybackClientKind, ms: number): Promise<"played" | "failed" | "away">;
  /** The device the Listen player should use; sent to it now and whenever it connects. */
  setOutput(device: MusicOutputDevice | null): void;
  /** Null while no Listen player is connected or it has not said. */
  output(): ListenOutput | null;
}

interface Page {
  readonly socket: PageSocket;
  readonly obs: boolean;
  readonly connectedAt: number;
  ready: { readonly kind: PlaybackClientKind; readonly page: string; connection: PlaybackConnection; web: SoundReceiver | null } | null;
  alive: boolean;
  closing: boolean;
  said: { second: number; count: number };
}

export function createMusicChannel(deps: MusicChannelDeps): MusicChannel {
  const log = deps.logger.child("music-page");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const pages = new Set<Page>();
  const holders = new Map<PlaybackClientKind, Page>();
  const tones = new Map<string, { page: Page; done: (ok: boolean) => void }>();
  let wanted: MusicOutputDevice | null = null;
  let heard: ListenOutput | null = null;
  /** Undefined until the overlay server says: then pages aren't told of a mixer at all. */
  let mixer: MixerPageLink | undefined;

  const build = (): string | null => {
    try {
      return deps.pageBuild?.() ?? null;
    } catch {
      return null;
    }
  };

  function send(page: Page, message: MusicServerMessage): void {
    if (page.closing) return;
    if (page.socket.bufferedAmount > MAX_BUFFERED_BYTES) return drop(page, "too slow: messages were piling up");
    try {
      page.socket.send(JSON.stringify(message));
    } catch {
      drop(page, "send failed");
    }
  }

  /** The page no longer plays for the player. Its socket may still be closing. */
  function release(page: Page): void {
    for (const tone of [...tones.values()]) if (tone.page === page) tone.done(false);
    const ready = page.ready;
    page.ready = null;
    if (!ready) return;
    ready.connection.detach();
    ready.web?.leave();
    if (holders.get(ready.kind) !== page) return;
    holders.delete(ready.kind);
    if (ready.kind === "listen") heard = null;
    log.info("The music page left", { client: ready.kind });
    deps.onChange();
  }

  function drop(page: Page, why: string, close?: { code: number; reason: string }): void {
    if (page.closing) return;
    page.closing = true;
    log.info("Dropped a music page", { client: page.ready?.kind ?? null, why });
    release(page);
    try {
      if (close) page.socket.close(close.code, close.reason);
      else page.socket.terminate();
    } catch {
      page.socket.terminate();
    }
  }

  /** Only to the page in OBS that plays: any other would play other programs' music, which comes back this way, a second time. */
  function sendMixer(page: Page | undefined): void {
    if (page?.obs && mixer !== undefined) send(page, { kind: "mixer", link: mixer });
  }

  const violation = (page: Page, why: string): void => drop(page, why, { code: PAGE_CLOSE.violation, reason: "invalid message" });

  function onReady(page: Page, message: Extract<MusicPageMessage, { kind: "ready" }>): void {
    if (page.ready) return violation(page, "sent ready twice");
    if (message.protocolVersion !== PROTOCOL_VERSION) return violation(page, "protocol version mismatch");
    const kind = message.client;
    if (kind === "listen" && message.key !== deps.listenKey) return violation(page, "not the app's own Listen player");
    const holder = holders.get(kind);
    if (holder && holder.ready?.page !== message.page && (message.standBy === true || (holder.obs && !page.obs))) {
      return drop(page, "another music page is playing", { code: MUSIC_CLOSE.taken, reason: "another page is playing" });
    }
    // The player replaces the old connection itself (same id), so the new page joins before the old one is let go.
    const connection = deps.player.attachClient({ id: CLIENT_IDS[kind], kind, send: (command) => send(page, { kind: "command", command }) });
    if (!pages.has(page) || page.closing) return connection.detach(); // it could not even be sent its first command
    const ready = { kind, page: message.page, connection, web: null as SoundReceiver | null };
    page.ready = ready;
    holders.set(kind, page);
    if (holder) drop(holder, "replaced", { code: MUSIC_CLOSE.replaced, reason: "replaced by a newer page" });
    if (kind === "stream") sendMixer(page);
    ready.web = deps.joinWebSound?.(kind, (about) => send(page, about)) ?? null;
    if (kind === "listen") send(page, { kind: "output", device: wanted });
    log.info("The music page connected", { client: kind, obs: page.obs });
    deps.onChange();
  }

  function onMessage(page: Page, text: string | null): void {
    if (page.closing) return;
    if (text === null || text.length > MUSIC_PAGE_MAX_INBOUND_BYTES) return violation(page, "not a short text message");
    const second = Math.floor(now() / 1000);
    page.said = page.said.second === second ? { second, count: page.said.count + 1 } : { second, count: 1 };
    if (page.said.count > MAX_MESSAGES_A_SECOND) return violation(page, "too many messages");
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return violation(page, "not JSON");
    }
    const parsed = musicPageMessageSchema.safeParse(data);
    if (!parsed.success) return violation(page, "not a message a music page sends");
    const message = parsed.data;
    if (message.kind === "ready") return onReady(page, message);
    if (!page.ready) return violation(page, "ready must come first");
    switch (message.kind) {
      case "report":
        return page.ready.connection.report(message.report);
      case "tone": {
        const tone = tones.get(message.id);
        if (tone?.page === page) tone.done(message.ok);
        return;
      }
      case "output":
        if (page.ready.kind !== "listen") return violation(page, "only the Listen player has a device");
        heard = { name: message.name, fallback: message.fallback };
        return deps.onChange();
      case "live":
      case "live-state":
        return page.ready.web?.say(message);
    }
  }

  return {
    attach(socket, from) {
      const page: Page = { socket, obs: from.obs, connectedAt: now(), ready: null, alive: true, closing: false, said: { second: 0, count: 0 } };
      pages.add(page);
      send(page, { kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: build() });
      const handle: PageHandle = {
        message: (text) => onMessage(page, text),
        pong: () => void (page.alive = true),
        closed: () => {
          pages.delete(page);
          page.closing = true;
          release(page);
        },
      };
      return handle;
    },

    sweep() {
      for (const page of [...pages]) {
        if (page.closing) continue;
        if (!page.ready && now() - page.connectedAt > READY_TIMEOUT_MS) {
          violation(page, "never said who it is");
          continue;
        }
        if (!page.alive) {
          drop(page, "did not answer the heartbeat");
          continue;
        }
        page.alive = false;
        try {
          page.socket.ping();
        } catch {
          drop(page, "ping failed");
        }
      }
    },

    closeAll(code, reason) {
      for (const page of [...pages]) drop(page, reason, { code, reason });
    },

    mixer(link) {
      if (mixer !== undefined && link?.url === mixer?.url) return;
      mixer = link;
      sendMixer(holders.get("stream"));
    },

    connected: (kind) => holders.has(kind),

    tone(kind, ms) {
      const page = holders.get(kind);
      if (!page) return Promise.resolve("away");
      const id = randomUUID();
      return new Promise((resolve) => {
        const cancel = schedule(() => done(false), ms + TONE_GRACE_MS);
        const done = (ok: boolean): void => {
          if (!tones.delete(id)) return;
          cancel();
          resolve(ok ? "played" : "failed");
        };
        tones.set(id, { page, done });
        send(page, { kind: "tone", id, ms });
      });
    },

    setOutput(device) {
      if (JSON.stringify(device) === JSON.stringify(wanted)) return;
      wanted = device;
      const page = holders.get("listen");
      if (page) send(page, { kind: "output", device });
    },

    output: () => heard,
  };
}
