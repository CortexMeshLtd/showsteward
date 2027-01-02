/**
 * A service that sends to a link the streamer pastes into it once: Ko-fi (S-08, decision records 8 and 51, kofi.ts), Throne
 * (S-08-throne, decision 110, throne.ts) and Buy Me a Coffee (S-08-bmac, decision 111, bmac.ts). None can send to this PC, only
 * to an address on the internet, so the relay gives this copy of ShowSteward a link for it, and passes on what comes to it. What differs is in `LinkedService`.
 *
 * What is kept, in one entry of the secret store so its parts can't come apart: the install's id and
 * read key, the link, the key that opens what the relay has sealed (sealed.ts), and the token the service sends with each message
 * when it has one. None of it is ever in settings, logs or the state. Settings only say that there
 * is a link, so that a store that was emptied is noticed: without that key a new link has to be made.
 *
 * Whose link it is, is learned from the first message to it, and anything from somebody else is ignored from then on. Ko-fi proves
 * who it is by a token in each message: it is checked there and here, as the relay is told a hash of it. Throne signs each message and
 * names the account it is for: the relay checks both itself, and only says how many it refused. Buy Me a Coffee has neither: whoever has
 * its link is believed, until there is a new one. How many were ignored is kept until a
 * right one comes, or a new link is made: it can also be the streamer's own token or account that changed.
 * After a new link, the token from before is known at once. Another one is learned only from a message
 * that came by the new link, as pretend ones to the old link may still be on their way. It may be one
 * that was ignored before: that is how a changed token is put right.
 *
 * Disconnecting forgets the link here at once and has the relay remove it. When the relay can't be
 * reached, only the key to remove it with is kept and that is tried again by itself: until then the
 * relay would go on holding donors' names for a link nobody collects from.
 */
