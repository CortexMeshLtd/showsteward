/**
 * The list page of the streamer's sounds on ShowSteward's relay (decision record 66, SP-01): `send` puts
 * up the list (or replaces it), `drop` takes it down. The relay's side and why it works this way are at
 * the top of apps/relay/src/sounds.ts.
 *
 * - The page is the relay's to show only for a channel's own streamer. The first time, the streamer's
 *   Twitch access token is sent to the relay, which asks Twitch whose it is and answers with a key of
 *   the page's own. From then on only that key is sent. The key is kept in the password store, never in
 *   settings or logs. When the relay no longer takes it (another copy claimed the page, or it ran out),
 *   the page is claimed again with the token.
 * - Signed in to another channel: the old channel's page is taken down before the new one goes up.
 * - One request at a time, in the order asked. Lists waiting behind one being sent are joined: only the
 *   newest goes, and everyone who asked gets its outcome. Taking the page down waits for a list on its way, so
 *   that can't land after it, and lists still waiting are never sent.
 * - The relay takes 10 lists a minute from one address (wrangler.jsonc, SOUNDS_SEND_LIMIT). This sends at most 9 in any
 *   minute (PACE): four one after another, then one every 12 seconds. A list held back by that, or that the relay
 *   answers 429 to, isn't sent and hasn't failed: the outcome says how long to wait (`waiting`), and sounds.ts sends
 *   the newest list then. After a 429 nothing is sent until its time is over, however often the sounds are changed
 *   meanwhile. Taking the page down is never held back here.
 * - Keys and tokens go only to the relay: redirects are refused, and the address is ShowSteward's own
 *   relay or a stand-in on this computer, never one from settings (lesson 205).
 * - A request that got no answer says it can't tell what happened (lesson 11).
 */
import { RELAY_URL, soundsPageListSchema, type SoundsPageList } from "@showsteward/protocol";
import type { Logger, SecretStore } from "../ports/index.js";

/** The password store's entry: `{ v: 1, channel, key }`. */
export const SOUNDS_PAGE_SECRET = "sounds.page";

/** `waiting`: too soon. Try again in `ms`; `asked` is whether the relay said so, or this copy didn't ask it. */
export type SoundsPageOutcome = { ok: true } | { ok: false; reason: string; waiting?: { ms: number; asked: boolean } };

/** At most 4 + 60 / 12 = 9 lists in any minute. */
const PACE = { burst: 4, everyMs: 12_000 } as const;
/** How long to wait after a 429 without a time of its own, and the longest wait taken from one. */
const BUSY_MS = 60_000;
const BUSY_MOST_MS = 10 * 60_000;

export interface SoundsPageClientDeps {
  /** "on": ShowSteward's relay. "off": nothing is ever contacted. Or a stand-in's address on this computer. The same as Ko-fi's. */
  relay: "on" | "off" | { fake: string };
  secrets: SecretStore;
  /** So the key never reaches a log or a support bundle. */
  registerSecret(value: string): void;
  /** The streamer's Twitch access token (the broadcaster's). Throws when not signed in. Sent only to claim the page. */
  twitchToken(): Promise<string>;
  logger: Logger;
  fetch?: typeof fetch;
  /** Milliseconds that only go up, for PACE. */
  steady?: () => number;
}

export interface SoundsPageClient {
  /** Puts the list up, or replaces it. */
  send(list: SoundsPageList): Promise<SoundsPageOutcome>;
  /** Takes it down. Also when this copy has no key for it any more: the Twitch sign-in says whose it is. */
  drop(): Promise<SoundsPageOutcome>;
}

const WORDS = {
  off: "ShowSteward's relay can't be used in this copy of ShowSteward, so the list page can't change.",
  notAList: "The list of sounds isn't one the page can show, so it wasn't sent.",
  unread: "ShowSteward couldn't read the list page's key from this computer's password store. Try again.",
  signIn: "Sign in to Twitch, so the relay can tell the list page is your channel's.",
  notYours: "Twitch says your sign-in can't be used for this channel's list page. Sign in to Twitch again.",
  notSetUp: "ShowSteward's relay can't take lists of sounds yet.",
  twitchDown: "The relay couldn't reach Twitch to check your sign-in. Try again later.",
  noAnswer: "ShowSteward couldn't reach its relay, so it can't tell whether your list page changed. Check your internet connection.",
  busy: "The relay has had too many requests from your internet connection. Try again in a minute.",
  server: "ShowSteward's relay isn't working just now. Try again in a few minutes.",
} as const;

