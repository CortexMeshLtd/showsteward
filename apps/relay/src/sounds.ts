/**
 * The list page of a channel's sounds (decision record 66, SP-01 and SP-02): one copy of the list per
 * channel, in an object of its own named after the channel, replaced by each new one.
 *
 *   PUT    /v1/sounds          the list (soundsPageListSchema in @showsteward/protocol/relay). 204, or 201 { key } when the page was claimed.
 *   DELETE /v1/sounds          the list goes at once. 204.
 *   GET    /sounds/<channel>   the page, or "This list isn't available right now" (404). A list is kept by the visitor's
 *                              browser for a day (LIST_KEPT), so each visitor costs about one request a day. An address
 *                              that asks for more than SOUNDS_READ_LIMIT in a minute is told to wait (429) before any
 *                              channel's object is woken; names nobody has count too.
 *
 * Whose page it is. A page goes under a Twitch channel's name on ShowSteward's own site, so only that
 * channel's streamer may put it up. The first time, ShowSteward sends the streamer's Twitch access token
 * (`Authorization: Twitch <token>`); the relay asks Twitch whose it is, keeps nothing of it, and answers
 * with a key of the page's own. From then on that key alone changes the page
 * (`Authorization: Bearer <channel>.<key>`). A new claim with a token for the channel replaces the key,
 * so a lost key is put right by signing in, and a squatter can never hold a channel's name. Only a hash
 * of the key is kept.
 *
 * Twitch gives a login somebody gave up to somebody else after a while, so the page also remembers the
 * Twitch user id it was claimed for, and its key puts lists up for RELAY_LIMITS.pageKeyMs (30 days) only:
 * then it answers 401 and ShowSteward claims the page again, which Twitch lets only the channel's owner
 * of that day do. A claim by another account starts afresh. Taking the page down always works.
 *
 * A list nobody has sent again for RELAY_LIMITS.unusedMs (90 days) is deleted. ShowSteward sends it each
 * time it starts with the page on. One channel's claims and lists are counted for the day (budget.ts); the
 * counts stay when a page is taken down, and go when the day is over.
 */
import { DurableObject } from "cloudflare:workers";
import { RELAY_LIMITS, soundsPageListSchema, TWITCH_LOGIN, type SoundsPageList } from "@showsteward/protocol/relay";
import { counted, dayOf, endOfDay, type Today } from "./budget.js";
import type { Env } from "./env.js";
import { json, readText, text, tooMany, tooManyToday, visitor, wrongReadKey } from "./http.js";
import { hashOf, newKey, sameHash } from "./keys.js";
import { listPage, notAvailablePage, tooManyPage } from "./sounds-page.js";
import { readTwitchToken, twitchLogin } from "./twitch.js";

export const SOUNDS_PAGE_PATH = "/sounds/";
/** 500 names of 25 letters, as JSON, is about 22 KB. */
const LONGEST_LIST = 64 * 1024;
/** ShowSteward claims once, and again each 30 days or when the page is switched off and on. */
const CLAIMS_EACH_DAY = 50;

interface KeptPage {
  keyHash: ArrayBuffer;
  /** The Twitch user id the page was claimed for, and when Twitch last said so. */
  channelId: string;
  provenAt: number;
  list: SoundsPageList;
  /** When the relay last had it, by the relay's clock: "Changed 5 minutes ago". */
  storedAt: number;
}

export class SoundsPage extends DurableObject<Env> {
  /** The clock, and a moment of it as Cloudflare's alarm wants it. Tests move both (testing.ts). */
  protected now(): number {
    return Date.now();
  }
  protected alarmTime(at: number): number {
    return at;
  }

  /** By a streamer Twitch has vouched for: whatever was here goes, whoever's it was, the old key with it. False: too many today. */
  async claim(channelId: string, keyHash: ArrayBuffer, list: SoundsPageList): Promise<boolean> {
    if (!this.count("claims", CLAIMS_EACH_DAY)) return false;
    const now = this.now();
    this.keep({ keyHash, channelId, provenAt: now, list, storedAt: now });
    await this.schedule();
    return true;
  }

