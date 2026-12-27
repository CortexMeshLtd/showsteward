/**
 * The web player (S-M17): which addresses its panel may open, and the messages that carry its sound
 * from the window process to ShowSteward's music outputs.
 *
 * The address rules are shared: the Core uses them for "Add a site", the window process for every
 * page, link and redirect in the panel. The sound goes from the window process straight to each music
 * page over WebRTC, on this computer only; the Core passes the set-up messages and decides who gets any.
 */
import { z } from "zod";

// ---------------------------------------------------------------- addresses

/** Node, Electron and browsers all have it; this package is built without any one's types. */
interface ParsedUrl {
  readonly href: string;
  readonly protocol: string;
  readonly origin: string;
  readonly hostname: string;
  readonly username: string;
  readonly password: string;
}
declare const URL: new (address: string) => ParsedUrl;

export type WebPlayerAddress = { ok: true; url: string } | { ok: false; why: string };

export interface WebPlayerAddressOptions {
  /** Tests only: one exact origin ("http://127.0.0.1:4100") the other rules do not apply to. */
  testOrigin?: string | null | undefined;
}

const NOT_AN_ADDRESS = "That isn't a website's address. Copy it from your browser, starting with https://.";
const NOT_HTTPS = "ShowSteward only opens secure sites, so the address has to start with https://.";
const NOT_PUBLIC = "That address is on this computer or your own network. Use a website's own address, starting with https://.";
const WITH_SIGN_IN = "That address has a name or password in it. Leave that out and sign in on the site itself.";

/** Names that only mean something on this computer or network. */
const LOCAL_ENDINGS = ["localhost", "local", "localdomain", "internal", "intranet", "lan", "home", "corp", "private", "arpa", "test", "invalid", "onion"];

/** A name on the public internet: never a number, never a name of this computer or network. */
export function isPublicHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (name.startsWith("[") || /^[\d.]+$/.test(name)) return false;
  const parts = name.split(".");
  if (parts.length < 2 || parts.some((p) => p === "")) return false;
  return !LOCAL_ENDINGS.includes(parts.at(-1)!);
}

/** Whether the panel may open a page at this address, and the address as it will be opened. No music service is refused (decision 84). */
export function webPlayerAddress(address: string, options: WebPlayerAddressOptions = {}): WebPlayerAddress {
  let url: ParsedUrl;
  try {
    url = new URL(address.trim());
  } catch {
    return { ok: false, why: NOT_AN_ADDRESS };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, why: NOT_AN_ADDRESS };
  if (options.testOrigin && url.origin === options.testOrigin) return { ok: true, url: url.href };
  if (!isPublicHost(url.hostname)) return { ok: false, why: NOT_PUBLIC };
  if (url.protocol !== "https:") return { ok: false, why: NOT_HTTPS };
  if (url.username || url.password) return { ok: false, why: WITH_SIGN_IN };
  return { ok: true, url: url.href };
}

/** Whether the page may load something from this address (a script, a picture, a song, a socket). */
export function webPlayerMayLoad(address: string, options: WebPlayerAddressOptions = {}): boolean {
  let url: ParsedUrl;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  // Made by the page itself, from what it already has.
  if (["data:", "blob:", "about:"].includes(url.protocol)) return true;
  if (options.testOrigin && url.origin === options.testOrigin) return true;
  return (url.protocol === "https:" || url.protocol === "wss:") && isPublicHost(url.hostname);
}

/** The small file that takes a preset away (decision record 50): which, and the reason shown. */
export const webPlayerWithdrawnSchema = z.object({
  withdrawn: z.array(z.object({ id: z.string().min(1).max(64), why: z.string().trim().min(1).max(300) })).max(20),
});

// ---------------------------------------------------------------- its sound

/** A session description: how one end of a WebRTC connection says what it can do. */
const sdp = (max: number) => z.string().min(1).max(max).startsWith("v=0");
/** Made up for each try, so a message about an old one is never taken for the new one. */
const linkKey = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const linkId = z.string().min(1).max(64);

export const WEB_SOUND_LIMITS = {
  offer: 4000,
  /** Small, as it comes over the music channel, whose messages are at most 2 KB. */
  answer: 1700,
} as const;

/**
 * Core to a music page, beside its commands: take this sound (answer with "live"), or let go of it.
 * A page has one at most; a new "live" replaces it.
 */
export const webSoundOfferSchema = z.object({ kind: z.literal("live"), key: linkKey, sdp: sdp(WEB_SOUND_LIMITS.offer) });
export const webSoundEndSchema = z.object({ kind: z.literal("live-end") });
export const webSoundServerMessageSchema = z.discriminatedUnion("kind", [webSoundOfferSchema, webSoundEndSchema]);
export type WebSoundServerMessage = z.output<typeof webSoundServerMessageSchema>;

/** A music page to the Core: its answer, and then whether the sound arrives. */
export const webSoundAnswerSchema = z.strictObject({ kind: z.literal("live"), key: linkKey, sdp: sdp(WEB_SOUND_LIMITS.answer) });
export const webSoundStateSchema = z.strictObject({ kind: z.literal("live-state"), key: linkKey, state: z.enum(["connected", "lost"]) });
export const webSoundPageMessageSchema = z.discriminatedUnion("kind", [webSoundAnswerSchema, webSoundStateSchema]);
export type WebSoundPageMessage = z.output<typeof webSoundPageMessageSchema>;

export const webSoundOutputSchema = z.enum(["stream", "listen"]);
export type WebSoundOutput = z.output<typeof webSoundOutputSchema>;

/** One music page that gets the web player's sound now, as the window process needs it. */
export const webSoundLinkSchema = z.object({
  id: linkId,
  output: webSoundOutputSchema,
  key: linkKey,
  offer: sdp(WEB_SOUND_LIMITS.offer).nullable(),
  answer: sdp(WEB_SOUND_LIMITS.offer).nullable(),
});
export type WebSoundLink = z.output<typeof webSoundLinkSchema>;
export const webSoundLinksSchema = z.object({ links: z.array(webSoundLinkSchema).max(8) });
export type WebSoundLinks = z.output<typeof webSoundLinksSchema>;

/** The window process's offer for a link. `sdp` null: the connection failed, so make a new try of it. */
export const webSoundOfferParamsSchema = z.object({ id: linkId, key: linkKey, sdp: sdp(WEB_SOUND_LIMITS.offer).nullable() });
/** A receiver that is not a music page of the overlay server's: it joins, says what a page would say, and leaves. */
export const webSoundReceiverParamsSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("join"), id: linkId, output: webSoundOutputSchema }),
  z.object({ do: z.literal("say"), id: linkId, message: webSoundPageMessageSchema }),
  z.object({ do: z.literal("leave"), id: linkId }),
]);

/** A test's data folder: one inside the computer's temporary folder. With it, no real site is ever asked for anything. */
export function webPlayerInTests(dataRoot: string, tempDir: string): boolean {
  const plain = (p: string): string => `${p.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase()}/`;
  return !plain(dataRoot).includes("/../") && plain(tempDir).length >= 4 && plain(dataRoot).startsWith(plain(tempDir));
}

/**
 * Tests only: the one address the panel may open although it is not a public https site. Taken from
 * SHOWSTEWARD_WEB_PLAYER_TEST_SITE, and only with a data folder inside the computer's temporary
 * folder, so a copy somebody uses never has it. Anything but a plain http://127.0.0.1:<port> is ignored.
 */
export function webPlayerTestOrigin(value: string | undefined, dataRoot: string, tempDir: string): string | null {
  return value && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(value) && webPlayerInTests(dataRoot, tempDir) ? value : null;
}