const CALL_TIMEOUT_MS = 10_000;
/** The relay's answer to a claim is about 60 bytes. */
const MAX_ANSWER_BYTES = 1024;
const CHANNEL = /^[a-z0-9_]{1,25}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;

interface Saved {
  channel: string;
  key: string;
}

type Answer = { status: number; body: string; retryAfter: string | null } | "no-answer";

const fail = (reason: string): SoundsPageOutcome => ({ ok: false, reason });
const OK: SoundsPageOutcome = { ok: true };

/** How long a 429 says to wait. */
function busyFor(retryAfter: string | null): number {
  const seconds = Number(retryAfter);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(BUSY_MOST_MS, Math.ceil(seconds * 1000)) : BUSY_MS;
}

/** What an answer other than the one hoped for means for the streamer. */
function failureOf(answer: Answer): SoundsPageOutcome {
  if (answer === "no-answer") return fail(WORDS.noAnswer);
  if (answer.status === 429) return { ok: false, reason: WORDS.busy, waiting: { ms: busyFor(answer.retryAfter), asked: true } };
  if (answer.status === 403) return fail(WORDS.notYours);
  if (answer.status === 502) return fail(WORDS.twitchDown);
  if (answer.status === 503 && answer.body.startsWith("Lists of sounds")) return fail(WORDS.notSetUp);
  return fail(WORDS.server);
}

type Job =
  | { kind: "send"; list: SoundsPageList; waiters: ((outcome: SoundsPageOutcome) => void)[] }
  | { kind: "drop"; waiters: ((outcome: SoundsPageOutcome) => void)[] };

