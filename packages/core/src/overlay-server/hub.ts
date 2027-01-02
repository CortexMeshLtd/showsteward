/**
 * The WebSocket hub: one entry per connected overlay page. Knows nothing about `ws` or HTTP; the
 * server wraps each real socket in a PageSocket, so tests drive the hub with fakes.
 *
 * Page lifecycle: attach -> hello sent -> page sends ready (with its overlay name) -> page gets
 * that overlay's current state, what stays on screen, then events -> page sends status reports. Anything else a page
 * sends closes its connection.
 *
 * Any program on this PC can be a page: publish only what is meant to be shown on stream (the rule is in index.ts). What isn't goes to
 * the pages that said the page key and no others: the mixer's address, and the events in KEYED_EVENTS.
 */
import { randomUUID } from "node:crypto";
import {
  checkProtocolVersion,
  checkSize,
  decodeOverlayPageMessage,
  fail,
  LOOK_PREVIEW_OVERLAY,
  lookChatEvents,
  ok,
  overlayHelloMessage,
  overlayNameSchema,
  overlayPageBuildSchema,
  OVERLAY_MAX_OUTBOUND_BYTES,
  OVERLAY_WIDGET_SOURCE,
  PROTOCOL_VERSION,
  READ_ALOUD_FEED_EVENTS,
  REPLAY_FEED_EVENTS,
  type LookChatLine,
  type MixerPageLink,
  type OverlayServerMessage,
  type OverlayStatusReport,
  type Result,
  type StreamEvent,
} from "@showsteward/protocol";
import type { Clock, Logger } from "../ports/index.js";

/** The parts of a WebSocket the hub uses. */
export interface PageSocket {
  send(data: string): void;
  /** Bytes queued but not yet written to the network. */
  readonly bufferedAmount: number;
  ping(): void;
  close(code: number, reason: string): void;
  /** Drop at once, without a closing handshake. */
  terminate(): void;
}

/** What the server forwards from a socket's events. */
export interface PageHandle {
  /** A text message, or null for a binary one. */
  message(text: string | null): void;
  pong(): void;
  closed(): void;
}

export interface OverlayPageInfo {
  /** Increasing number, unique for this server run. */
  readonly id: number;
  /** The name from the page's ready message, null until then. */
  readonly overlay: string | null;
  readonly ready: boolean;
  /** It is in OBS itself: not the streamer's own browser tab on the overlay's address. */
  readonly obs: boolean;
  /** It said the page key, so its address is one ShowSteward gave out. */
  readonly keyed: boolean;
  readonly connectedAt: string;
  /** The last status report and when it came, null if none yet. */
  readonly lastStatus: (OverlayStatusReport & { readonly at: string }) | null;
}

export interface HubOptions {
  readonly clock: Clock;
  readonly logger: Logger;
  /** A page with more than this queued is dropped instead of being sent more. */
  readonly maxBufferedBytes: number;
  /** A page that has not sent ready this long after connecting is dropped. */
  readonly readyTimeoutMs: number;
  readonly protocolVersion?: number;
  /**
   * The overlay page build being served (OVERLAY_PAGE_BUILD_FILE), read for each new page and sent
   * in its hello, so a page still running older code reloads itself. Null or absent: none is sent.
   */
  readonly pageBuild?: () => string | null;
  /** This run of the Core, sent in every hello. Absent: none is sent. */
  readonly run?: string;
  /** What a page with this name gets after its state when it is ready: what stays on screen now. */
  readonly onReady?: (overlay: string) => readonly StreamEvent[];
  /** Decision 81: where the overlay's pages in OBS send their sound now; null: they play it themselves. Its address holds a key, so it is never logged. */
  readonly mixerLink?: () => MixerPageLink;
  /** One of the overlay's pages is ready, or has gone (`pages()` has it). */
  readonly onPages?: () => void;
  /** Decision 72: what the pages say of the widgets' and alerts' own looks has changed (`pages()` has it). */
  readonly onLooks?: () => void;
}

const saysOfLooks = (status: Pick<OverlayStatusReport, "looks" | "alertLooks"> | null): boolean =>
  status?.looks !== undefined || status?.alertLooks !== undefined;

