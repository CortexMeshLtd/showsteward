/**
 * The pictures of wishlist gifts (decision 110). The overlay loads nothing from the internet, so ShowSteward fetches the one picture a
 * gift's message names and hands it out from the overlay's own address (`/gift-pictures/<id>`, overlay-server/streams.ts).
 *
 * - Only over https, also after a redirect, and only from an address on the internet: a message can't have this PC look at the
 *   streamer's own network. The connection goes to the very addresses that were judged.
 * - Only what is a picture by its first bytes, whatever the site calls it. No SVG: that is a page.
 * - At most MAX_BYTES, and within WAIT_MS with its redirects: an alert waits no longer, and plays without it.
 * - Kept in memory only, the newest MAX_KEPT. Its id says nothing of where it is from and can't be guessed.
 * - A site that didn't answer isn't asked again for AWAY_MS, or twenty gifts at once would each wait for it.
 */
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import type { StreamSource } from "../overlay-server/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { addressesOf, isAtHome, sendTo, type HostAddress } from "../web-and-programs/index.js";

export const GIFT_PICTURES = {
  waitMs: 3_000,
  maxBytes: 2 * 1024 * 1024,
  maxKept: 20,
  awayMs: 60_000,
  redirects: 3,
} as const;
/** The overlay server's name for them. */
export const GIFT_PICTURES_MOUNT = "gift-pictures";

export interface PictureAnswer {
  status: number;
  /** Where a redirect leads. */
  location: string | null;
  body: AsyncIterable<Uint8Array>;
}
/** Asks one address for a picture. It gives up when `signal` ends. */
export type AskPicture = (url: string, signal: AbortSignal) => Promise<PictureAnswer>;

/** The real one. `look` is the computer's own look-up of a site's addresses, outside tests. */
export const askOnInternet =
  (look: (url: string) => Promise<HostAddress[]> = addressesOf, send: typeof sendTo = sendTo): AskPicture =>
  async (url, signal) => {
    const addresses = await look(url);
    if (addresses.length === 0 || addresses.some(({ address }) => isAtHome(address))) throw new Error("not an address on the internet");
    return send(url, addresses, { method: "GET", headers: [["accept", "image/avif,image/webp,image/png,image/jpeg,image/gif"]], signal });
  };

/** What it is, by how it begins; null for anything that is no picture. */
export function pictureType(bytes: Buffer): string | null {
  const at = (from: number, text: string): boolean => bytes.subarray(from, from + text.length).toString("latin1") === text;
  if (at(0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (at(0, "\xff\xd8\xff")) return "image/jpeg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(4, "ftypavif") || at(4, "ftypavis")) return "image/avif";
  return null;
}

const isHttps = (url: string): boolean => URL.canParse(url) && new URL(url).protocol === "https:";

export interface GiftPictures {
  /** Resolves once the picture is here, or won't be in time. Never throws. */
  fetch(url: string): Promise<void>;
  /** Its path on the overlay's address; "" when it isn't here. */
  pathOf(url: string): string;
  /** What the overlay server answers with. */
  readonly source: StreamSource;
  /** Lets go of what is still on its way. */
  stop(): void;
}
export interface GiftPicturesDeps {
  /** null: none is ever fetched. */
  ask: AskPicture | null;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export function createGiftPictures(deps: GiftPicturesDeps): GiftPictures {
  const log = deps.logger.child("gift-pictures");
  const schedule = deps.schedule ?? systemSchedule;
  const steady = steadyNow(deps.clock);
  /** By the address it is from, the one used last at the end. */
  const kept = new Map<string, { id: string; type: string; bytes: Buffer }>();
  const coming = new Map<string, Promise<void>>();
  const stopping = new Set<AbortController>();
  /** Sites that didn't answer, and until when they aren't asked. */
  const away = new Map<string, number>();
  let stopped = false;

  async function load(from: string, signal: AbortSignal): Promise<{ type: string; bytes: Buffer }> {
    let url = from;
    for (let hops = 0; ; hops++) {
      const { status, location, body } = await deps.ask!(url, signal);
      signal.throwIfAborted();
      if (status >= 300 && status < 400 && location !== null) {
        (body as Partial<Readable>).destroy?.();
        url = new URL(location, url).href;
        if (hops >= GIFT_PICTURES.redirects || !isHttps(url)) throw new Error("it leads somewhere else");
        continue;
      }
      if (status !== 200) {
        (body as Partial<Readable>).destroy?.();
        throw new Error(`it answered ${status}`);
      }
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of body) {
        size += part.length;
        if (size > GIFT_PICTURES.maxBytes) throw new Error("it is too big");
        parts.push(part);
      }
      const bytes = Buffer.concat(parts);
      const type = pictureType(bytes);
      if (type === null) throw new Error("it is no picture");
      return { type, bytes };
    }
  }

  async function get(url: string): Promise<void> {
    const { host } = new URL(url);
    const until = away.get(host);
    if (until !== undefined && steady() < until) return;
    away.delete(host);
    const giveUp = new AbortController();
    stopping.add(giveUp);
    let late = false;
    const cancel = schedule(() => {
      late = true;
      giveUp.abort(new Error("it took too long"));
    }, GIFT_PICTURES.waitMs);
    try {
      // Whatever answers, or never does, the alert waits no longer than that.
      const gone = new Promise<never>((_resolve, reject) => giveUp.signal.addEventListener("abort", () => reject(giveUp.signal.reason as Error)));
      const picture = await Promise.race([load(url, giveUp.signal), gone]);
      kept.set(url, { id: randomBytes(16).toString("hex"), ...picture });
      for (const oldest of [...kept.keys()].slice(0, -GIFT_PICTURES.maxKept)) kept.delete(oldest);
    } catch (err) {
      if (late) away.set(host, steady() + GIFT_PICTURES.awayMs);
      if (!stopped) log.info("a gift's picture was left out", { reason: err instanceof Error ? err.message : "unknown" });
    } finally {
      cancel();
      stopping.delete(giveUp);
    }
  }

  return {
    async fetch(url) {
      if (stopped || deps.ask === null || !isHttps(url)) return;
      const have = kept.get(url);
      if (have) {
        kept.delete(url);
        kept.set(url, have);
        return;
      }
      const work = coming.get(url) ?? get(url).finally(() => coming.delete(url));
      coming.set(url, work);
      await work;
    },
    pathOf(url) {
      const have = kept.get(url);
      return have ? `/${GIFT_PICTURES_MOUNT}/${have.id}` : "";
    },
    source(id) {
      const picture = [...kept.values()].find((one) => one.id === id);
      if (!picture) return Promise.resolve(null);
      const headers = { "Content-Type": picture.type, "Content-Length": String(picture.bytes.length), "Cache-Control": "private, max-age=3600" };
      return Promise.resolve({ status: 200, headers, body: Readable.from([picture.bytes]) });
    },
    stop() {
      stopped = true;
      for (const one of stopping) one.abort(new Error("ShowSteward is closing"));
    },
  };
}