export function createSoundsPageClient(deps: SoundsPageClientDeps): SoundsPageClient {
  const log = deps.logger.child("sounds-page");
  const base = deps.relay === "off" ? null : deps.relay === "on" ? RELAY_URL : deps.relay.fake;
  const doFetch = deps.fetch ?? fetch;

  async function call(method: "PUT" | "DELETE", authorization: string, body?: string): Promise<Answer> {
    if (base === null) return "no-answer";
    try {
      const response = await doFetch(`${base}/v1/sounds`, {
        method,
        headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body }),
        redirect: "error",
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      const text = await response.text();
      if (response.status === 429) heldUntil = steady() + busyFor(response.headers.get("retry-after"));
      return { status: response.status, body: text.length > MAX_ANSWER_BYTES ? "" : text, retryAfter: response.headers.get("retry-after") };
    } catch {
      return "no-answer";
    }
  }
  const withKey = (saved: Saved): string => `Bearer ${saved.channel}.${saved.key}`;

  const steady = deps.steady ?? ((): number => performance.now());
  /** The relay said too many: no list is sent before then. */
  let heldUntil = 0;
  let left: number = PACE.burst;
  let refilledAt = steady();
  /** Counts one request if there is room for it; otherwise how long until there is. */
  function spend(): number {
    const at = steady();
    left = Math.min(PACE.burst, left + Math.max(0, at - refilledAt) / PACE.everyMs);
    refilledAt = at;
    if (left < 1) return Math.ceil((1 - left) * PACE.everyMs);
    left--;
    return 0;
  }

  // ---------------------------------------------------------------- the key

  /** Null when there is none, or what is there is not a key this version knows. Throws when the store can't be read. */
  async function load(): Promise<Saved | null> {
    const entry = await deps.secrets.get(SOUNDS_PAGE_SECRET);
    if (entry === null) return null;
    try {
      const value = JSON.parse(entry) as Record<string, unknown>;
      if (value.v === 1 && typeof value.channel === "string" && CHANNEL.test(value.channel) && typeof value.key === "string" && KEY.test(value.key)) {
        const saved = { channel: value.channel, key: value.key };
        register(saved);
        return saved;
      }
    } catch {
      // Below: a page claimed again replaces it.
    }
    log.warn("the list page's key in the password store isn't one this version knows; the page will be claimed again");
    return null;
  }
  function register(saved: Saved): void {
    deps.registerSecret(saved.key);
    deps.registerSecret(`${saved.channel}.${saved.key}`);
  }
  async function save(saved: Saved): Promise<void> {
    register(saved);
    try {
      await deps.secrets.set(SOUNDS_PAGE_SECRET, JSON.stringify({ v: 1, ...saved }));
    } catch (err) {
      // The page is up all the same; the next send claims it again.
      log.warn("couldn't keep the list page's key in the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
  }
  async function forget(): Promise<void> {
    try {
      await deps.secrets.delete(SOUNDS_PAGE_SECRET);
    } catch (err) {
      // A key that no longer opens anything is refused, and the page is claimed again.
      log.warn("couldn't remove the list page's key from the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
  }

  async function token(): Promise<string | null> {
    try {
      return await deps.twitchToken();
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- the work

  /** Takes down the page the key is for. Ok also when the key no longer opens it: then it isn't this copy's to take down. */
  async function dropWithKey(saved: Saved): Promise<SoundsPageOutcome | "refused"> {
    const answer = await call("DELETE", withKey(saved));
    if (answer !== "no-answer" && answer.status === 204) return OK;
    if (answer !== "no-answer" && answer.status === 401) return "refused";
    return failureOf(answer);
  }

  async function send(list: SoundsPageList): Promise<SoundsPageOutcome> {
    if (base === null) return fail(WORDS.off);
    if (!soundsPageListSchema.safeParse(list).success) return fail(WORDS.notAList);
    const held = Math.ceil(heldUntil - steady());
    const wait = held > 0 ? held : spend();
    if (wait > 0) return { ok: false, reason: WORDS.busy, waiting: { ms: wait, asked: false } };
    let saved: Saved | null;
    try {
      saved = await load();
    } catch {
      return fail(WORDS.unread);
    }
    const body = JSON.stringify(list);

    if (saved && saved.channel !== list.channel) {
      // Signed in to another channel now: the old channel's page goes first, or it would stay up with nobody to change it.
      const gone = await dropWithKey(saved);
      if (gone !== "refused" && !gone.ok) return gone;
      log.info("took down the list page of the channel signed in before");
      await forget();
      saved = null;
    }

    if (saved) {
      const answer = await call("PUT", withKey(saved), body);
      if (answer !== "no-answer" && answer.status === 204) {
        log.info("list page updated", { sounds: list.sounds.length });
        return OK;
      }
      if (answer === "no-answer" || answer.status !== 401) return failureOf(answer);
      log.info("the relay no longer takes this list page's key; claiming the page again");
      await forget();
    }

    const twitch = await token();
    if (twitch === null) return fail(WORDS.signIn);
    const answer = await call("PUT", `Twitch ${twitch}`, body);
    if (answer === "no-answer" || answer.status !== 201) return failureOf(answer);
    let key: unknown;
    try {
      key = (JSON.parse(answer.body) as Record<string, unknown>).key;
    } catch {
      key = null;
    }
    // The page is up, but without a key this copy can't change it: the next send claims it again.
    if (typeof key !== "string" || !KEY.test(key)) return fail(WORDS.server);
    await save({ channel: list.channel, key });
    log.info("list page put up", { sounds: list.sounds.length });
    return OK;
  }

  async function drop(): Promise<SoundsPageOutcome> {
    if (base === null) return fail(WORDS.off);
    let saved: Saved | null;
    try {
      saved = await load();
    } catch {
      return fail(WORDS.unread);
    }
    // Counted, and never held back: a page the streamer takes down goes at once.
    spend();
    if (saved) {
      const gone = await dropWithKey(saved);
      if (gone !== "refused") {
        if (gone.ok) {
          await forget();
          log.info("list page taken down");
        }
        return gone;
      }
    }
    // No key, or one the relay no longer takes: Twitch says whose the page is.
    const twitch = await token();
    if (twitch === null) return fail(WORDS.signIn);
    const answer = await call("DELETE", `Twitch ${twitch}`);
    if (answer === "no-answer" || answer.status !== 204) return failureOf(answer);
    if (saved) await forget();
    log.info("list page taken down");
    return OK;
  }

  // ---------------------------------------------------------------- one at a time

  const jobs: Job[] = [];
  let running = false;

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      let outcome: SoundsPageOutcome;
      try {
        outcome = job.kind === "send" ? await send(job.list) : await drop();
      } catch (err) {
        log.warn("the list page couldn't be changed", { reason: err instanceof Error ? err.message : "unknown" });
        outcome = fail(WORDS.server);
      }
      for (const waiter of job.waiters) waiter(outcome);
    }
    running = false;
  }

  return {
    send(list) {
      return new Promise((resolve) => {
        const last = jobs.at(-1);
        if (last?.kind === "send") {
          last.list = list;
          last.waiters.push(resolve);
        } else jobs.push({ kind: "send", list, waiters: [resolve] });
        void pump();
      });
    },
    drop() {
      return new Promise((resolve) => {
        jobs.push({ kind: "drop", waiters: [...jobs.splice(0).flatMap((job) => job.waiters), resolve] });
        void pump();
      });
    },
  };
}