export interface Hub {
  /** What the page is (OverlayPageInfo). */
  attach(socket: PageSocket, from: Pick<OverlayPageInfo, "obs" | "keyed">): PageHandle;
  /** Replace the state for one overlay name and send it to its ready pages. Ok carries how many got it. */
  publishState(overlay: string, state: unknown): Result<number>;
  /** Send an event to ready pages: those with that overlay name, or all of them. Never the Studio's preview. Ok carries how many got it. */
  publishEvent(event: StreamEvent, overlay?: string): Result<number>;
  /**
   * What the chat boxes on the Studio's preview show (S-O34): the only events its page is ever sent. They are named, not
   * written out, so nothing a viewer said can be among them. `again`: all of them anew, as the box's settings have changed.
   */
  publishPreviewChat(lines: readonly LookChatLine[], again: boolean): void;
  /** `mixerLink` answers something else now: the pages in OBS are sent their state again, with it. */
  mixerChanged(): void;
  /** Heartbeat and ready timeout: drop pages that missed the last ping or never sent ready, then ping the rest. */
  sweep(): void;
  /** The overlay's pages, without the Studio's preview. */
  pages(): OverlayPageInfo[];
  /** The Studio's preview of widgets' looks (decision 72): drawn like the overlay, but no part of it. */
  previews(): OverlayPageInfo[];
  /** Close every page (server stopping). */
  closeAll(code: number, reason: string): void;
}

/** Different problems written to the log in one run: a page that makes up a new one each time must not fill it. */
const MAX_PROBLEMS_LOGGED = 200;

/** They name a file to load by its random id: a clip of the stream, or a viewer's words spoken. Whoever has the id can load the file. */
const KEYED_EVENTS: ReadonlySet<string> = new Set([REPLAY_FEED_EVENTS.play, READ_ALOUD_FEED_EVENTS.play]);

/** The Studio's preview isn't told what happens on stream, and what it says is never taken for the overlay's. */
const isPreview = (page: { readonly overlay: string | null }): boolean => page.overlay === LOOK_PREVIEW_OVERLAY;

/** WebSocket close codes used. */
export const CLOSE = { violation: 1008, unsupportedData: 1003, goingAway: 1001 } as const;

interface Page {
  readonly id: number;
  readonly socket: PageSocket;
  readonly obs: boolean;
  readonly keyed: boolean;
  readonly connectedAt: Date;
  overlay: string | null;
  alive: boolean;
  closing: boolean;
  lastStatus: (OverlayStatusReport & { at: string }) | null;
}