  /** "wrong-key" also for no page, and for a key Twitch has not vouched for in RELAY_LIMITS.pageKeyMs. */
  async replace(keyHash: ArrayBuffer, list: SoundsPageList): Promise<"kept" | "wrong-key" | "too-many"> {
    const kept = this.kept();
    if (!sameHash(kept?.keyHash, keyHash) || !kept || this.now() - kept.provenAt >= RELAY_LIMITS.pageKeyMs) return "wrong-key";
    if (!this.count("lists", RELAY_LIMITS.listsEachDay)) return "too-many";
    this.keep({ ...kept, list, storedAt: this.now() });
    await this.schedule();
    return "kept";
  }

  /** False: wrong key, or no page. */
  async drop(keyHash: ArrayBuffer): Promise<boolean> {
    if (!sameHash(this.kept()?.keyHash, keyHash)) return false;
    await this.wipe();
    return true;
  }

  /** By a streamer Twitch has vouched for, with or without the key. */
  async forget(): Promise<void> {
    await this.wipe();
  }

  /** What the page shows, and the relay's clock now. Reading an empty object stores nothing. */
  read(): { list: SoundsPageList; storedAt: number; now: number } | null {
    const kept = this.kept();
    return kept ? { list: kept.list, storedAt: kept.storedAt, now: this.now() } : null;
  }

  override async alarm(): Promise<void> {
    const kept = this.kept();
    if (!kept || this.now() - kept.storedAt >= RELAY_LIMITS.unusedMs) return this.wipe();
    await this.schedule();
  }

  /** One more of `what` today; false when there have been `most`. */
  private count(what: string, most: number): boolean {
    const today = counted(this.today(), this.now(), what, most);
    if (today) this.ctx.storage.kv.put("today", today);
    return today !== null;
  }
  private today(): Today | undefined {
    return this.ctx.storage.kv.get<Today>("today");
  }

