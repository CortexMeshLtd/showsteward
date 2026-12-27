/**
 * The web player's sound on its way to the music pages: who gets it, and the messages that connect
 * them (WebRTC on this computer, with no outside server).
 *
 *   window process: webPlayer.links says which pages want it -> webPlayer.linkOffer
 *   this file:      checks the offer (sdp.ts) -> "live" to the page
 *   music page:     "live" with its answer, then "live-state" connected -> this file -> webPlayer.links
 *
 * A page whose output is not allowed now (the site is labelled "Do not stream", "Send music to stream"
 * is off, nothing is open) has no link at all: the window process closes the connection, so the sound is
 * not sent there, rather than sent and turned down. Each try has its own made-up key, so an answer to an old
 * offer is never taken for the new one.
 */
import { randomUUID } from "node:crypto";
import type { WebSoundLinks, WebSoundOutput, WebSoundPageMessage, WebSoundServerMessage } from "@showsteward/protocol";
import type { Logger, Schedule } from "../ports/index.js";
import { cleanAnswer, cleanOffer } from "./sdp.js";

/** Pages at once. Each output has one; a few more for one that reloads before its old self has gone. */
const MAX_RECEIVERS = 6;
/** The wait before a failed connection is tried again: doubled each time, up to the last. */
export const RETRY_MS = { first: 1_000, longest: 30_000 } as const;
/** An offer nobody answers, or an answer that never connects, is tried again. */
export const CONNECT_WITHIN_MS = 12_000;

export interface SoundReceiver {
  /** What the page says about it. */
  say(message: WebSoundPageMessage): void;
  leave(): void;
}

export interface SoundLinks {
  /** A music page is there: it is sent the sound whenever its output may have it, until it leaves. */
  join(output: WebSoundOutput, send: (message: WebSoundServerMessage) => void, id?: string): SoundReceiver;
  /** The window process's offer for a link; null: its end failed. */
  offer(id: string, key: string, sdp: string | null): void;
  /** Who may have it changed. */
  refresh(): void;
  state(): WebSoundLinks;
  /** Sound can arrive there now. */
  connected(output: WebSoundOutput): boolean;
  stop(): void;
}

export interface SoundLinkDeps {
  allowed(output: WebSoundOutput): boolean;
  /** This computer's own network addresses now. */
  ownAddresses(): readonly string[];
  onChange(): void;
  schedule: Schedule;
  logger: Logger;
}

interface Receiver {
  readonly id: string;
  readonly output: WebSoundOutput;
  readonly send: (message: WebSoundServerMessage) => void;
  link: { key: string; offer: string | null; answer: string | null; connected: boolean } | null;
  wait: number;
  cancel: (() => void) | null;
}

export function createSoundLinks(deps: SoundLinkDeps): SoundLinks {
  const receivers = new Map<string, Receiver>();

  const tell = (r: Receiver, message: WebSoundServerMessage): void => {
    try {
      r.send(message);
    } catch (error) {
      deps.logger.warn("A music page could not be told about the web player's sound", { error });
    }
  };
  const clear = (r: Receiver): void => {
    r.cancel?.();
    r.cancel = null;
  };

  function begin(r: Receiver): void {
    clear(r);
    r.link = { key: randomUUID(), offer: null, answer: null, connected: false };
    r.cancel = deps.schedule(() => again(r), CONNECT_WITHIN_MS);
  }

  /** That try is over: the next one after a wait, so two ends that can't meet don't go round and round. */
  function again(r: Receiver): void {
    clear(r);
    if (!r.link) return;
    const was = r.link;
    r.link = null;
    if (was.offer !== null) tell(r, { kind: "live-end" });
    r.cancel = deps.schedule(() => {
      r.cancel = null;
      if (!receivers.has(r.id) || r.link || !deps.allowed(r.output)) return;
      begin(r);
      deps.onChange();
    }, r.wait);
    r.wait = Math.min(r.wait * 2, RETRY_MS.longest);
    deps.onChange();
  }

  function end(r: Receiver): void {
    clear(r);
    r.wait = RETRY_MS.first;
    if (!r.link) return;
    r.link = null;
    tell(r, { kind: "live-end" });
  }

  return {
    join(output, send, id = randomUUID()) {
      const r: Receiver = { id, output, send, link: null, wait: RETRY_MS.first, cancel: null };
      if (receivers.size >= MAX_RECEIVERS) {
        deps.logger.warn("Too many pages asked for the web player's sound", { output });
        return { say: () => undefined, leave: () => undefined };
      }
      receivers.set(r.id, r);
      if (deps.allowed(output)) {
        begin(r);
        deps.onChange();
      }
      return {
        say(message) {
          const link = r.link;
          if (!link || link.key !== message.key) return; // about a try that is over
          if (message.kind === "live") {
            if (link.offer === null || link.answer !== null) return;
            const answer = cleanAnswer(message.sdp);
            if (answer === null) return again(r);
            link.answer = answer;
          } else if (message.state === "lost") {
            return again(r);
          } else {
            if (link.answer === null || link.connected) return;
            link.connected = true;
            r.wait = RETRY_MS.first;
            clear(r);
          }
          deps.onChange();
        },
        leave() {
          if (!receivers.delete(r.id)) return;
          clear(r);
          const had = r.link !== null;
          r.link = null;
          if (had) deps.onChange();
        },
      };
    },

    offer(id, key, sdp) {
      const r = receivers.get(id);
      if (!r?.link || r.link.key !== key) return;
      if (sdp === null) return again(r);
      if (r.link.offer !== null) return;
      const offer = cleanOffer(sdp, deps.ownAddresses());
      if (offer === null) {
        deps.logger.warn("The window's offer of the web player's sound had no address on this computer, so it was dropped");
        return again(r);
      }
      r.link.offer = offer;
      tell(r, { kind: "live", key, sdp: offer });
      deps.onChange();
    },

    refresh() {
      let changed = false;
      for (const r of receivers.values()) {
        const may = deps.allowed(r.output);
        if (may && !r.link && !r.cancel) begin(r);
        else if (!may && (r.link || r.cancel)) end(r);
        else continue;
        changed = true;
      }
      if (changed) deps.onChange();
    },

    state: () => ({
      links: [...receivers.values()].flatMap((r) =>
        r.link ? [{ id: r.id, output: r.output, key: r.link.key, offer: r.link.offer, answer: r.link.answer }] : [],
      ),
    }),
    connected: (output) => [...receivers.values()].some((r) => r.output === output && r.link?.connected === true),
    stop() {
      for (const r of receivers.values()) clear(r);
      receivers.clear();
    },
  };
}
