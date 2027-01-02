/**
 * Patreon and Fourthwall (S-08-patreon, S-08-fourthwall, decision record 65): what they share. Each is an
 * adapter of its own (patreon.ts, fourthwall.ts) built from this, with the parts only it knows in a
 * SupporterKind.
 *
 * - Sign-in: in the streamer's browser, through ShowSteward's relay, which adds the secret, as Tiltify's
 *   (tiltify.ts). The tokens are in the secret store (service-session.ts).
 * - Then ShowSteward sets itself up, with nothing to paste: an install of its own on the relay, made for
 *   this service, and a webhook on the service, made under the streamer's sign-in and pointed at the
 *   install's link. The key the service signs the webhook with goes to the relay, which checks every
 *   message, keeps only what alerts need, and seals it (protocol relay.ts).
 * - What arrives comes over the relay's feed (relay-client.ts), as Ko-fi's does, and is read by
 *   supporter-messages.ts: payments go to the framework (donations.ts), what else supporters did is
 *   published as an event of its own and noted for "Recent events".
 * - Until ShowSteward's relay is online (RELAY_ONLINE), nothing is offered: the page says so.
 * - Disconnecting removes the webhook from the service, the install from the relay, the sign-in from the
 *   secret store, and the supporters and links from this PC. What can't be removed now is tried again.
 *
 * The install's keys and the key that opens what the relay seals are in one secret store entry; only the
 * account's and the campaign's names and the webhook's id are in settings (supporters.ts).
 */
import {
  DONATION_PROVIDER_WORDS,
  HIDDEN_PATRON,
  PRIVATE_DONOR,
  RELAY_SIGN_INS,
  RELAY_WAITING_WORDS,
  type DonationNeeds,
  type DonationOutcome,
  type DonationStatus,
  type StreamEvent,
  type SupporterProviderId,
  type TiltifySignIn,
} from "@showsteward/protocol";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { donationLogArea, donationsArea } from "./area.js";
import { openBrowserReturn, type BrowserReturn, type Returned } from "./browser-return.js";
import { createRelayApi, createRelayFeed, RelayError, relayFailureOf, type FeedRefusal, type RelayEvent, type RelayKeys } from "./relay-client.js";
import { newPrivateKey, openSealed, publicKeyOf } from "./sealed.js";
import { baseOf, type ServiceMode } from "./service-environment.js";
import type { ServiceFetch } from "./service-http.js";
import type { ReadContext, SupporterOutcome } from "./supporter-messages.js";
import { createServiceSession, sessionFailureOf, type AskOptions, type ServiceSession, type ServiceTokens } from "./service-session.js";
import type { SupporterConnection, Supporters } from "./supporters.js";
import { OFF_STATE, type AdapterState, type DonationAdapter, type DonationSink, type IncomingDonation } from "./types.js";