  private kept(): KeptPage | undefined {
    return this.ctx.storage.kv.get<KeptPage>("page");
  }
  private keep(kept: KeptPage): void {
    this.ctx.storage.kv.put("page", kept);
  }
  /** An earlier alarm is left alone and works it out again: each one set is a row written. */
  protected async schedule(): Promise<void> {
    const kept = this.kept();
    const today = this.today();
    const due = kept ? kept.storedAt + RELAY_LIMITS.unusedMs : today ? endOfDay(today.day) : null;
    if (due === null) return;
    const set = await this.ctx.storage.getAlarm();
    if (set === null || this.alarmTime(due) < set) await this.ctx.storage.setAlarm(this.alarmTime(due));
  }
  /** Everything goes but the day's counts, or taking the page down and putting it up again would start them afresh. */
  private async wipe(): Promise<void> {
    const today = this.today();
    if (!this.kept() && !today) return;
    if (today?.day === dayOf(this.now())) {
      this.ctx.storage.kv.delete("page");
      return this.schedule();
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

/** `Authorization: Bearer <channel>.<key>`, or null. */
function readPageKey(request: Request): { channel: string; key: string } | null {
  const header = request.headers.get("authorization") ?? "";
  if (!/^bearer /i.test(header)) return null;
  const match = /^([a-z0-9_]{1,25})\.([A-Za-z0-9_-]{43})$/.exec(header.slice(7).trim());
  return match ? { channel: match[1]!, key: match[2]! } : null;
}

const done = (): Response => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

/** The channel Twitch says the token is for, or the answer to give when there is none that will do. */
async function vouchedFor(request: Request, env: Env, token: string): Promise<{ login: string; userId: string } | Response> {
  // Each of these asks Twitch, so they are counted as sign-ins are.
  if (!(await env.SIGN_IN_LIMIT.limit({ key: visitor(request) })).success) return tooMany();
  const checked = await twitchLogin(token, env);
  if (checked === "not-set-up") return text(503, "Lists of sounds can't be put on this relay yet.");
  if (checked === "unreachable") return text(502, "Twitch could not be reached to check the sign-in. Try again later.");
  if (checked === "refused") return text(403, "That Twitch sign-in has ended, or was not made by ShowSteward.");
  return checked;
}

/** Sending or removing with the page's key: a limit of its own, before the channel's object is woken. */
const sendsLeft = async (request: Request, env: Env): Promise<boolean> => (await env.SOUNDS_SEND_LIMIT.limit({ key: visitor(request) })).success;

export async function putSounds(request: Request, env: Env): Promise<Response> {
  const body = await readText(request, LONGEST_LIST);
  if (body === null) return text(413, "That list is too large.");
  const list = readSoundsPageList(body);
  if (!list) return text(400, "That is not a list of sounds.");
  const page = env.SOUNDS.getByName(list.channel);

  const owner = readPageKey(request);
  if (owner) {
    if (!(await sendsLeft(request, env))) return tooMany();
    if (owner.channel !== list.channel) return wrongReadKey();
    const outcome = await page.replace(await hashOf(owner.key), list);
    return outcome === "kept" ? done() : outcome === "too-many" ? tooManyToday() : wrongReadKey();
  }

  const token = readTwitchToken(request);
  if (!token) return wrongReadKey();
  const who = await vouchedFor(request, env, token);
  if (who instanceof Response) return who;
  if (who.login !== list.channel) return text(403, "That Twitch sign-in is for another channel.");
  const key = newKey();
  return (await page.claim(who.userId, await hashOf(key), list)) ? json(201, { key }) : tooManyToday();
}

export async function deleteSounds(request: Request, env: Env): Promise<Response> {
  const owner = readPageKey(request);
  if (owner) {
    if (!(await sendsLeft(request, env))) return tooMany();
    return (await env.SOUNDS.getByName(owner.channel).drop(await hashOf(owner.key))) ? done() : wrongReadKey();
  }

  const token = readTwitchToken(request);
  if (!token) return wrongReadKey();
  const who = await vouchedFor(request, env, token);
  if (who instanceof Response) return who;
  // Twitch says whose it is, so there is nothing to choose: only the signed-in channel's own page goes.
  if (TWITCH_LOGIN.test(who.login)) await env.SOUNDS.getByName(who.login).forget();
  return done();
}

/** Nothing in the address but the channel: no key, nothing about the visitor. */
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
  "x-frame-options": "DENY",
};

/**
 * A list with names: the visitor's own browser keeps it for a day, and nothing in between does (owner, 2026-12-23). Never
 * "off for now", an empty list or "isn't available": those are asked for again, or they would hide the list for a day.
 */
const LIST_KEPT = "private, max-age=86400";

const nonceOf = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

export async function showSounds(request: Request, env: Env, path: string): Promise<Response> {
  const nonce = nonceOf();
  const headers = {
    ...PAGE_HEADERS,
    // Pictures only from Twitch's own picture server: the channel's picture (SOUNDS_PAGE_PICTURE), nothing else.
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src https://static-cdn.jtvnw.net; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
  // Before the name is even read, so guessing names is limited as reading lists is.
  if (!(await env.SOUNDS_READ_LIMIT.limit({ key: visitor(request) })).success)
    return new Response(tooManyPage(nonce), { status: 429, headers: { ...headers, "retry-after": "60" } });
  const channel = decodeName(path.slice(SOUNDS_PAGE_PATH.length).replace(/\/$/, ""));
  const shown = channel === null ? null : await env.SOUNDS.getByName(channel).read();
  if (!shown) return new Response(notAvailablePage(nonce), { status: 404, headers });
  const names = shown.list.on && shown.list.sounds.length > 0;
  return new Response(listPage(shown.list, shown.storedAt, shown.now, nonce), {
    status: 200,
    headers: names ? { ...headers, "cache-control": LIST_KEPT } : headers,
  });
}

/** The channel in an address, in small letters as Twitch keeps it; null when it can't be one. */
function decodeName(part: string): string | null {
  const name = part.toLowerCase();
  return TWITCH_LOGIN.test(name) ? name : null;
}

/** The list, or null when the body is not one. Strict: refused, never cleaned (anything else in it is dropped). */
function readSoundsPageList(body: string): SoundsPageList | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  return soundsPageListSchema.safeParse(sent).data ?? null;
}