import {
  DONATION_PROVIDER_WORDS,
  RELAY_ONLINE,
  RELAY_WAITING_WORDS,
  type DonationNeeds,
  type DonationOutcome,
  type RelayLink,
  type ServiceLink,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { donationLogArea, type DonationLog } from "./area.js";
import { createRelayApi, createRelayFeed, RelayError, relayFailureOf, type FeedRefusal, type RelayEvent, type RelayKeys } from "./relay-client.js";
import { newPrivateKey, openSealed, publicKeyOf, senderOf } from "./sealed.js";
import { relayReady } from "./service-environment.js";
import { OFF_STATE, type AdapterState, type DonationAdapter, type DonationSink, type IncomingDonation, type IncomingNote } from "./types.js";

export type LinkedProvider = "kofi" | "throne" | "bmac";
/** What one message says, once it is opened. */
export type LinkMessage =
  /** It isn't one of this service's: which fields are wrong, never what was in them. */
  | { unreadable: string[] }
  | {
      /** What the service proves with that it is from it; undefined for one whose messages the relay has checked itself, or nobody can. */
      token?: string;
      type: string;
      /** In the order their alerts play; null when its amount can't be read. */
      donations: readonly IncomingDonation[] | null;
      /** What is only listed. */
      notes?: readonly IncomingNote[];
      /** Once all of it is kept. */
      after?(): Promise<void>;
    };
/** What is a service's own. */
export interface LinkedService<P extends LinkedProvider> {
  readonly provider: P;
  /** What comes by the link, as its page says it. */
  readonly things: "donations" | "gifts" | "payments";
  /** Where settings note that there is a link. */
  readonly mark: keyof DonationLog & `${P}Link`;
  read(body: unknown, at: number, fallbackKey: string): LinkMessage;
  /** What the streamer is told of those that were ignored: they were from somebody else. */
  ignored(count: number): string;
  /** What becomes of what is sent while the relay can't be reached, for a service that may not send it again. */
  readonly whileAway?: string;
}

/** The password store could not be read or written: it is tried again this often. */
const STORE_AGAIN_MS = 60_000;
const IGNORED_SAVE_MS = 5_000;
/** Waits before the relay is asked again to remove a link; the last repeats. */
const REMOVE_AGAIN_MS: readonly number[] = [60_000, 10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
/** The relay removes links nobody uses by itself, so a few are enough. */
const MAX_LEAVING = 5;

interface Install extends RelayKeys {
  link: string;
  privateKey: string;
  /** The service's token; null until it has sent something to this link, and for one that has none. */
  token: string | null;
  /** The token the link before this one had. */
  oldToken: string | null;
  /** The last message that came by the link before this one. */
  oldSeq: number;
  /** The service has sent something to this link. */
  heard: boolean;
  /** Messages from somebody else since the last right one, and when the last came, by the relay's clock. */
  ignored: { count: number; at: number } | null;
  /** Something came that the key doesn't open, so nothing that comes to this link can be read. */
  wrongKey: boolean;
}

interface Saved {
  install: Install | null;
  /** Links given up that the relay has not removed yet. */
  leaving: RelayKeys[];
}

const REFUSED_NEEDS: Readonly<Record<FeedRefusal, DonationNeeds>> = {
  "wrong-key": "new-link",
  removed: "new-link",
  replaced: "connect-again",
  "too-new": "update",
};

/** All it says, by the service's name and what comes by its link. */
function wordsFor(name: string, { things, whileAway }: Pick<LinkedService<LinkedProvider>, "things" | "whileAway">) {
  const Things = things.charAt(0).toUpperCase() + things.slice(1);
  const refused: Readonly<Record<FeedRefusal, string>> = {
    "wrong-key": `The relay no longer accepts your ${name} link. Make a new link and paste it into ${name}.`,
    removed: `Your ${name} link no longer works, because the relay has removed it. Make a new link and paste it into ${name}.`,
    replaced: `Another copy of ShowSteward is collecting your ${name} ${things} now. To have them here, close it, then choose Connect again.`,
    "too-new": `ShowSteward needs an update before it can collect ${name} ${things} again. The relay keeps them for up to 72 hours.`,
  };
  return {
    refused,
    off: `${name} can't be used in this copy of ShowSteward.`,
    offline: `ShowSteward can't reach its relay just now. ${whileAway ?? `The relay keeps ${name} ${things} for up to 72 hours, so they will arrive, with their alerts, when it reconnects.`}`,
    notReached: (since: string) =>
      `The relay has not been reached since ${since}${whileAway ? `, and ShowSteward keeps trying. ${whileAway}` : `. It keeps ${things} for up to 72 hours, and ShowSteward keeps trying.`}`,
    unread: `ShowSteward couldn't read your ${name} link from this computer's password store. Choose Connect again to try once more, or make a new link.`,
    notSaved: "ShowSteward couldn't save the link in this computer's password store, so it wasn't kept. Try again.",
    lost: `The key to your ${name} link is no longer in this computer's password store, so ShowSteward can't collect your ${things}. Make a new link and paste it into ${name}.`,
    wrongKey: `${Things} are reaching your ${name} link, but ShowSteward no longer has the key that opens them. Make a new link and paste it into ${name}.`,
    notForgotten: "ShowSteward couldn't remove the link from this computer's password store. Try again.",
    /** Nothing answered, and nothing says whether this PC is online. */
    noAnswer: "ShowSteward can't reach its relay. If other sites work on this PC, the relay is down for now: try again in a few minutes.",
    /** Nothing answered, though Twitch's live events show this PC is online: the relay's fault, not the streamer's. */
    relayDown:
      "ShowSteward's relay isn't answering just now. Your internet connection is working, so there is nothing to fix on your side: try again in a few minutes.",
    /** RELAY_ONLINE.donations is off. */
    notOnline: `${name} can't be connected yet. ${RELAY_WAITING_WORDS}`,
    busy: "Too many links have been made from your internet connection. Wait a few minutes, then try again.",
    busyToday: "Too many links have been made for your Twitch account today. Try again tomorrow.",
    noTwitch: `Sign in to Twitch first. ShowSteward's relay makes a ${name} link only for a Twitch account, so that nobody can flood it with pretend ones.`,
    twitchAway: "ShowSteward's relay couldn't reach Twitch to check your sign-in. Try again in a few minutes.",
    server: "ShowSteward's relay isn't working just now. Try again in a few minutes.",
    linkDead: "This link no longer works. Make a new one.",
    /** A new link was asked for and no answer came: it may have been made (lesson 11). */
    maybeChanged: "The relay didn't answer, so ShowSteward can't tell whether your old link still works. Try again when you're back online.",
  };
}
type LinkWords = ReturnType<typeof wordsFor>;

/** `online`: whether something else shows this PC's internet works, so a relay that didn't answer is not the streamer's fault. */
function failureWords(words: LinkWords, err: unknown, online = false): string {
  const failure = relayFailureOf(err);
  if (failure === "no-answer") return online ? words.relayDown : words.noAnswer;
  switch (failure) {
    case "off":
      return words.off;
    case "busy":
      return words.busy;
    case "busy-today":
      return words.busyToday;
    case "no-twitch":
      return words.noTwitch;
    case "twitch-away":
      return words.twitchAway;
    case "unknown-install":
    case "server":
      return words.server;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function parseKeys(v: unknown): RelayKeys | null {
  if (!isObject(v)) return null;
  const install = text(v.install);
  const readKey = text(v.readKey);
  return install && readKey ? { install, readKey } : null;
}

const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

/** Throws when the entry is not what was saved: not the same as no entry (lesson 6). */
function parseSaved(entry: string): Saved & { gaveUp: boolean } {
  const v: unknown = JSON.parse(entry);
  if (!isObject(v) || (v.v !== 1 && v.v !== 2)) throw new Error("not an entry this version knows");
  const keys = parseKeys(v.install);
  const link = isObject(v.install) ? text(v.install.link) : null;
  if (v.install !== null && (!keys || !link)) throw new Error("the saved link is incomplete");
  const leaving = (Array.isArray(v.leaving) ? v.leaving : []).map(parseKeys).filter((k) => k !== null);
  if (!keys || !link || !isObject(v.install)) return { install: null, leaving, gaveUp: false };
  const privateKey = text(v.install.privateKey);
  // Version 1 had no key of its own: its link can't be read any more, so it is given up and a new one asked for.
  if (!privateKey) return { install: null, leaving: [...leaving, keys].slice(-MAX_LEAVING), gaveUp: true };
  const ignored = isObject(v.install.ignored) ? v.install.ignored : {};
  return {
    install: {
      ...keys,
      link,
      privateKey,
      token: text(v.install.token),
      oldToken: text(v.install.oldToken),
      oldSeq: whole(v.install.oldSeq),
      // Kept before this was: the service's token says it.
      heard: v.install.heard === true || text(v.install.token) !== null,
      ignored: whole(ignored.count) > 0 ? { count: whole(ignored.count), at: whole(ignored.at) } : null,
      wrongKey: v.install.wrongKey === true,
    },
    leaving,
    gaveUp: false,
  };
}

export interface LinkDeps {
  secrets: SecretStore;
  /** Only to know that a link was made here (LinkedService.mark). Open by the time it starts. */
  settings: Pick<Settings, "get" | "update">;
  registerSecret: (value: string) => void;
  /** "on": ShowSteward's relay. "off" (tests, and any Core not told otherwise): nothing is ever contacted. Or a fake relay's address. */
  relay: "on" | "off" | { fake: string };
  /** Whether ShowSteward's relay is online (default RELAY_ONLINE.donations). Until it is, no link is made and nothing is sent to it; a test's own relay counts as online. */
  online?: boolean;
  /** Whether something else shows this PC's internet works (Twitch's live events): only then is a relay that doesn't answer said to be the relay's fault. */
  internetWorks?: () => boolean;
  /** The streamer's Twitch access token. Throws when not signed in. Sent only to the relay, and only to make a link. */
  twitchToken(): Promise<string>;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  random?: () => number;
}

export interface LinkAdapter<P extends LinkedProvider> extends DonationAdapter<P> {
  /** The link to paste: the one there is, or a new one. */
  readonly link: () => Promise<ServiceLink>;
  readonly newLink: () => Promise<ServiceLink>;
  /** "Ko-fi relay" in Diagnostics (S-27). Never a name, a link or a key. */
  health(): HealthStatus;
}

export function createServiceLink<P extends LinkedProvider>(service: LinkedService<P>, deps: LinkDeps): LinkAdapter<P> {
  const { provider } = service;
  const name = DONATION_PROVIDER_WORDS[provider];
  const SECRET = `donations.${provider}`;
  const WORDS = wordsFor(name, service);
  const log = deps.logger.child(provider);
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const ready = relayReady(deps.relay, deps.online ?? RELAY_ONLINE.donations);
  // Not online yet: nothing is ever sent to it, as when it is switched off.
  const api = createRelayApi(ready ? deps.relay : "off");
  const words = (err: unknown): string => failureWords(WORDS, err, deps.internetWorks?.() === true);

  let sink: DonationSink | null = null;
  let saved: Saved = { install: null, leaving: [] };
  /** The password store could not be read, so whether there is a link is not known. */
  let unread = false;
  /** There was a link, and the password store has nothing of it any more. */
  let lost = false;
  let removeFailures = 0;
  const timers = new Map<"load" | "save" | "remove", () => void>();
  /** Since the start, for Diagnostics: counts and a time only. */
  const seen = { lastAt: null as number | null, unreadable: 0 };

  const feed = createRelayFeed({
    url: api.feedUrl,
    onEvent,
    onMissed(count) {
      log.warn("the relay dropped messages before they could be collected", { count });
      sink?.missed?.(count);
    },
    onTurnedAway: ignore,
    sender: () => (saved.install?.token ? senderOf(saved.install.install, saved.install.token) : null),
    onChange: () => sink?.changed(),
    clock: deps.clock,
    schedule,
    logger: log,
    ...(deps.random ? { random: deps.random } : {}),
  });

  const later = (name: "load" | "save" | "remove", ms: number, run: () => void): void => {
    timers.get(name)?.();
    timers.set(
      name,
      schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  };

  // ---------------------------------------------------------------- the secret store

  function register(value: Saved): void {
    for (const keys of [value.install, ...value.leaving]) {
      if (!keys) continue;
      deps.registerSecret(keys.install);
      deps.registerSecret(keys.readKey);
    }
    if (!value.install) return;
    deps.registerSecret(value.install.link);
    // Part of an address is as secret as the whole: "/k/<install>.<write key>", with the service's name after it for some.
    const secretPart = /\/k\/([^/?#]+)/.exec(value.install.link)?.[1];
    for (const secret of secretPart ? [secretPart, secretPart.slice(secretPart.indexOf(".") + 1)] : []) deps.registerSecret(secret);
    deps.registerSecret(value.install.privateKey);
    for (const token of [value.install.token, value.install.oldToken]) if (token) deps.registerSecret(token);
  }

  const marked = (): boolean => deps.settings.get(donationLogArea)[service.mark];
  function mark(on: boolean): void {
    if (marked() === on) return;
    deps.settings
      .update(donationLogArea, (all) => ({ ...all, [service.mark]: on }))
      .catch((err: unknown) => log.warn("could not note whether there is a link", { reason: String(err) }));
  }

  // One write at a time, each of what is true by then.
  let writing: Promise<unknown> = Promise.resolve();
  function save(): Promise<void> {
    const write = async (): Promise<void> => {
      register(saved);
      if (!saved.install && saved.leaving.length === 0) return deps.secrets.delete(SECRET);
      const entry = JSON.stringify({ v: 2, ...saved });
      deps.registerSecret(entry);
      await deps.secrets.set(SECRET, entry);
    };
    const next = writing.then(write, write);
    writing = next.catch(() => undefined);
    return next;
  }
  /** For what is already true whether it could be written or not. */
  const saveSoon = (): void =>
    void save().catch(() => {
      log.warn("the link's details could not be saved; trying again");
      later("save", STORE_AGAIN_MS, saveSoon);
    });

  async function load(): Promise<void> {
    try {
      const entry = await deps.secrets.get(SECRET);
      if (entry !== null) {
        deps.registerSecret(entry);
        const { install, leaving, gaveUp } = parseSaved(entry);
        saved = { install, leaving };
        register(saved);
        if (install || gaveUp) mark(true);
        lost = gaveUp;
      }
      unread = false;
      lost ||= !saved.install && marked();
      if (lost) log.warn("the key to the link is gone from the password store: a new link has to be made");
    } catch {
      unread = true;
      log.warn("the saved link could not be read; trying again");
      later("load", STORE_AGAIN_MS, () => void begin());
    }
  }

  async function begin(): Promise<void> {
    await load();
    if (!sink) return;
    if (saved.install) feed.start(saved.install);
    if (saved.leaving.length > 0) void removeLeaving();
    sink.changed();
  }

  // ---------------------------------------------------------------- what arrives

  /** Messages from somebody else, refused by the relay or here. */
  function ignore(count: number, at: number): void {
    const install = saved.install;
    if (!install) return;
    install.ignored = { count: (install.ignored?.count ?? 0) + count, at: Math.max(install.ignored?.at ?? 0, at) };
    log.warn("messages to the link were ignored, because they weren't from the streamer's own page there", { ignored: install.ignored.count });
    // There may be many, one after another.
    if (!timers.has("save")) later("save", IGNORED_SAVE_MS, saveSoon);
    sink?.changed();
  }

  /** One that was held since before the others were ignored says nothing about them. */
  function isWell(install: Install, receivedAt: number): void {
    if (!install.ignored || receivedAt < install.ignored.at) return;
    install.ignored = null;
    saveSoon();
  }
  function heardFrom(install: Install): void {
    install.heard = true;
    log.info("something has been sent to the link, so it is set up");
    saveSoon();
  }

  /** Whether the token is the service's: the one known, or else the first to come by this link. */
  function trust(install: Install, token: string, seq: number, receivedAt: number): boolean {
    if (token === "" || (install.token !== null && token !== install.token)) {
      ignore(1, receivedAt);
      return false;
    }
    if (install.token === null) {
      if (token !== install.oldToken && seq <= install.oldSeq) {
        log.warn("a message that came by the old link was ignored, because it can't be told whose it is");
        return false;
      }
      install.token = token;
      heardFrom(install);
      feed.tellSender();
    }
    isWell(install, receivedAt);
    return true;
  }

  async function onEvent({ seq, sealed, at, receivedAt }: RelayEvent): Promise<void> {
    const install = saved.install;
    if (!install || !sink) throw new Error("stopped");
    const body = openSealed(install.install, install.privateKey, sealed);
    if (body === null) {
      log.warn("a message to the link could not be opened with the key there is");
      if (!install.wrongKey) {
        install.wrongKey = true;
        saveSoon();
      }
      sink.missed?.(1);
      sink.changed();
      return;
    }
    const message = service.read(body, at, `seq:${install.install}:${seq}`);
    if ("unreadable" in message) {
      seen.unreadable++;
      log.warn("a message to the link could not be read, so it was left out", { fields: message.unreadable.slice(0, 5) });
      return;
    }
    if (message.token !== undefined) {
      if (!trust(install, message.token, seq, receivedAt)) return;
    } else {
      // The relay has checked it. One that came by the link before this says nothing of this one.
      if (!install.heard && seq > install.oldSeq) heardFrom(install);
      isWell(install, receivedAt);
    }
    seen.lastAt = now();
    sink.changed();
    if (!message.donations) {
      seen.unreadable++;
      log.warn("a message had an amount that could not be read, so it was left out", { type: message.type });
      return;
    }
    for (const donation of message.donations) await sink?.receive(donation);
    for (const note of message.notes ?? []) await sink?.note?.(note);
    await message.after?.();
  }

  // ---------------------------------------------------------------- the link

  /** One change to the link at a time; a second press gets the first one's answer. */
  let changing: { what: string; work: Promise<unknown> } | null = null;
  async function alone<T>(what: string, run: () => Promise<T>): Promise<T> {
    while (changing) {
      if (changing.what === what) return (await changing.work) as T;
      await changing.work.catch(() => undefined);
    }
    const work = run();
    const mine = { what, work };
    changing = mine;
    try {
      return await work;
    } finally {
      if (changing === mine) changing = null;
    }
  }

  /** The relay doesn't know the link there is, or what comes to it can't be opened: only a whole new install puts that right. */
  const dead = (): boolean => feed.state().refused === "wrong-key" || feed.state().refused === "removed" || saved.install?.wrongKey === true;
  const leave = (keys: RelayKeys | null): RelayKeys[] =>
    (keys ? [...saved.leaving, { install: keys.install, readKey: keys.readKey }] : saved.leaving).slice(-MAX_LEAVING);

  /** A new install, in place of any there was. */
  async function makeInstall(): Promise<ServiceLink> {
    let made: Install;
    const privateKey = newPrivateKey();
    try {
      const token = await deps.twitchToken().catch(() => {
        throw new RelayError("no-twitch");
      });
      const registered = await api.register(publicKeyOf(privateKey), token, provider);
      made = { ...registered, privateKey, token: null, oldToken: null, oldSeq: 0, heard: false, ignored: null, wrongKey: false };
    } catch (err) {
      return { ok: false, message: words(err) };
    }
    const before = { saved, unread, lost };
    saved = { install: made, leaving: leave(saved.install) };
    unread = false;
    lost = false;
    timers.get("load")?.();
    try {
      await save();
    } catch {
      saved = before.saved;
      unread = before.unread;
      lost = before.lost;
      void api.remove(made).catch(() => undefined);
      return { ok: false, message: WORDS.notSaved };
    }
    mark(true);
    log.info("a link was made");
    if (sink) feed.start(made);
    sink?.changed();
    if (saved.leaving.length > 0) void removeLeaving();
    return { ok: true, link: made.link };
  }

  const link = (): Promise<ServiceLink> =>
    alone("link", async () => {
      if (saved.install) return dead() ? { ok: false, message: WORDS.linkDead } : { ok: true, link: saved.install.link };
      if (!ready && deps.relay !== "off") return { ok: false, message: WORDS.notOnline };
      return unread || lost ? { ok: false, message: unread ? WORDS.unread : WORDS.lost } : makeInstall();
    });

  const newLink = (): Promise<ServiceLink> =>
    alone("new link", async () => {
      const install = saved.install;
      if (!ready && deps.relay !== "off") return { ok: false, message: WORDS.notOnline };
      if (!install || dead()) return makeInstall();
      let made: RelayLink;
      try {
        made = await api.newLink(install);
      } catch (err) {
        const failure = relayFailureOf(err);
        if (failure === "unknown-install") return makeInstall();
        return { ok: false, message: failure === "no-answer" ? WORDS.maybeChanged : words(err) };
      }
      // The old one has stopped, so this is the link whether it can be written down or not.
      install.link = made.link;
      install.oldToken = install.token ?? install.oldToken;
      install.oldSeq = made.lastSeq;
      install.token = null;
      install.heard = false;
      install.ignored = null;
      saveSoon();
      log.info("a new link was made; the old one has stopped");
      sink?.changed();
      return { ok: true, link: made.link };
    });

  async function removeLeaving(): Promise<void> {
    for (const keys of [...saved.leaving]) {
      try {
        await api.remove(keys);
        saved = { ...saved, leaving: saved.leaving.filter((k) => k.install !== keys.install) };
        removeFailures = 0;
        log.info("the relay removed a link that is no longer used");
        saveSoon();
      } catch {
        const wait = REMOVE_AGAIN_MS[Math.min(removeFailures++, REMOVE_AGAIN_MS.length - 1)] ?? 60_000;
        if (sink) later("remove", wait, () => void removeLeaving());
        return;
      }
    }
  }

  const disconnect = (): Promise<DonationOutcome> =>
    alone("disconnect", async () => {
      if (!saved.install && !unread && !lost) return { ok: true };
      const before = saved;
      saved = { install: null, leaving: leave(saved.install) };
      feed.stop();
      try {
        await save();
      } catch {
        saved = before;
        if (sink && before.install) feed.start(before.install);
        return { ok: false, message: WORDS.notForgotten };
      }
      unread = false;
      lost = false;
      mark(false);
      timers.get("load")?.();
      seen.lastAt = null;
      seen.unreadable = 0;
      sink?.changed();
      void removeLeaving();
      return { ok: true };
    });

  // ---------------------------------------------------------------- what it says

  /** Why only a new link helps, as far as the messages themselves show; null when all is well. */
  const brokenLink = ({ wrongKey, ignored }: Install): string | null => (wrongKey ? WORDS.wrongKey : ignored ? service.ignored(ignored.count) : null);

  type State = Omit<AdapterState<"kofi">, "provider">;
  /** The same for each of them: only `provider` says whose it is. */
  const state = (): AdapterState<P> => ({ provider, ...stateNow() }) as unknown as AdapterState<P>;
  function stateNow(): State {
    const { relay, refused, heardAt } = feed.state();
    const off = { ...OFF_STATE, relay: "idle" as const, relayReady: ready, heardFrom: false };
    if (unread) return { ...off, status: "needs-you", problem: WORDS.unread, needs: "connect-again" };
    if (lost) return { ...off, status: "needs-you", problem: WORDS.lost, needs: "new-link" };
    const install = saved.install;
    if (!install) return off;
    const heardFrom = install.heard;
    const shared = { ...off, relay, heardFrom, checkedAt: heardAt };
    if (!ready) return { ...shared, status: "needs-you", problem: deps.relay === "off" ? WORDS.off : WORDS.notOnline };
    if (refused) return { ...shared, status: "needs-you", problem: WORDS.refused[refused], needs: REFUSED_NEEDS[refused] };
    const broken = brokenLink(install);
    if (install.wrongKey) return { ...shared, status: "needs-you", problem: broken, needs: "new-link" };
    // Nothing arrives until the relay is back, and no new link can be made: that comes first.
    if (relay === "offline" && (heardFrom || broken)) return { ...shared, status: "trouble", problem: WORDS.offline };
    // Messages were ignored: a stranger's, or all that the service sends since the streamer changed something there.
    if (broken) return { ...shared, status: "needs-you", problem: broken, needs: "new-link", arriving: "not-known" };
    return { ...shared, status: heardFrom ? "on" : "connecting" };
  }

  const time = (at: number): string => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  function health(): HealthStatus {
    const { relay, refused, offlineSince } = feed.state();
    if (unread || lost) return { state: "degraded", reason: unread ? WORDS.unread : WORDS.lost };
    if (!saved.install)
      return {
        state: "off",
        off: "not-set-up",
        reason:
          saved.leaving.length > 0 ? `${name} isn't connected. Its old link is switched off as soon as the relay can be reached.` : `${name} isn't connected.`,
      };
    // Amber, as the other services: the alerts stop, not the app. It is shown away from its own page, so it says where that is.
    if (refused) return { state: "degraded", reason: `${WORDS.refused[refused]} Open ${name} in the Studio, under Integrations.` };
    if (relay === "offline") return { state: "degraded", reason: WORDS.notReached(time(offlineSince ?? now())) };
    const broken = brokenLink(saved.install);
    if (broken) return { state: "degraded", reason: broken };
    if (seen.unreadable > 0)
      return {
        state: "degraded",
        reason: `${seen.unreadable === 1 ? `One ${name} message` : `${seen.unreadable} ${name} messages`} could not be read. Check your ${name} page for what is missing here.`,
      };
    const last = !saved.install.heard
      ? `${name} has not sent anything yet.`
      : seen.lastAt === null
        ? `Nothing from ${name} since ShowSteward started.`
        : `The last message came on ${time(seen.lastAt)}.`;
    return { state: "ok", reason: relay === "idle" ? "Connecting to the relay." : `Connected to the relay. ${last}` };
  }

  return {
    provider,
    connectedTo: () => "link",
    state,
    async start(to) {
      sink = to;
      await begin();
    },
    async stop() {
      sink = null;
      feed.stop();
      const unsaved = timers.has("save");
      for (const cancel of timers.values()) cancel();
      timers.clear();
      await (unsaved ? save().catch(() => undefined) : writing);
    },
    retry() {
      if (unread) void begin();
      else feed.retry();
    },
    disconnect,
    link,
    newLink,
    health,
  };
}