export function createHub(options: HubOptions): Hub {
  const { clock, logger } = options;
  const version = options.protocolVersion ?? PROTOCOL_VERSION;
  const pages = new Map<number, Page>();
  const states = new Map<string, string>(); // overlay name -> serialised state message
  let previewChat: readonly LookChatLine[] = [];
  let nextId = 1;
  /** Each problem a page has reported, once per overlay: it says the same one every half minute, and after every reload. */
  const logged = new Set<string>();

  const logProblems = (page: Page, errors: readonly string[]): void => {
    for (const problem of errors) {
      const key = `${page.overlay}\u0000${problem}`;
      if (logged.has(key) || logged.size >= MAX_PROBLEMS_LOGGED) continue;
      logged.add(key);
      logger.warn("An overlay page reported a problem", { page: page.id, overlay: page.overlay, problem });
    }
  };

  const readPageBuild = (): string | null => {
    try {
      const build = options.pageBuild?.() ?? null;
      return build !== null && overlayPageBuildSchema.safeParse(build).success ? build : null;
    } catch {
      return null;
    }
  };

  const readyEvents = (overlay: string): readonly StreamEvent[] => {
    try {
      return options.onReady?.(overlay) ?? [];
    } catch (err) {
      logger.warn("Could not say what stays on screen", { overlay, error: err instanceof Error ? err.message : String(err) });
      return [];
    }
  };

  const drop = (page: Page, why: string, close?: { code: number; reason: string }) => {
    if (page.closing) return;
    page.closing = true;
    logger.info("Dropped an overlay page", { page: page.id, overlay: page.overlay, why });
    try {
      if (close) page.socket.close(close.code, close.reason);
      else page.socket.terminate();
    } catch {
      page.socket.terminate();
    }
  };

  const deliver = (page: Page, raw: string): boolean => {
    if (page.closing) return false;
    if (page.socket.bufferedAmount > options.maxBufferedBytes) {
      drop(page, "too slow: messages were piling up");
      return false;
    }
    try {
      page.socket.send(raw);
      return true;
    } catch {
      drop(page, "send failed");
      return false;
    }
  };

  const serialise = (message: OverlayServerMessage): Result<string> => {
    let raw: string;
    try {
      raw = JSON.stringify(message);
    } catch {
      return fail("message cannot be turned into JSON");
    }
    const size = checkSize(raw, OVERLAY_MAX_OUTBOUND_BYTES);
    return size.ok ? ok(raw) : size;
  };

  /** Only a page in OBS hears of the mixer: any other, such as a browser's tab, isn't on stream. And only one with the key: the address lets sound in. */
  const mayMix = (page: Page): boolean => page.obs && page.keyed;

  /** An overlay's state as this page gets it. */
  const stateFor = (page: Page, state: string): string => {
    const link = mayMix(page) ? (options.mixerLink?.() ?? null) : null;
    if (link === null) return state;
    const raw = `${state.slice(0, -1)},"mixer":${JSON.stringify(link)}}`;
    // One too big to be read would lose the page its state. Without the link it plays its own sound.
    return checkSize(raw, OVERLAY_MAX_OUTBOUND_BYTES).ok ? raw : state;
  };

  const fanOut = (raw: string, overlay: string | undefined, as: (page: Page) => string = () => raw, to: (page: Page) => boolean = () => true): number => {
    let sent = 0;
    for (const page of [...pages.values()]) {
      if (page.overlay === null || (overlay === undefined ? isPreview(page) : page.overlay !== overlay) || !to(page)) continue;
      if (deliver(page, as(page))) sent++;
    }
    return sent;
  };

  const sendPreviewChat = (to: readonly Page[], before: readonly LookChatLine[], after: readonly LookChatLine[]) => {
    for (const { type, payload } of lookChatEvents(before, after)) {
      const raw = serialise({
        kind: "event",
        event: { id: randomUUID(), type, timestamp: clock.now().getTime(), source: OVERLAY_WIDGET_SOURCE, payload },
      });
      if (raw.ok) for (const page of to) deliver(page, raw.value);
    }
  };

  const checkName = (overlay: string): Result<string> =>
    overlayNameSchema.safeParse(overlay).success ? ok(overlay) : fail(`"${overlay.slice(0, 40)}" is not an overlay name`);

  const onMessage = (page: Page, text: string | null) => {
    if (page.closing) return;
    if (text === null) return drop(page, "sent a binary message", { code: CLOSE.unsupportedData, reason: "text messages only" });
    const decoded = decodeOverlayPageMessage(text);
    if (!decoded.ok) return drop(page, decoded.error, { code: CLOSE.violation, reason: "invalid message" });
    const message = decoded.value;
    if (message.kind === "ready") {
      if (page.overlay !== null) return drop(page, "sent ready twice", { code: CLOSE.violation, reason: "ready sent twice" });
      const versionCheck = checkProtocolVersion(message.protocolVersion, version);
      if (!versionCheck.ok) return drop(page, versionCheck.error, { code: CLOSE.violation, reason: "protocol version mismatch" });
      // Drafts are drawn there: never in OBS, whatever address a source is given.
      if (message.overlay === LOOK_PREVIEW_OVERLAY && page.obs)
        return drop(page, "asked for the Studio's preview in OBS", { code: CLOSE.violation, reason: "not for OBS" });
      page.overlay = message.overlay;
      logger.info("Overlay page ready", { page: page.id, overlay: page.overlay });
      const state = states.get(message.overlay);
      if (state !== undefined) deliver(page, stateFor(page, state));
      if (isPreview(page)) return sendPreviewChat([page], [], previewChat);
      for (const event of readyEvents(message.overlay)) {
        // Left for the next connect rather than piling up until the page is dropped.
        if (page.socket.bufferedAmount > options.maxBufferedBytes / 2) break;
        if (KEYED_EVENTS.has(event.type) && !page.keyed) continue;
        const raw = serialise({ kind: "event", event });
        if (raw.ok) deliver(page, raw.value);
      }
      options.onPages?.();
      return;
    }
    if (page.overlay === null) return drop(page, "sent status before ready", { code: CLOSE.violation, reason: "ready first" });
    const said = saysOfLooks(message) || saysOfLooks(page.lastStatus);
    page.lastStatus = { ...message, at: clock.now().toISOString() };
    if (said) options.onLooks?.();
    if (!isPreview(page)) logProblems(page, message.errors);
  };

  const infoOf = (wanted: (page: Page) => boolean): OverlayPageInfo[] =>
    [...pages.values()]
      .filter((page) => !page.closing && wanted(page))
      .map((page) => ({
        id: page.id,
        overlay: page.overlay,
        ready: page.overlay !== null,
        obs: page.obs,
        keyed: page.keyed,
        connectedAt: page.connectedAt.toISOString(),
        lastStatus: page.lastStatus,
      }));

  return {
    attach(socket, { obs, keyed }) {
      const page: Page = { id: nextId++, socket, obs, keyed, connectedAt: clock.now(), overlay: null, alive: true, closing: false, lastStatus: null };
      pages.set(page.id, page);
      logger.info("Overlay page connected", { page: page.id, obs, keyed });
      deliver(page, JSON.stringify(overlayHelloMessage(version, readPageBuild(), options.run ?? null)));
      return {
        message: (text) => onMessage(page, text),
        pong: () => {
          page.alive = true;
        },
        closed: () => {
          if (!pages.delete(page.id)) return;
          logger.info("Overlay page disconnected", { page: page.id, overlay: page.overlay });
          if (saysOfLooks(page.lastStatus)) options.onLooks?.();
          if (page.overlay !== null && !isPreview(page)) options.onPages?.();
        },
      };
    },

    publishState(overlay, state) {
      const name = checkName(overlay);
      if (!name.ok) return name;
      const raw = serialise({ kind: "state", state });
      if (!raw.ok) {
        logger.warn("Overlay state not sent", { overlay, why: raw.error });
        return raw;
      }
      states.set(overlay, raw.value);
      return ok(fanOut(raw.value, overlay, (page) => stateFor(page, raw.value)));
    },

    publishEvent(event, overlay) {
      if (overlay !== undefined) {
        const name = checkName(overlay);
        if (!name.ok) return name;
        if (overlay === LOOK_PREVIEW_OVERLAY) return fail("the Studio's preview is not told what happens on stream");
      }
      const raw = serialise({ kind: "event", event });
      if (!raw.ok) {
        logger.warn("Overlay event not sent", { type: event.type, why: raw.error });
        return raw;
      }
      return ok(fanOut(raw.value, overlay, undefined, KEYED_EVENTS.has(event.type) ? (page) => page.keyed : undefined));
    },

    publishPreviewChat(lines, again) {
      sendPreviewChat([...pages.values()].filter(isPreview), again ? [] : previewChat, lines);
      previewChat = [...lines];
    },

    mixerChanged() {
      for (const page of [...pages.values()]) {
        const state = page.overlay === null || !mayMix(page) ? undefined : states.get(page.overlay);
        if (state !== undefined) deliver(page, stateFor(page, state));
      }
    },

    sweep() {
      const now = clock.now().getTime();
      for (const page of [...pages.values()]) {
        if (page.closing) continue;
        if (page.overlay === null && now - page.connectedAt.getTime() > options.readyTimeoutMs) {
          drop(page, "never sent ready", { code: CLOSE.violation, reason: "no ready message" });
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

    pages: () => infoOf((page) => !isPreview(page)),
    previews: () => infoOf(isPreview),

    closeAll(code, reason) {
      for (const page of [...pages.values()]) drop(page, reason, { code, reason });
    },
  };
}