/** How long the browser may take to come back. */
const SIGN_IN_MS = 10 * 60_000;
/** The password store, or a step of setting up, failed: tried again this often. */
const AGAIN_MS = 60_000;
/** Waits before the relay or the service is asked again to remove what was given up; the last repeats. */
const REMOVE_AGAIN_MS: readonly number[] = [60_000, 10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
const MAX_LEAVING = 5;

/** A question to the service as the streamer. Throws SessionError. */
export type Ask = (path: string, options?: AskOptions) => Promise<unknown>;

/** What only one service knows. */
export interface SupporterKind<P extends SupporterProviderId> {
  provider: P;
  /** The service's own API (Patreon: www.patreon.com; Fourthwall: api.fourthwall.com). */
  api: string;
  /** Sent with every question. */
  headers?: Record<string, string>;
  /** Who signed in, and the campaign or shop, with tokens that are not kept yet. */
  whoIs(askWith: (path: string, query?: Record<string, string>) => Promise<unknown>): Promise<Omit<SupporterConnection, "webhookId">>;
  /** Makes the webhook, pointed at the relay link. `secret`: the key it is signed with; null when the service gives none. */
  makeWebhook(ask: Ask, connection: SupporterConnection, link: string): Promise<{ id: string; secret: string | null }>;
  /** At each start: whether the webhook is still there and sending. "unpaused": it had stopped, and was turned back on. */
  checkWebhook?(ask: Ask, connection: SupporterConnection): Promise<"fine" | "unpaused" | "gone">;
  removeWebhook(ask: Ask, connection: SupporterConnection): Promise<void>;
  /** The tiers' names by id; read once a run, and when an unknown one turns up. */
  tiers(ask: Ask, connection: SupporterConnection): Promise<Map<string, string>>;
  /** A message the relay sealed; null when it is not one of this service's. */
  read(message: unknown, ctx: ReadContext): SupporterOutcome | null;
  /** The tier ids a message names, to know when the names have to be read again. */
  tierIds(message: unknown): string[];
  /** After a start: what the service has that may not have arrived. Each is only listed (decision record 65). */
  catchUp?(ask: Ask, connection: SupporterConnection, since: number, now: number): Promise<IncomingDonation[]>;
}

export interface SupporterServiceDeps {
  settings: Settings;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  supporters: Supporters;
  /** Publishes a supporter event: Activity and rules hear of it. */
  publish(event: StreamEvent, test: boolean): void;
  /** ShowSteward's relay can be used (relayReady: RELAY_ONLINE, or a test's own relay). While false, no sign-in is offered. */
  relayReady: boolean;
  /** "off" (tests, and any Core not told otherwise): nothing is contacted. Or a fake service's address. */
  mode: ServiceMode;
  /** The relay: "on" for RELAY_URL, "off", or a stand-in's address. */
  relay: ServiceMode;
  relayUrl: string;
  /** The streamer's Twitch access token. Throws when not signed in. Sent only to the relay, and only to make an install. */
  twitchToken(): Promise<string>;
  /** The streamer's currency. */
  currency: () => string;
  clock: Clock;
  logger: Logger;
  newId: () => string;
  schedule?: Schedule;
  fetch?: ServiceFetch;
}

export interface SupporterService<P extends SupporterProviderId> extends DonationAdapter<P> {
  signIn(): Promise<TiltifySignIn>;
  cancelSignIn(): void;
  /** The newest payments as they arrived, with the supporter's own name: for telling them apart from the same ones by another way. */
  recent(): readonly { name: string; amount: { value: number; currency: string }; at: number; kind: IncomingDonation["kind"] }[];
}

interface Install extends RelayKeys {
  link: string;
  privateKey: string;
}
interface Saved {
  install: Install | null;
  /** Installs given up that the relay has not removed yet. */
  leaving: RelayKeys[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
function parseKeys(v: unknown): RelayKeys | null {
  if (!isObject(v)) return null;
  const install = text(v.install);
  const readKey = text(v.readKey);
  return install && readKey ? { install, readKey } : null;
}

/** Throws when the entry is not what was saved: not the same as no entry (lesson 6). */
function parseSaved(entry: string): Saved {
  const v: unknown = JSON.parse(entry);
  if (!isObject(v) || v.v !== 1) throw new Error("not an entry this version knows");
  const leaving = (Array.isArray(v.leaving) ? v.leaving : []).map(parseKeys).filter((k) => k !== null);
  const keys = parseKeys(v.install);
  const link = isObject(v.install) ? text(v.install.link) : null;
  const privateKey = isObject(v.install) ? text(v.install.privateKey) : null;
  return { install: keys && link && privateKey ? { ...keys, link, privateKey } : null, leaving };
}

const REFUSED: Readonly<Record<FeedRefusal, (name: string) => string>> = {
  "wrong-key": (name) => `The relay no longer accepts ShowSteward's ${name} connection. Sign in again to set it up afresh.`,
  removed: (name) => `The relay has removed ShowSteward's ${name} connection. Sign in again to set it up afresh.`,
  replaced: (name) => `Another copy of ShowSteward is collecting from ${name} now. To have it here, close it, then choose Connect again.`,
  "too-new": (name) => `ShowSteward needs an update before it can collect from ${name} again. The relay keeps what arrives for up to 72 hours.`,
};
const REFUSED_NEEDS: Readonly<Record<FeedRefusal, DonationNeeds>> = {
  "wrong-key": "sign-in",
  removed: "sign-in",
  replaced: "connect-again",
  "too-new": "update",
};

const wordsFor = (name: string) => ({
  notOnline: RELAY_WAITING_WORDS,
  off: `${name} can't be used in this copy of ShowSteward.`,
  noDoor: "ShowSteward couldn't get ready for your browser to come back to it. Try again, or restart your computer.",
  late: `The ${name} sign-in wasn't finished in time. Try again.`,
  declined: `The sign-in was stopped on ${name}. Try again if you want to connect it.`,
  replaced: "That sign-in was stopped. Try again from ShowSteward.",
  notFinished: `ShowSteward couldn't finish the ${name} sign-in. Check your internet connection, then try again.`,
  refused: `${name} didn't accept that sign-in. Try again.`,
  nobody: `${name} didn't say whose account that is. Wait a minute, then try again.`,
  notSaved: "ShowSteward couldn't save the sign-in in your computer's password store, so it wasn't kept. Try again.",
  signInAgain: `${name} ended ShowSteward's sign-in. Sign in again so ShowSteward can look after its connection. What already arrives still does.`,
  signInEnded: `${name} ended ShowSteward's sign-in, and nothing more arrives. Sign in again to carry on.`,
  disconnectedThere: `${name} says ShowSteward was disconnected from your account there, so nothing more arrives. Sign in again to carry on.`,
  unreadable: `ShowSteward couldn't read the saved ${name} connection from your computer's password store. It keeps trying.`,
  relayAway: `ShowSteward can't reach its relay just now. The relay keeps what ${name} sends for up to 72 hours, so it arrives, with its alerts, when it reconnects.`,
  settingUp: (why: string) => `ShowSteward couldn't finish setting up ${name}: ${why} It tries again by itself.`,
  relayDown: "its relay didn't answer.",
  noTwitch: "its relay needs you to be signed in to Twitch.",
  busyToday: "it has been set up too many times today.",
  serviceDown: `${name} didn't answer.`,
  notAllowed: `${name} didn't allow it. Sign in again and allow everything ShowSteward asks for.`,
  notForgotten: `${name} is disconnected, but ShowSteward couldn't remove the saved sign-in from your computer's password store. Disconnect it once more.`,
});

export function createSupporterService<P extends SupporterProviderId>(kind: SupporterKind<P>, deps: SupporterServiceDeps): SupporterService<P> {
  const provider = kind.provider;
  const name = DONATION_PROVIDER_WORDS[provider];
  const WORDS = wordsFor(name);
  const log = deps.logger.child(provider);
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const apiBase = baseOf(deps.mode, kind.api);
  const relay = baseOf(deps.relay, deps.relayUrl);
  const doFetch: ServiceFetch = deps.fetch ?? ((url, init) => fetch(url, init));
  const session: ServiceSession | null =
    apiBase === null || relay === null
      ? null
      : createServiceSession({
          id: provider,
          name,
          secrets: deps.secrets,
          registerSecret: deps.registerSecret,
          fetch: doFetch,
          now,
          logger: log,
          apiBase,
          relay,
          ...(kind.headers ? { headers: kind.headers } : {}),
        });
  const api = createRelayApi(deps.relay === "off" || !session ? "off" : deps.relay);
  const timers = new Map<"load" | "setup" | "remove" | "check" | "catch-up", () => void>();
  const later = (which: "load" | "setup" | "remove" | "check" | "catch-up", ms: number, run: () => void): void => {
    timers.get(which)?.();
    timers.set(
      which,
      schedule(() => {
        timers.delete(which);
        run();
      }, ms),
    );
  };

  let sink: DonationSink | null = null;
  let unsubscribe: (() => void) | null = null;
  let saved: Saved = { install: null, leaving: [] };
  let unread = false;
  let signIn: { door: BrowserReturn; cancelTimer: () => void } | null = null;
  let signInRun = 0;
  let signInStop = new AbortController();
  let signInProblem: string | null = null;
  /** Making the install or the webhook failed: why, in words. */
  let setupProblem: string | null = null;
  let settingUp = false;
  /** Fourthwall said ShowSteward was disconnected there. */
  let cutOff = false;
  let unpausedAt: number | null = null;
  let stopping = new AbortController();
  let removeFailures = 0;
  let tiers = new Map<string, string>();
  let tiersAt = -Infinity;
  const recent: { name: string; amount: { value: number; currency: string }; at: number; kind: IncomingDonation["kind"] }[] = [];

  const connection = (): SupporterConnection | null => deps.supporters.connection(provider);
  const choices = () => deps.settings.get(donationsArea).services[provider];
  const changed = (): void => sink?.changed();
  const ask: Ask = (path, options = {}) => {
    if (!session) return Promise.reject(new Error("off"));
    return session.ask(path, options, stopping.signal);
  };

  const feed = createRelayFeed({
    url: api.feedUrl,
    onEvent,
    onMissed(count) {
      log.warn("the relay dropped messages before they could be collected", { count });
      sink?.missed?.(count);
    },
    // The relay checks the service's signature: there is no sender to learn.
    onTurnedAway: (count) => log.warn("the relay turned away messages that weren't signed by the service", { count }),
    sender: () => null,
    onChange: changed,
    clock: deps.clock,
    schedule,
    logger: log,
  });

  // ---------------------------------------------------------------- the secret store

  const SECRET = `donations.${provider}`;
  function register(value: Saved): void {
    for (const keys of [value.install, ...value.leaving]) {
      if (!keys) continue;
      deps.registerSecret(keys.install);
      deps.registerSecret(keys.readKey);
    }
    if (!value.install) return;
    deps.registerSecret(value.install.link);
    deps.registerSecret(value.install.link.slice(value.install.link.indexOf("/k/") + 3));
    deps.registerSecret(value.install.privateKey);
  }
  let writing: Promise<unknown> = Promise.resolve();
  function save(): Promise<void> {
    const write = async (): Promise<void> => {
      register(saved);
      if (!saved.install && saved.leaving.length === 0) return deps.secrets.delete(SECRET);
      const entry = JSON.stringify({ v: 1, ...saved });
      deps.registerSecret(entry);
      await deps.secrets.set(SECRET, entry);
    };
    const next = writing.then(write, write);
    writing = next.catch(() => undefined);
    return next;
  }

  async function load(): Promise<boolean> {
    try {
      const entry = await deps.secrets.get(SECRET);
      if (entry !== null) {
        deps.registerSecret(entry);
        saved = parseSaved(entry);
        register(saved);
      }
      unread = false;
      return true;
    } catch {
      unread = true;
      log.warn("the saved connection could not be read; trying again");
      later("load", AGAIN_MS, () => void begin());
      return false;
    }
  }

  // ---------------------------------------------------------------- what arrives

  /** A supporter's name as alerts, Activity and chat show it. */
  const shown = (real: string | null): string => (choices().hideNames ? PRIVATE_DONOR : real === null || real.trim() === "" ? HIDDEN_PATRON : real);

  async function onEvent({ sealed, receivedAt, at }: RelayEvent): Promise<void> {
    const install = saved.install;
    if (!install || !sink) throw new Error("stopped");
    const body = openSealed(install.install, install.privateKey, sealed);
    if (body === null) {
      log.warn("a message could not be opened with the key there is");
      sink.missed?.(1);
      return;
    }
    // A tier this run hasn't heard of: its name is read first, once.
    if (kind.tierIds(body).some((id) => id !== "" && !tiers.has(id)) && steady() - tiersAt > 60_000) await readTiers();
    const was = (id: string | null): ReturnType<Supporters["get"]> => (id ? deps.supporters.get(provider, id) : null);
    const ctx: ReadContext = {
      at: Math.min(at, now()),
      was: null,
      tierName: (id) => (id ? (tiers.get(id) ?? "") : ""),
      currency: connection()?.currency || deps.currency(),
      shown,
    };
    // Who it is about, to read it against what was last seen of them.
    const first = kind.read(body, ctx);
    if (!first) {
      log.warn("a message this version can't read was left out");
      return;
    }
    const outcome = first.supporter ? (kind.read(body, { ...ctx, was: was(first.supporter.id) }) ?? first) : first;
    await apply(outcome, receivedAt);
  }

  async function apply(outcome: SupporterOutcome, receivedAt: number): Promise<void> {
    if (outcome.supporter) await deps.supporters.heard(provider, outcome.supporter);
    if (outcome.note) await deps.supporters.note(provider, outcome.note);
    if (outcome.payment) {
      const payment = outcome.payment;
      // "Hide supporters' names" is the framework's (donations.ts); a patron who hides who they are is "Anonymous" here.
      const hidden = !choices().hideNames && (payment.donorName === null || payment.donorName.trim() === "") ? HIDDEN_PATRON : null;
      await sink?.receive(hidden === null ? payment : { ...payment, nameHidden: hidden });
      remember(payment);
    }
    if (outcome.event) {
      const { type, payload } = outcome.event;
      deps.publish({ id: deps.newId(), type, timestamp: Math.min(receivedAt, now()), source: provider, payload }, false);
    }
    if (outcome.disconnected) {
      // The feed is left running, so this message is acknowledged like any other: stopped here, the relay would hand
      // it over again once the streamer signs in again, and cut the new sign-in off too. Nothing more arrives anyway.
      cutOff = true;
      log.warn("the service says ShowSteward was disconnected there");
    }
    changed();
  }

  function remember(payment: IncomingDonation): void {
    if (payment.test || payment.amount === null) return;
    recent.unshift({
      name: payment.donorName ?? "",
      amount: { value: payment.amount, currency: payment.currency ?? deps.currency() },
      at: payment.at,
      kind: payment.kind,
    });
    recent.splice(50);
  }

  async function readTiers(): Promise<void> {
    const kept = connection();
    if (!kept || !session || session.ended) return;
    tiersAt = steady();
    try {
      tiers = await kind.tiers(ask, kept);
    } catch (err) {
      log.info("the tiers' names could not be read", { why: sessionFailureOf(err) });
    }
  }

  // ---------------------------------------------------------------- setting up

  /** Makes what is missing: the relay install, the webhook and its key on the relay. Safe to run again. */
  async function setUp(): Promise<void> {
    const kept = connection();
    if (!kept || !session || settingUp) return;
    settingUp = true;
    changed();
    try {
      let made = false;
      if (!saved.install) {
        const privateKey = newPrivateKey();
        let keys: RelayKeys & { link: string };
        try {
          const token = await deps.twitchToken().catch(() => {
            throw new RelayError("no-twitch");
          });
          keys = await api.register(publicKeyOf(privateKey), token, provider);
        } catch (err) {
          const failure = relayFailureOf(err);
          log.warn("the relay install could not be made", { why: failure });
          throw new Error(failure === "no-twitch" ? WORDS.noTwitch : failure === "busy-today" ? WORDS.busyToday : WORDS.relayDown, { cause: err });
        }
        saved = { ...saved, install: { ...keys, privateKey } };
        await save();
        made = true;
      }
      const install = saved.install;
      if (!install) return;
      if (made || kept.webhookId === "") {
        let webhook: { id: string; secret: string | null };
        try {
          webhook = await kind.makeWebhook(ask, kept, install.link);
        } catch (err) {
          const failure = sessionFailureOf(err);
          log.warn("the webhook could not be made", { why: failure });
          throw new Error(failure === "refused" ? WORDS.notAllowed : failure === "signed-out" ? WORDS.signInEnded : WORDS.serviceDown, { cause: err });
        }
        if (webhook.secret !== null) {
          deps.registerSecret(webhook.secret);
          try {
            await api.setWebhookKey(install, webhook.secret);
          } catch (err) {
            log.warn("the relay wasn't given the webhook's key", { why: relayFailureOf(err) });
            // Made again next time, with a key the relay is told of.
            await kind.removeWebhook(ask, { ...kept, webhookId: webhook.id }).catch(() => undefined);
            throw new Error(WORDS.relayDown, { cause: err });
          }
        }
        await deps.supporters.setConnection(provider, { ...kept, webhookId: webhook.id });
      }
      setupProblem = null;
      if (sink) feed.start(install);
      void readTiers();
    } catch (err) {
      setupProblem = WORDS.settingUp(err instanceof Error ? err.message : WORDS.serviceDown);
      later("setup", AGAIN_MS, () => void setUp());
    } finally {
      settingUp = false;
      changed();
    }
  }

  /** At a start, a while after the feed has handed over what it held: is the webhook still there, and what may have been missed. */
  async function check(): Promise<void> {
    const kept = connection();
    if (!kept || !session || session.ended || !saved.install || kept.webhookId === "") return;
    if (kind.checkWebhook) {
      try {
        const found = await kind.checkWebhook(ask, kept);
        if (found === "unpaused") {
          unpausedAt = now();
          await deps.supporters.note(provider, { at: now(), icon: "flag", text: `${name} had stopped sending to ShowSteward, and was told to send again` });
        } else if (found === "gone") {
          await deps.supporters.setConnection(provider, { ...kept, webhookId: "" });
          void setUp();
        }
        changed();
      } catch (err) {
        log.info("the webhook could not be checked", { why: sessionFailureOf(err) });
      }
    }
    if (kind.catchUp && sink) {
      try {
        // Only what came after it was connected, as with every service.
        const since = deps.settings.get(donationLogArea).services[provider].connectedAt ?? now();
        for (const missed of await kind.catchUp(ask, kept, since, now())) {
          await sink.receive(missed);
          remember(missed);
        }
      } catch (err) {
        log.info("what may have been missed could not be read", { why: sessionFailureOf(err) });
      }
    }
  }

  // ---------------------------------------------------------------- giving up an install

  async function removeLeaving(): Promise<void> {
    const left: RelayKeys[] = [];
    for (const keys of saved.leaving) {
      try {
        await api.remove(keys);
      } catch {
        left.push(keys);
      }
    }
    saved = { ...saved, leaving: left.slice(-MAX_LEAVING) };
    await save().catch(() => undefined);
    if (left.length > 0) {
      later("remove", REMOVE_AGAIN_MS[Math.min(removeFailures, REMOVE_AGAIN_MS.length - 1)] ?? 6 * 60 * 60_000, () => void removeLeaving());
      removeFailures++;
    } else removeFailures = 0;
  }

  // ---------------------------------------------------------------- signing in

  function endSignIn(why: string | null): void {
    signInRun++;
    signInStop.abort();
    signInStop = new AbortController();
    signIn?.cancelTimer();
    signIn?.door.close();
    signIn = null;
    signInProblem = why;
  }

  async function startSignIn(): Promise<TiltifySignIn> {
    if (!deps.relayReady) return { ok: false, message: WORDS.notOnline };
    if (!session || relay === null) return { ok: false, message: WORDS.off };
    endSignIn(null);
    const mine = signInRun;
    let door: BrowserReturn;
    try {
      door = await openBrowserReturn({ path: RELAY_SIGN_INS[provider], onReturn: (returned) => finishSignIn(returned, mine) });
    } catch {
      return { ok: false, message: WORDS.noDoor };
    }
    if (mine !== signInRun) {
      door.close();
      return { ok: false, message: WORDS.replaced };
    }
    const cancelTimer = schedule(() => {
      if (mine !== signInRun) return;
      endSignIn(WORDS.late);
      changed();
    }, SIGN_IN_MS);
    signIn = { door, cancelTimer };
    changed();
    return { ok: true, url: `${relay}/oauth/${provider}/start?port=${door.port}&state=${door.state}` };
  }

  async function finishSignIn(returned: Returned, mine: number): Promise<{ title: string; text: string }> {
    const didNot = (why: string): { title: string; text: string } => {
      if (mine === signInRun) {
        endSignIn(why);
        changed();
      }
      return { title: `You're not signed in to ${name}`, text: why };
    };
    if (mine !== signInRun || !session) return didNot(WORDS.replaced);
    if (!returned) return didNot(WORDS.declined);
    signIn?.cancelTimer();
    const { signal } = signInStop;
    let next: ServiceTokens | null;
    let found: Omit<SupporterConnection, "webhookId">;
    try {
      next = await session.trade(returned.code, signal);
      if (!next) return didNot(WORDS.refused);
      const tokens = next;
      found = await kind.whoIs((path, query = {}) => session.askWith(tokens, path, query, signal));
    } catch {
      return didNot(mine === signInRun ? WORDS.notFinished : WORDS.replaced);
    }
    if (mine !== signInRun) return didNot(WORDS.replaced);
    if (found.account.id === "") return didNot(WORDS.nobody);
    try {
      if (!(await session.begin(next))) return didNot(WORDS.replaced);
    } catch {
      return didNot(WORDS.notSaved);
    }
    endSignIn(null);
    const wasCut = cutOff;
    cutOff = false;
    const before = connection();
    // The same campaign or shop again carries on with its install and webhook; another one starts afresh.
    const same = before !== null && before.account.id === found.account.id && before.pageId === found.pageId;
    // A shop that disconnected ShowSteward may have taken its webhook with it: it is made again (the old one, if still there, is removed).
    if (same && wasCut && before.webhookId !== "") await kind.removeWebhook(ask, before).catch(() => undefined);
    if (!same) {
      feed.stop();
      if (before && saved.install) {
        saved = { install: null, leaving: [...saved.leaving, { install: saved.install.install, readKey: saved.install.readKey }].slice(-MAX_LEAVING) };
        await save().catch(() => undefined);
        void removeLeaving();
      }
      if (before) await deps.supporters.forget(provider);
    }
    await deps.supporters.setConnection(provider, { ...found, webhookId: same && !wasCut ? before.webhookId : "" });
    await setUp();
    changed();
    return { title: `You're signed in to ${name}`, text: "You can close this page and go back to ShowSteward." };
  }

  // ---------------------------------------------------------------- what others see

  function standing(): { status: DonationStatus; problem: string | null; needs?: DonationNeeds; arriving?: "yes" } {
    const kept = connection();
    if (signIn) return { status: "connecting", problem: null };
    if (!kept) return { status: "off", problem: signInProblem };
    if (unread) return { status: "trouble", problem: WORDS.unreadable };
    if (cutOff) return { status: "needs-you", problem: WORDS.disconnectedThere, needs: "sign-in" };
    // The sign-in only looks after the connection: what people pay comes by the relay, for as long as that has the link.
    if (session?.ended && saved.install && kept.webhookId !== "" && !feed.state().refused) {
      // Without the relay nothing arrives for now, and nobody can sign in either.
      if (feed.state().relay === "offline") return { status: "trouble", problem: WORDS.relayAway };
      return { status: "needs-you", problem: signInProblem ?? WORDS.signInAgain, needs: "sign-in", arriving: "yes" };
    }
    if (session?.ended) return { status: "needs-you", problem: signInProblem ?? WORDS.signInEnded, needs: "sign-in" };
    if (setupProblem) return { status: "trouble", problem: setupProblem };
    if (settingUp || !saved.install || kept.webhookId === "") return { status: "connecting", problem: null };
    const fed = feed.state();
    if (fed.refused) return { status: "needs-you", problem: REFUSED[fed.refused](name), needs: REFUSED_NEEDS[fed.refused] };
    if (fed.relay === "offline") return { status: "trouble", problem: WORDS.relayAway };
    return { status: "on", problem: null };
  }

  function state(): AdapterState<P> {
    const kept = connection();
    const fed = feed.state();
    const chosen = choices();
    const shared = {
      ...OFF_STATE,
      ...standing(),
      account: kept?.account.name ?? "",
      checkedAt: fed.heardAt,
      relay: fed.relay,
      page: kept?.page ?? "",
      relayReady: deps.relayReady && session !== null,
      signingIn: signIn !== null,
      linked: deps.supporters.linked(provider),
      notes: deps.supporters.notes(provider),
    };
    const own =
      provider === "patreon"
        ? { provider: "patreon" as const, ...shared, unpausedAt }
        : { provider: "fourthwall" as const, ...shared, noteSeen: chosen.noteSeen };
    return own as AdapterState<P>;
  }

  async function begin(): Promise<void> {
    if (!(await load())) return;
    if (!sink) return;
    if (saved.leaving.length > 0) void removeLeaving();
    if (connection() && saved.install && connection()?.webhookId !== "") {
      feed.start(saved.install);
      // After what the relay held has been handed over.
      later("check", 30_000, () => void check());
      void readTiers();
    } else if (connection()) void setUp();
    changed();
  }

  return {
    provider,
    connectedTo: () => `${connection()?.account.id ?? ""}/${connection()?.pageId ?? ""}`,
    state,
    async start(to) {
      sink = to;
      stopping = new AbortController();
      // A link made on a viewer card changes the count on this page.
      unsubscribe = deps.supporters.subscribe(changed);
      await begin();
    },
    async stop() {
      endSignIn(null);
      stopping.abort();
      for (const cancel of timers.values()) cancel();
      timers.clear();
      feed.stop();
      unsubscribe?.();
      unsubscribe = null;
      sink = null;
      await session?.settle();
    },
    retry() {
      cutOff = false;
      if (setupProblem || !saved.install || connection()?.webhookId === "") void setUp();
      feed.retry();
      changed();
    },
    async disconnect(): Promise<DonationOutcome> {
      endSignIn(null);
      const kept = connection();
      timers.get("check")?.();
      timers.get("setup")?.();
      feed.stop();
      // The service is asked to stop sending first, while the sign-in still works.
      if (kept && kept.webhookId !== "" && session && !session.ended)
        await kind.removeWebhook(ask, kept).catch((err: unknown) => log.info("the webhook could not be removed", { why: sessionFailureOf(err) }));
      if (saved.install) {
        saved = { install: null, leaving: [...saved.leaving, { install: saved.install.install, readKey: saved.install.readKey }].slice(-MAX_LEAVING) };
        await save().catch(() => undefined);
        void removeLeaving();
      }
      await deps.supporters.forget(provider);
      setupProblem = null;
      cutOff = false;
      unpausedAt = null;
      tiers = new Map();
      changed();
      try {
        await session?.forget();
      } catch {
        return { ok: false, message: WORDS.notForgotten };
      }
      return { ok: true };
    },
    signIn: startSignIn,
    cancelSignIn() {
      endSignIn(null);
      changed();
    },
    recent: () => recent,
  };
}
