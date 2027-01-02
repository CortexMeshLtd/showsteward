/**
 * The mod view's link (decision record 64; S-55, D-49 to D-53, MV-02, MV-09, MV-10, MV-18): the half of the mod view
 * that knows who is asking. The desk (types.ts ModDesk) says what each action does; this decides who may ask.
 *
 * - **Who:** Twitch's list of the channel's moderators, read at start, every MODVIEW_LIMITS.modsEveryMs, on "Read the
 *   list again", and at once from EventSub (channel.moderator.add and .remove) while the mod view is on. A new mod
 *   appears switched off; one no longer a mod is cut off at once and goes at the next start. A list that wasn't read
 *   whole changes nothing (lesson 125).
 * - **When the relay is used:** only while S-55's switch is on, the relay is ready (RELAY_ONLINE, or a test's own) and
 *   at least one mod is chosen. Off in a new copy, nothing is sent at all. Switching off deletes the channel at the
 *   relay (every page closes, everything held goes); with nobody chosen any more, the relay is given the empty list.
 * - **The channel:** claimed with the streamer's Twitch sign-in, then with the key the relay gave (kept in the password
 *   store, never in settings or a log). The channel's key pair (ECDH P-256) is made once and kept there too.
 * - **This account as a mod elsewhere (D-53):** asked at start and hourly, with a key the relay gave for that alone
 *   (kept in the password store): the Twitch sign-in is sent only to get one, about once a month. It ends when the
 *   account is signed out or another signs in. Only channels Twitch itself says this account mods for are shown,
 *   whatever the relay says: any streamer can choose any account.
 * - **Pages:** sessions.ts. **Held changes and copies:** held.ts. **Twitch:** twitch.ts. **The relay:** relay-client.ts.
 * - **State:** published after every change of anything in it (lessons 53, 56, 223), compared whole.
 */
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  MODVIEW_WAITING_WORDS,
  deviceCheckOf,
  deviceIdOf,
  exportPrivateKey,
  importKeyPair,
  levelOfTicks,
  modLoginSchema,
  modViewLinkFor,
  newKeyPair,
  type ModChannelsState,
  type ModDevice,
  type ModEntry,
  type ModKeyPair,
  type ModViewRelayState,
  type ModViewResult,
  type ModViewSettings,
  type ModViewState,
  type ModViewWindowSession,
  type ModWho,
  type MvAccountTicket,
  type MvAppToRelay,
  type MvChannel,
  type MvLinkPut,
  type MvRelayToApp,
  type MvSession,
  mvAccountTicketSchema,
} from "@showsteward/protocol";
import { relayReady, type ServiceMode } from "../donations/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { modViewArea, modViewHeldArea } from "./area.js";
import { createHeld } from "./held.js";
import { createModRelayHttp, createModSocket, linkAnswer, MOD_RELAY_WAITS_MS, type ModRelayAnswer } from "./relay-client.js";
import { createSessions, isChosen, type DeviceKind } from "./sessions.js";
import { modTwitchFailureOf, readModeratedChannels, readModerators, windowCall, type ModViewTwitch } from "./twitch.js";
import type { SwitchedOn } from "./switched-on.js";
import type { ModDesk, ModViewLinkApi } from "./types.js";

/** The password store's entries. Each `{ v: 1, ... }`. */
export const MODVIEW_SECRETS = {
  /** The channel's key pair: `{ v, privateKey (PKCS #8, base64url), publicKey }`. */
  channelKey: "modview.channel-key",
  /** The relay's key for the channel: `{ v, channel, key }`. */
  link: "modview.link",
  /** This ShowSteward's own device key, for its sessions as a mod elsewhere (D-53). */
  deviceKey: "modview.device-key",
  /** The relay's ticket for this account's list of channels (D-53): `{ v, userId, ticket, until }`. */
  accountTicket: "modview.account-ticket",
} as const;

/** After a refusal only something else puts right, it is still tried again this often (lesson 15). */
export const MODVIEW_REFUSED_AGAIN_MS = 30 * 60_000;
/** An empty list the relay didn't take is given to it again after this long: until then a mod could still open the page. */
const EMPTY_LIST_AGAIN_MS = 60_000;
/** A session at the relay is used until this long before it ends. */
const SESSION_MARGIN_MS = 60_000;

const WORDS = {
  waiting: MODVIEW_WAITING_WORDS,
  signIn: "Sign in to Twitch first, so ShowSteward knows your channel and its mods.",
  missingScope: "ShowSteward needs Twitch's permission to see who your mods are. Allow it under Connections, Twitch.",
  twitchDown: "Twitch couldn't be reached, so the list of mods wasn't read again. The list you had is kept. Try again in a minute.",
  twitchRefused: "Twitch didn't give the list of mods just now. The list you had is kept. Try again in a minute.",
  otherAccount: "The Twitch sign-in changed while the list was read. Read the list again.",
  unreachable:
    "The relay at showsteward.com isn't answering. ShowSteward keeps trying; mods see \"can't be reached\" until it's back. Everything on this PC works as usual.",
  busy: "The relay has had too many requests from your internet connection. ShowSteward tries again in a minute.",
  notYours: "Twitch says your sign-in can't be used for this channel's mod view. Sign in to Twitch again.",
  notSetUp: "ShowSteward's relay can't take the mod view yet.",
  replaced: "Another copy of ShowSteward is using the mod view for this channel. Try now brings it back to this one.",
  keyStore: "ShowSteward couldn't read or keep the mod view's key in this computer's password store. Try again.",
  server: "ShowSteward's relay isn't working just now. ShowSteward tries again in a few minutes.",
  offNoAnswer: "The mod view is off here, but ShowSteward couldn't reach its relay to close your mods' pages. It tries again at the next start.",
  noSuchMod: "That isn't one of your mods on Twitch. Read the list again.",
  notAMod: (name: string) => `${name} isn't a mod on Twitch any more.`,
  notGiven: (channel: string) => `${channel} hasn't given you the mod view.`,
  notToday: (name: string) => `The relay takes no more new mods for your channel today. ${name} can use the mod view from tomorrow.`,
  channelsDown: "The channels you mod for couldn't be read just now. Try again in a minute.",
  channelsUnasked: "ShowSteward needs Twitch's permission to see which channels you mod for. Press the shield in the sidebar, then Ask Twitch.",
  sessionRefused: "The relay didn't accept your Twitch sign-in. Sign in to Twitch again.",
} as const;

export interface ModViewLinkDeps {
  settings: Settings;
  secrets: SecretStore;
  /** So keys never reach a log or a support bundle. */
  registerSecret(value: string): void;
  desk: ModDesk;
  twitch: ModViewTwitch;
  /** ShowSteward's relay ("on"), none ("off"), or a test's own on this computer. */
  relay: ServiceMode;
  /** RELAY_ONLINE. A test's own relay counts as online whatever this says. */
  relayOnline: boolean;
  /** Whether the channel is live now, for the welcome (MV-03) and the relay's "live" (MV-17, D-53). */
  live(): { since: number; category: string; viewers: number } | null;
  subscribeLive?(listener: () => void): () => void;
  /** What is on in ShowSteward, so mods' pages have nothing for the rest. Left out: everything is. */
  switchedOn?: SwitchedOn;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  fetch?: typeof fetch;
  random?: () => number;
}

export interface ModViewLink extends ModViewLinkApi {
  /** Settings must be open. */
  start(): Promise<void>;
  /** Seals the copies (MV-09), tells the relay what was handled, and closes the line. */
  stop(): Promise<void>;
  /** Requests sent to the relay over HTTP, and whether the line is up (tests). */
  relayRequests(): number;
  lineUp(): boolean;
  /** Frames from pages dropped because they did not open or did not pass the contract (tests). */
  droppedFrames(): number;
}

interface SavedLink {
  channel: string;
  key: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createModViewLink(deps: ModViewLinkDeps): ModViewLink {
  const log = deps.logger.child("modview");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const ready = relayReady(deps.relay, deps.relayOnline);
  const http = createModRelayHttp(ready ? deps.relay : "off", deps.fetch);
  const { settings, desk, twitch } = deps;

  const data = (): ModViewSettings => settings.get(modViewArea);
  const entry = (userId: string): ModEntry | undefined => data().mods.find((m) => m.userId === userId);
  const listChannel = (): string | null => settings.get(modViewHeldArea).channel;
  /** The chosen mods, when the list is this channel's. */
  const chosenNow = (me: ModWho | null): ModEntry[] => {
    if (!me || (listChannel() !== null && listChannel() !== me.login)) return [];
    return data().mods.filter(isChosen);
  };

  // ---------------------------------------------------------------- state

  let relayState: ModViewRelayState = "off";
  let relayWords: string | null = null;
  let modsUnreachable = false;
  let channelsState: ModChannelsState = { asked: false, channels: [], open: [] };
  let stopped = false;
  const listeners = new Set<(state: ModViewState) => void>();
  let lastPublished = "";
  let publishQueued = false;

  const setRelay = (state: ModViewRelayState, words: string | null = null): void => {
    relayState = state;
    relayWords = words;
    changed();
  };

  function twitchState(): ModViewState["twitch"] {
    if (!twitch.me()) return "signed-out";
    if (!twitch.has("mod-view")) return "missing-scope";
    return modsUnreachable ? "unreachable" : "ok";
  }

  function state(): ModViewState {
    const s = data();
    const me = twitch.me();
    return {
      on: s.on,
      ready,
      relay: !s.on || !ready ? "off" : relayState,
      relayWords: !s.on || !ready ? null : relayWords,
      link: me ? (typeof deps.relay === "object" ? `${deps.relay.fake}/mods/${me.login}` : modViewLinkFor(me.login)) : null,
      twitch: twitchState(),
      mods: s.mods,
      modsReadAt: s.modsReadAt,
      here: sessions.here(),
      clashes: held.clashes(),
      raidSuggestions: desk.raidSuggestions().slice(0, 50),
      unmuteAsks: desk.unmuteAsks(),
      channels: { ...channelsState, asked: twitch.has("moderated-channels") },
      // S-55's short ids, to compare by eye with each mod's page (15-mod-view-security.md).
      devices: s.mods.flatMap((mod) =>
        (s.devices[mod.userId] ?? []).map((d) => ({ userId: mod.userId, check: deviceCheckOf(d.id), kind: d.kind, lastSeenAt: d.lastSeenAt })),
      ),
    };
  }

  function changed(): void {
    if (publishQueued) return;
    publishQueued = true;
    queueMicrotask(() => {
      publishQueued = false;
      const now = state();
      const text = JSON.stringify(now);
      if (text === lastPublished) return;
      lastPublished = text;
      for (const listener of listeners) listener(now);
    });
  }
  const result = (ok: boolean, message: string | null = null): ModViewResult => {
    if (!ok && message) log.info("a mod view change was refused", { message });
    return { ok, message, state: state() };
  };

  // ---------------------------------------------------------------- secrets

  async function readSecret(name: string): Promise<Record<string, unknown> | null> {
    const text = await deps.secrets.get(name);
    if (text === null) return null;
    try {
      const value = JSON.parse(text) as unknown;
      return isObj(value) && value.v === 1 ? value : null;
    } catch {
      return null;
    }
  }

  /** A key pair kept under `name`, made and kept the first time. Null when the store can't be read or written: a new key would lose what was sealed for the old one (lesson 6). */
  async function keyPair(name: string): Promise<ModKeyPair | null> {
    let kept: Record<string, unknown> | null;
    try {
      kept = await readSecret(name);
    } catch {
      return null;
    }
    if (kept && typeof kept.privateKey === "string" && typeof kept.publicKey === "string") {
      deps.registerSecret(kept.privateKey);
      const pair = await importKeyPair(kept.privateKey, kept.publicKey);
      if (pair) return pair;
      log.warn("a mod view key in the password store isn't one this version can use; a new one is made", { name });
    }
    const pair = await newKeyPair(true);
    const privateKey = await exportPrivateKey(pair.privateKey);
    deps.registerSecret(privateKey);
    try {
      await deps.secrets.set(name, JSON.stringify({ v: 1, privateKey, publicKey: pair.publicKey }));
    } catch {
      return null;
    }
    return (await importKeyPair(privateKey, pair.publicKey)) ?? null;
  }

  let channelKeys: ModKeyPair | null = null;
  async function loadChannelKeys(): Promise<ModKeyPair | null> {
    channelKeys ??= await keyPair(MODVIEW_SECRETS.channelKey);
    return channelKeys;
  }
  let deviceKeys: ModKeyPair | null = null;

  /** Throws when the store can't be read. */
  async function loadLink(): Promise<SavedLink | null> {
    const kept = await readSecret(MODVIEW_SECRETS.link);
    if (!kept || typeof kept.channel !== "string" || !modLoginSchema.safeParse(kept.channel).success) return null;
    if (typeof kept.key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(kept.key)) return null;
    deps.registerSecret(kept.key);
    deps.registerSecret(`${kept.channel}.${kept.key}`);
    return { channel: kept.channel, key: kept.key };
  }
  async function saveLink(link: SavedLink): Promise<void> {
    deps.registerSecret(link.key);
    deps.registerSecret(`${link.channel}.${link.key}`);
    try {
      await deps.secrets.set(MODVIEW_SECRETS.link, JSON.stringify({ v: 1, ...link }));
    } catch (err) {
      // The line works for this run; the next start claims again with Twitch.
      log.warn("couldn't keep the mod view's relay key in the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
  }
  async function forgetLink(): Promise<void> {
    try {
      await deps.secrets.delete(MODVIEW_SECRETS.link);
    } catch (err) {
      log.warn("couldn't remove the mod view's relay key from the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
  }
  const bearer = (link: SavedLink): string => `Bearer ${link.channel}.${link.key}`;

  // ---------------------------------------------------------------- the line to the relay

  /** What the relay holds for this channel now: its chosen list, as last sent; null when not claimed in this run. */
  let claimedAs: string | null = null;
  /** Chosen mods the relay had no room for today (MODVIEW_LIMITS.chosenEachDay): the list is given to it again hourly. */
  let notYet: readonly string[] = [];
  let claimedLink: SavedLink | null = null;
  let claimTries = 0;
  let wrongKeys = 0;
  let lostInRow = 0;
  let againTimer: (() => void) | null = null;
  /** Why mods were cut off, until the relay has taken a list without them (lesson 148: said when the other side took it). */
  const drops = new Map<string, "taken-away" | "not-a-mod">();
  let liveSent: boolean | null = null;
  let readThisRun = false;
  /** The mods' devices known when the line to the relay opened (held.ts). */
  let devicesBefore: ModViewSettings["devices"] = {};
  /** D-53's look at start: whose channels were looked for this run. */
  let lookedFor: string | null = null;
  /** D-53's list was asked for in this run (modView.channels, or a window as a mod elsewhere). */
  let channelsAsked = false;
  let lineStarted = false;
  /** This run's relay has been told that nobody is chosen, if so. */
  let emptyTold = false;
  /** How many changes the relay held as the line opened, and haven't been looked at yet; null until it has said. */
  let heldLeft: number | null = null;
  /** The last mod was cut off before what they prepared was looked at: the line stays open, or opens, until it has been. */
  let lastLook = false;
  let inbox: Promise<void> = Promise.resolve();
  let modsFirst: Promise<void> = Promise.resolve();

  const send = (message: MvAppToRelay): boolean => socket.send(message);

  const socket = createModSocket({
    base: http.base,
    clock: deps.clock,
    schedule,
    logger: log,
    ...(deps.random ? { random: deps.random } : {}),
    events: {
      onOpen() {
        claimTries = 0;
        wrongKeys = 0;
        lostInRow = 0;
        liveSent = null;
        devicesBefore = data().devices;
        setRelay("connected");
        log.info("the mod view is connected to the relay");
        sendLive();
        void held.flushHandled();
        void held.expire();
        void held.sendCopies("timer");
      },
      onMessage(message) {
        inbox = inbox
          .then(() => receive(message))
          .catch((err: unknown) => log.warn("a message from the relay couldn't be handled", { reason: err instanceof Error ? err.message : "unknown" }));
      },
      onLost() {
        sessions.clear(true);
        lostInRow++;
        setRelay(lostInRow >= 2 ? "unreachable" : "connecting", lostInRow >= 2 ? WORDS.unreachable : null);
      },
      onRefused(why) {
        sessions.clear(true);
        claimedAs = null;
        lineStarted = false;
        if (why === "replaced") {
          setRelay("refused", WORDS.replaced);
          return;
        }
        // The relay no longer takes the key: claimed again with Twitch, once; a second time in a row waits.
        wrongKeys++;
        claimedLink = null;
        void forgetLink().then(() => {
          if (wrongKeys >= 2) {
            setRelay("refused", WORDS.notYours);
            later(MODVIEW_REFUSED_AGAIN_MS);
          } else void reconcile();
        });
      },
    },
  });

  function later(ms: number): void {
    againTimer?.();
    againTimer = schedule(() => {
      againTimer = null;
      void reconcile();
    }, ms);
  }

  function sendLive(): void {
    const live = deps.live() !== null;
    if (live !== liveSent && send({ type: "live", live })) liveSent = live;
  }

  async function receive(message: MvRelayToApp): Promise<void> {
    switch (message.type) {
      case "hello":
        if (message.held > 0) log.info("the relay holds changes mods prepared", { held: message.held });
        lookedAt(message.held);
        return;
      case "join":
        return sessions.join(message);
      case "leave":
        return sessions.leave(message.session);
      case "frame":
        return sessions.frame(message.session, message.frame);
      case "held": {
        // After the first read of Twitch's list: a mod dropped meanwhile isn't still counted as one.
        const items = message.items;
        void modsFirst
          .then(() => held.handle(items))
          .then(() => lookedAt(Math.max(0, (heldLeft ?? 0) - items.length)))
          .catch((err: unknown) => log.warn("held changes couldn't be handled", { reason: err instanceof Error ? err.message : "unknown" }));
        return;
      }
      case "device": {
        const mod = entry(message.mod.userId);
        if (!isChosen(mod)) return;
        await pinDevice(mod.userId, message.device, false);
        void held.sendCopies("device", { userId: mod.userId, publicKey: message.device.publicKey });
        return;
      }
    }
  }

  function lookedAt(left: number): void {
    heldLeft = left;
    if (!lastLook || left > 0) return;
    lastLook = false;
    void reconcile();
  }

  const failureWords = (answer: ModRelayAnswer): { state: "unreachable" | "refused"; words: string } => {
    if (answer === "no-answer") return { state: "unreachable", words: WORDS.unreachable };
    if (answer.status === 429) return { state: "unreachable", words: WORDS.busy };
    if (answer.status === 403) return { state: "refused", words: WORDS.notYours };
    if (answer.status === 503 || answer.status === 501) return { state: "refused", words: WORDS.notSetUp };
    if (answer.status >= 500) return { state: "unreachable", words: WORDS.server };
    return { state: "refused", words: WORDS.server };
  };

  function failed(answer: ModRelayAnswer): false {
    const { state: s, words } = failureWords(answer);
    log.warn("the relay didn't take the mod view's channel", { status: answer === "no-answer" ? "no answer" : answer.status });
    setRelay(s, words);
    if (s === "refused") later(MODVIEW_REFUSED_AGAIN_MS);
    else {
      const wait = MOD_RELAY_WAITS_MS[Math.min(claimTries, MOD_RELAY_WAITS_MS.length - 1)] ?? 300_000;
      claimTries++;
      later(Math.round(wait * (1 + ((deps.random ?? Math.random)() - 0.5) * 0.66)));
    }
    return false;
  }

  const signatureOf = (me: ModWho, keys: ModKeyPair, chosen: readonly ModEntry[]): string =>
    JSON.stringify([me.login, me.name, keys.publicKey, chosen.map((m) => [m.userId, m.login, m.name, m.level])]);

  function listOf(me: ModWho, keys: ModKeyPair, chosen: readonly ModEntry[]): MvLinkPut {
    const dropped = [...drops].filter(([userId]) => !chosen.some((m) => m.userId === userId)).map(([userId, why]) => ({ userId, why }));
    return {
      channel: me.login,
      name: me.name,
      publicKey: keys.publicKey,
      chosen: chosen.map((m) => ({ userId: m.userId, login: m.login, name: m.name, level: m.level })),
      ...(dropped.length > 0 ? { dropped: dropped.slice(0, MODVIEW_LIMITS.mods) } : {}),
    };
  }
  /** The relay has the list: why anybody in it was cut off needn't be said again. */
  function listTaken(put: MvLinkPut, left: readonly string[]): void {
    for (const { userId, why } of put.dropped ?? []) if (drops.get(userId) === why) drops.delete(userId);
    notYet = left;
    if (left.length > 0) log.warn("the relay takes no more new mods for this channel today; they are given to it again each hour", { mods: left.length });
  }

  /** PUT /v1/mods/link: with the key when there is one, otherwise (or when it no longer works) with Twitch. */
  async function claim(me: ModWho, keys: ModKeyPair, chosen: readonly ModEntry[]): Promise<boolean> {
    const body = listOf(me, keys, chosen);
    let saved: SavedLink | null;
    try {
      saved = await loadLink();
    } catch {
      setRelay("refused", WORDS.keyStore);
      later(MODVIEW_REFUSED_AGAIN_MS);
      return false;
    }
    if (saved && saved.channel !== me.login) {
      // Signed in to another channel: the old one is let go first, so its mods' pages close.
      const gone = await http.deleteLink(bearer(saved));
      log.info("let go of the mod view of the channel signed in before", { answered: gone !== "no-answer" });
      await forgetLink();
      saved = null;
    }
    if (saved) {
      const answer = await http.putLink(bearer(saved), body);
      if (answer !== "no-answer" && answer.status === 200) {
        claimedLink = saved;
        listTaken(body, linkAnswer(answer.body)?.notYet ?? []);
        return true;
      }
      if (answer === "no-answer" || answer.status !== 401) return failed(answer);
      log.info("the relay no longer takes the mod view's key; claiming the channel again with Twitch");
      await forgetLink();
    }
    let token: string;
    try {
      token = await twitch.token();
    } catch {
      setRelay("waiting");
      return false;
    }
    const answer = await http.putLink(`Twitch ${token}`, body);
    if (answer === "no-answer" || answer.status !== 201) return failed(answer);
    const made = linkAnswer(answer.body);
    if (!made?.key) return failed({ status: 502, body: "" });
    claimedLink = { channel: me.login, key: made.key };
    await saveLink(claimedLink);
    listTaken(body, made.notYet);
    log.info("the mod view's channel is claimed at the relay", { chosen: chosen.length });
    return true;
  }

  async function letGo(): Promise<boolean> {
    stopLine();
    sessions.clear(false);
    claimedAs = null;
    claimedLink = null;
    let saved: SavedLink | null;
    try {
      saved = await loadLink();
    } catch {
      return false;
    }
    if (!saved || !ready) return true;
    const answer = await http.deleteLink(bearer(saved));
    if (answer === "no-answer" || (answer.status !== 204 && answer.status !== 401 && answer.status !== 404)) return false;
    await forgetLink();
    log.info("the mod view is off at the relay");
    return true;
  }

  async function reconcileOnce(): Promise<void> {
    if (stopped) return;
    const s = data();
    const me = twitch.me();
    twitch.listen(s.on && twitch.has("mod-view"));
    if (!s.on || !ready) {
      if (claimedAs !== null || socket.up()) {
        stopLine();
        sessions.clear(false);
        claimedAs = null;
      }
      setRelay("off");
      return;
    }
    const chosen = chosenNow(me);
    if (!me || chosen.length === 0) {
      let told = true;
      // Somebody may have been chosen until ShowSteward was last closed: the relay still lets them in.
      if (me && claimedAs === null && !emptyTold && !claimedLink) claimedLink = await loadLink().catch(() => null);
      if (me && (claimedAs !== null || !emptyTold) && claimedLink && claimedLink.channel === me.login) {
        // Nobody chosen any more: the relay is given the empty list, so nobody gets in, then the line closes.
        const look = drops.size > 0 && heldLeft !== 0;
        const keys = await loadChannelKeys();
        const list = keys && listOf(me, keys, []);
        const answer = list ? await http.putLink(bearer(claimedLink), list) : "no-answer";
        // 401: another copy of ShowSteward has the channel now, or the mod view is off there.
        told = answer !== "no-answer" && (answer.status === 200 || answer.status === 401);
        if (told && list) listTaken(list, []);
        emptyTold = told;
        if (look && answer !== "no-answer" && answer.status === 200) {
          lastLook = true;
          if (!lineStarted) {
            lineStarted = true;
            socket.start(claimedLink.channel, claimedLink.key);
          }
        }
      }
      if (lastLook) return setRelay("waiting");
      if (claimedAs !== null || lineStarted || socket.up()) {
        stopLine();
        sessions.clear(false);
        claimedAs = told ? null : claimedAs;
      }
      if (!told) later(EMPTY_LIST_AGAIN_MS);
      setRelay("waiting");
      return;
    }
    emptyTold = false;
    lastLook = false;
    const keys = await loadChannelKeys();
    if (!keys) {
      setRelay("refused", WORDS.keyStore);
      later(MODVIEW_REFUSED_AGAIN_MS);
      return;
    }
    const signature = signatureOf(me, keys, chosen);
    if (claimedAs !== signature) {
      if (claimedLink && claimedLink.channel !== me.login) {
        stopLine();
        sessions.clear(false);
      }
      if (!socket.up()) setRelay("connecting");
      if (!(await claim(me, keys, chosen))) return;
      // After the wait (lesson 18): still wanted as it was.
      if (stopped || !data().on || twitch.me()?.login !== me.login) return void reconcile();
      // With somebody left out, not this list yet: it is given again with the next change, or within the hour.
      claimedAs = notYet.length > 0 ? "" : signature;
    }
    if (!socket.up() && claimedLink && relayState !== "connecting" && relayState !== "unreachable") setRelay("connecting");
    if (claimedLink && !socket.up() && !lineStarted) {
      lineStarted = true;
      socket.start(claimedLink.channel, claimedLink.key);
    }
  }
  function stopLine(): void {
    lineStarted = false;
    lastLook = false;
    socket.stop();
  }

  let running: Promise<void> | null = null;
  let rerun = false;
  function reconcile(): Promise<void> {
    rerun = true;
    if (running) return running;
    const run = (async () => {
      while (rerun && !stopped) {
        rerun = false;
        try {
          await reconcileOnce();
        } catch (err) {
          log.warn("the mod view couldn't settle its link to the relay", { reason: err instanceof Error ? err.message : "unknown" });
        }
      }
    })();
    running = run;
    void run.finally(() => {
      if (running === run) running = null;
      if (rerun && !stopped) void reconcile();
    });
    return run;
  }

  // ---------------------------------------------------------------- the mods

  async function pinDevice(userId: string, device: { publicKey: string; kind: DeviceKind }, used: boolean): Promise<void> {
    const id = await deviceIdOf(device.publicKey);
    const at = now();
    await settings.update(modViewArea, (s) => {
      const others = (s.devices[userId] ?? []).filter((d) => d.publicKey !== device.publicKey);
      const devices: ModDevice[] = [...others, { id, publicKey: device.publicKey, kind: device.kind, lastSeenAt: at }]
        .sort((a, b) => a.lastSeenAt - b.lastSeenAt)
        .slice(-MODVIEW_LIMITS.devicesPerMod);
      return {
        ...s,
        devices: { ...s.devices, [userId]: devices },
        mods: used ? s.mods.map((m) => (m.userId === userId ? { ...m, lastUsedAt: at } : m)) : s.mods,
      };
    });
  }

  /**
   * Cut off at once: told to the relay on the line when it is up, and with the list without them, which always
   * follows (`listOf`); every page of theirs is forgotten here.
   */
  function cutOff(userId: string, why: "taken-away" | "not-a-mod" | null): void {
    if (why) {
      drops.set(userId, why);
      send({ type: "drop", userId, why });
    }
    sessions.cutOff(userId, why === "not-a-mod" ? MODVIEW_CLOSE.notAMod : why === "taken-away" ? MODVIEW_CLOSE.takenAway : MODVIEW_CLOSE.notGiven);
    held.forget(userId);
  }

  const newEntry = (who: ModWho): ModEntry => ({
    ...who,
    on: false,
    level: "helper",
    ticks: [],
    panicAllowed: false,
    lastUsedAt: null,
    takenAwayAt: null,
    notAModSince: null,
  });

  /** Twitch's whole list, read now. */
  async function readMods(): Promise<ModViewResult> {
    const me = twitch.me();
    if (!me) return result(false, WORDS.signIn);
    if (!twitch.has("mod-view")) return result(false, WORDS.missingScope);
    let list: ModWho[];
    try {
      list = await readModerators(twitch, me);
    } catch (err) {
      const failure = modTwitchFailureOf(err);
      log.warn("Twitch's list of moderators couldn't be read", { failure });
      if (failure === "unreachable") modsUnreachable = true;
      changed();
      return result(
        false,
        failure === "signed-out"
          ? WORDS.signIn
          : failure === "missing-scope"
            ? WORDS.missingScope
            : failure === "refused"
              ? WORDS.twitchRefused
              : WORDS.twitchDown,
      );
    }
    // After the wait: the same account (lesson 18).
    if (twitch.me()?.userId !== me.userId) return result(false, WORDS.otherAccount);
    modsUnreachable = false;
    const at = now();
    const ids = new Set(list.map((m) => m.userId));
    const ended: string[] = [];
    const sameChannel = listChannel() === null || listChannel() === me.login;
    await settings.update(modViewArea, (s) => {
      const mods: ModEntry[] = [];
      for (const old of s.mods) {
        const fresh = list.find((m) => m.userId === old.userId);
        if (fresh) {
          const back = old.notAModSince !== null || !sameChannel;
          // Made a mod again: they appear switched off.
          mods.push({ ...old, ...fresh, ...(back ? { on: false, notAModSince: null } : {}) });
        } else if (old.notAModSince === null) {
          if (isChosen(old)) {
            ended.push(old.userId);
            // The new list goes to the relay as soon as this is saved, and says why they are left out.
            drops.set(old.userId, "not-a-mod");
          }
          mods.push({ ...old, notAModSince: at });
        } else mods.push(old);
      }
      for (const who of list) if (!s.mods.some((m) => m.userId === who.userId) && mods.length < MODVIEW_LIMITS.mods) mods.push(newEntry(who));
      return { ...s, mods, modsReadAt: at };
    });
    if (listChannel() !== me.login) await settings.update(modViewHeldArea, (h) => ({ ...h, channel: me.login }));
    for (const userId of ended) cutOff(userId, "not-a-mod");
    log.info("Twitch's list of moderators read", { mods: ids.size, ended: ended.length });
    void reconcile();
    return result(true);
  }

  async function heard(change: { added: boolean; who: ModWho }): Promise<void> {
    const me = twitch.me();
    if (!me || (listChannel() !== null && listChannel() !== me.login)) return;
    const at = now();
    let wasChosen = false;
    await settings.update(modViewArea, (s) => {
      const old = s.mods.find((m) => m.userId === change.who.userId);
      if (change.added) {
        if (!old) return s.mods.length < MODVIEW_LIMITS.mods ? { ...s, mods: [...s.mods, newEntry(change.who)] } : s;
        return {
          ...s,
          mods: s.mods.map((m) =>
            m.userId === old.userId ? { ...m, ...change.who, ...(m.notAModSince !== null ? { on: false, notAModSince: null } : {}) } : m,
          ),
        };
      }
      if (!old || old.notAModSince !== null) return s;
      wasChosen = isChosen(old);
      if (wasChosen) drops.set(old.userId, "not-a-mod");
      return { ...s, mods: s.mods.map((m) => (m.userId === old.userId ? { ...m, notAModSince: at } : m)) };
    });
    if (!change.added) {
      log.info("Twitch says a mod is no longer a mod", { chosen: wasChosen });
      cutOff(change.who.userId, wasChosen ? "not-a-mod" : null);
    }
  }

  // ---------------------------------------------------------------- the parts

  const live = (): { since: number; category: string; viewers: number } | null => {
    try {
      return deps.live();
    } catch {
      return null;
    }
  };
  const channelNow = (): { who: ModWho; keys: ModKeyPair } | null => {
    const me = twitch.me();
    return me && channelKeys && claimedLink?.channel === me.login ? { who: me, keys: channelKeys } : null;
  };

  const sessions = createSessions({
    desk,
    logger: log,
    now,
    schedule,
    channel: channelNow,
    entry,
    on: () => data().on && ready,
    isOn: (tick) => deps.switchedOn?.has(tick) ?? true,
    live,
    send,
    joined(mod, device) {
      void pinDevice(mod.userId, device, true).catch((err: unknown) =>
        log.warn("a mod's device couldn't be kept", { reason: err instanceof Error ? err.message : "unknown" }),
      );
    },
    changed,
  });

  const held = createHeld({
    desk,
    settings,
    logger: log,
    now,
    channel: channelNow,
    entry,
    mods: () => data().mods,
    devices: (userId) => data().devices[userId] ?? [],
    knownBefore: (userId) => (devicesBefore[userId] ?? []).map((device) => device.publicKey),
    on: () => data().on && ready,
    isOn: (tick) => deps.switchedOn?.has(tick) ?? true,
    send,
    changed,
  });

  // ---------------------------------------------------------------- this ShowSteward's own account, as a mod elsewhere (D-53, MV-18)

  const ownSessions = new Map<string, MvSession>();

  async function ownSession(publicKey: string | undefined): Promise<MvSession | string> {
    if (!ready) return WORDS.waiting;
    if (!twitch.me()) return WORDS.signIn;
    let key = publicKey;
    if (!key) {
      deviceKeys ??= await keyPair(MODVIEW_SECRETS.deviceKey);
      if (!deviceKeys) return WORDS.keyStore;
      key = deviceKeys.publicKey;
    }
    const cached = ownSessions.get(key);
    if (cached && cached.expiresAt - SESSION_MARGIN_MS > now() && cached.user.userId === twitch.me()?.userId) return cached;
    let token: string;
    try {
      token = await twitch.token();
    } catch {
      return WORDS.signIn;
    }
    const answer = await http.newSession(token, { device: { publicKey: key, kind: "showsteward" } });
    if (answer === "no-answer") return WORDS.unreachable;
    if (!("session" in answer)) {
      if (answer.status === 401 || answer.status === 403) return WORDS.sessionRefused;
      return failureWords(answer).words;
    }
    deps.registerSecret(answer.session);
    deps.registerSecret(answer.session.slice(answer.session.indexOf(".") + 1));
    ownSessions.set(key, answer);
    return answer;
  }

  /** The channels that gave this account the mod view, from the relay, of those Twitch says it mods for; shown at once. */
  async function readChannels(publicKey?: string): Promise<Modded | string> {
    const me = twitch.me();
    let session = await ownSession(publicKey);
    if (typeof session === "string") return session;
    let channels: MvChannel[] | ModRelayAnswer = session.channels;
    if (ownSessions.get(publicKey ?? deviceKeys?.publicKey ?? "") === session) {
      channels = await http.channels(session.session);
      if (channels !== "no-answer" && !Array.isArray(channels) && channels.status === 401) {
        ownSessions.clear();
        session = await ownSession(publicKey);
        if (typeof session === "string") return session;
        channels = session.channels;
      }
    }
    // A sign-in answers with the first page only (MODVIEW_LIMITS.channelsPage): the rest are read in pages.
    if (Array.isArray(channels) && channels === session.channels && session.channelsNext) channels = await http.channels(session.session);
    if (!Array.isArray(channels)) return channels === "no-answer" ? WORDS.unreachable : WORDS.channelsDown;
    const modded = me && (await moddedOf(me, channels));
    if (!modded) return WORDS.channelsDown;
    show(modded);
    return modded;
  }

  interface Modded {
    channels: MvChannel[];
    /** The relay knows of a channel, and Twitch hasn't been asked which this account mods for. */
    unchecked: boolean;
  }
  /**
   * What the relay said, down to the channels Twitch's own list has this account as a mod of, by id and login, under
   * the name Twitch gives them. Null when Twitch couldn't say, or the account changed meanwhile (lesson 18): what was
   * shown stays.
   */
  async function moddedOf(me: ModWho, said: readonly MvChannel[]): Promise<Modded | null> {
    if (twitch.me()?.userId !== me.userId) return null;
    if (said.length === 0) return { channels: [], unchecked: false };
    if (!twitch.has("moderated-channels")) return { channels: [], unchecked: true };
    let mine: Map<string, ModWho>;
    try {
      mine = new Map((await readModeratedChannels(twitch, me)).map((who) => [who.userId, who]));
    } catch (err) {
      log.info("the channels this account moderates couldn't be read from Twitch", { failure: modTwitchFailureOf(err) });
      return null;
    }
    if (twitch.me()?.userId !== me.userId) return null;
    const channels = said.flatMap((c) => {
      const who = mine.get(c.userId);
      return who && who.login === c.login ? [{ ...c, name: who.name }] : [];
    });
    return { channels, unchecked: false };
  }

  /** The channels seen at the last look this run; null before the first, whose channels were given before. */
  let channelsSeen: Set<string> | null = null;
  function show({ channels, unchecked }: Modded): void {
    if (stopped) return;
    const before = channelsSeen;
    channelsSeen = new Set(channels.map((c) => c.login));
    // D-53: a channel that gives the mod view later makes the shield appear, with a quiet line.
    if (before) for (const c of channels) if (!before.has(c.login)) desk.noteGiven({ login: c.login, name: c.name });
    channelsState = { ...channelsState, channels: channels.slice(0, MODVIEW_LIMITS.channelsPerMod), unchecked };
    changed();
  }

  /** The ticket for D-53's list, once it has been read or given, and the account it is for. */
  type KeptTicket = MvAccountTicket & { userId: string };
  let accountTicket: KeptTicket | null = null;
  /** Throws when the store can't be read. */
  async function keptTicket(): Promise<KeptTicket | null> {
    if (accountTicket) return accountTicket;
    const kept = await readSecret(MODVIEW_SECRETS.accountTicket);
    const read = kept && mvAccountTicketSchema.safeParse({ ticket: kept.ticket, until: kept.until });
    if (!read?.success || typeof kept?.userId !== "string") return null;
    registerTicket(read.data);
    return (accountTicket = { ...read.data, userId: kept.userId });
  }
  function registerTicket({ ticket }: MvAccountTicket): void {
    deps.registerSecret(ticket);
    deps.registerSecret(ticket.slice(ticket.indexOf(".") + 1));
  }

  /** The ticket for this account: kept, or asked for with its Twitch sign-in when there is none, it ends soon, or `anew`. */
  async function ticketFor(me: ModWho, anew: boolean): Promise<MvAccountTicket | ModRelayAnswer | null> {
    let kept: KeptTicket | null;
    try {
      kept = await keptTicket();
    } catch {
      return null;
    }
    if (kept && kept.userId !== me.userId) {
      await dropTicket();
      kept = null;
    }
    if (kept && !anew && kept.until - now() > MODVIEW_LIMITS.ticketRenewMs) return kept;
    let token: string;
    try {
      token = await twitch.token();
    } catch {
      return null;
    }
    const made = await http.newTicket(token);
    if (made === "no-answer" || !("ticket" in made)) return made;
    registerTicket(made);
    // Signed out, or another account, while the relay answered: it is not kept (lesson 18).
    if (twitch.me()?.userId !== me.userId) return null;
    accountTicket = { ...made, userId: me.userId };
    try {
      await deps.secrets.set(MODVIEW_SECRETS.accountTicket, JSON.stringify({ v: 1, ...accountTicket }));
    } catch (err) {
      // It works for this run; the next start asks Twitch again.
      log.warn("couldn't keep the relay's ticket for your channels in the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
    return made;
  }

  /**
   * Signed out, or another account: the ticket goes from here. The relay keeps nothing for one, so there is nothing to
   * end there: a copy of it would still list that account's channels until its week is over. Not removed: tried hourly.
   */
  async function dropTicket(): Promise<void> {
    try {
      if ((await keptTicket()) === null) return;
      accountTicket = null;
      await deps.secrets.delete(MODVIEW_SECRETS.accountTicket);
    } catch (err) {
      log.warn("couldn't remove the relay's ticket for your channels from the password store", { reason: err instanceof Error ? err.message : "unknown" });
    }
  }

  /**
   * D-53 (owner, 2026-12-22), at the start and hourly: while signed in to Twitch and the relay is online, ask the
   * relay which channels chose this account, with the ticket for that. Signed out, the ticket goes instead.
   */
  let looking = false;
  let lookAgain = false;
  async function lookForChannels(): Promise<void> {
    if (!ready || stopped) return;
    // Asked meanwhile (the account changed): looked for again after this one.
    if (looking) return void (lookAgain = true);
    looking = true;
    try {
      const me = twitch.me();
      if (!me) {
        if (twitch.signedOut()) await dropTicket();
        return;
      }
      const ask = async (anew: boolean) => {
        const answer = await ticketFor(me, anew);
        return answer !== null && answer !== "no-answer" && "ticket" in answer
          ? { asked: true, found: await http.chosen(answer.ticket) }
          : { asked: false, found: answer };
      };
      const first = await ask(false);
      let { found } = first;
      // The relay no longer takes it (its time is over, or the relay signs with a new key): another is asked for, once.
      if (first.asked && found !== null && found !== "no-answer" && "status" in found && found.status === 401) found = (await ask(true)).found;
      if (found === null) return;
      if (!Array.isArray(found)) {
        log.info("the channels that chose this account couldn't be read from the relay", { status: found === "no-answer" ? "no answer" : found.status });
        return;
      }
      const modded = await moddedOf(me, found);
      if (modded) show(modded);
    } finally {
      looking = false;
      if (lookAgain) {
        lookAgain = false;
        void lookForChannels();
      }
    }
  }

  /** Twitch's sign-in changed: another account, or none, sees nothing of the one before, and is looked for afresh. */
  function accountMayHaveChanged(): void {
    const me = twitch.me();
    if (lookedFor !== null && (me ? me.userId !== lookedFor : twitch.signedOut())) {
      lookedFor = null;
      ownSessions.clear();
      channelsSeen = null;
      channelsState = { ...channelsState, channels: [], unchecked: false };
      if (!me) void lookForChannels();
    }
    if (me && lookedFor === null) {
      lookedFor = me.userId;
      void lookForChannels();
    }
  }

  // ---------------------------------------------------------------- timers and listeners

  const cleanups: (() => void)[] = [];
  function every(ms: number, run: () => void): void {
    let cancel: () => void = () => undefined;
    const tick = (): void => {
      cancel = schedule(() => {
        if (stopped) return;
        run();
        tick();
      }, ms);
    };
    tick();
    cleanups.push(() => cancel());
  }

  let accessKeys = new Map<string, string>();
  const accessOf = (m: ModEntry): string => JSON.stringify([m.on, m.level, m.ticks, m.panicAllowed, m.takenAwayAt, m.notAModSince]);

  // ---------------------------------------------------------------- the methods

  const link: ModViewLink = {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async start() {
      stopped = false;
      lookedFor = null;
      // Mods Twitch dropped go at this start, with their devices and what was left for them (S-55).
      await settings.update(modViewArea, (s) => {
        const gone = s.mods.filter((m) => m.notAModSince !== null).map((m) => m.userId);
        if (gone.length === 0) return s;
        const devices = { ...s.devices };
        for (const userId of gone) delete devices[userId];
        return { ...s, mods: s.mods.filter((m) => m.notAModSince === null), devices };
      });
      accessKeys = new Map(data().mods.map((m) => [m.userId, accessOf(m)]));
      cleanups.push(
        settings.subscribe(modViewArea, (s) => {
          const next = new Map(s.mods.map((m) => [m.userId, accessOf(m)]));
          for (const [userId, key] of next) if (accessKeys.get(userId) !== key) sessions.recheck(userId);
          for (const userId of accessKeys.keys()) if (!next.has(userId)) sessions.cutOff(userId, MODVIEW_CLOSE.notGiven);
          accessKeys = next;
          void reconcile();
          changed();
        }),
        settings.subscribe(modViewHeldArea, () => changed()),
        twitch.subscribe(() => {
          void reconcile();
          changed();
          accountMayHaveChanged();
          if (!readThisRun && twitch.me() && twitch.has("mod-view")) {
            readThisRun = true;
            modsFirst = readMods().then(() => undefined);
          }
        }),
        twitch.onModerators(
          (change) =>
            void heard(change).catch((err: unknown) =>
              log.warn("a change of mods couldn't be kept", { reason: err instanceof Error ? err.message : "unknown" }),
            ),
        ),
        desk.subscribeRaids(() => changed()),
        desk.subscribeUnmutes(() => changed()),
      );
      if (deps.subscribeLive) cleanups.push(deps.subscribeLive(() => sendLive()));
      if (deps.switchedOn) cleanups.push(deps.switchedOn.subscribe(() => data().mods.forEach((mod) => sessions.recheck(mod.userId))));
      // Switched off with no answer from the relay last time: its pages are closed now (only when there is a key).
      if (!data().on && ready) void letGo();
      if (twitch.me() && twitch.has("mod-view")) {
        readThisRun = true;
        modsFirst = readMods().then(() => undefined);
      }
      accountMayHaveChanged();
      every(MODVIEW_LIMITS.modsEveryMs, () => {
        if (twitch.me() && twitch.has("mod-view")) void readMods();
        // D-53: asked hourly, with the key for it; the session's way once a window or the list was opened.
        if (channelsAsked && ready && twitch.me()) void readChannels();
        else void lookForChannels();
        if (notYet.length > 0) void reconcile();
      });
      every(MODVIEW_LIMITS.copyEveryMs, () => {
        void held.expire();
        if (socket.up()) void held.sendCopies("timer");
      });
      await reconcile();
      changed();
    },

    async stop() {
      if (stopped) return;
      if (socket.up()) {
        try {
          await held.sendCopies("close");
          await held.flushHandled();
          await socket.drain(1500);
        } catch (err) {
          log.warn("the mod view's copies couldn't all be left at the relay", { reason: err instanceof Error ? err.message : "unknown" });
        }
      }
      stopped = true;
      againTimer?.();
      for (const cleanup of cleanups.splice(0)) cleanup();
      stopLine();
      sessions.dispose();
      twitch.listen(false);
    },

    relayRequests: () => http.sent(),
    lineUp: () => socket.up(),
    droppedFrames: () => sessions.dropped(),

    async setOn(on) {
      if (on && !ready) return result(false, WORDS.waiting);
      if (on) {
        await settings.update(modViewArea, (s) => ({ ...s, on: true }));
        if (!readThisRun && twitch.me() && twitch.has("mod-view")) {
          readThisRun = true;
          await readMods();
        }
        await reconcile();
        log.info("the mod view was switched on");
        return result(true);
      }
      await settings.update(modViewArea, (s) => ({ ...s, on: false }));
      drops.clear();
      const gone = await letGo();
      await reconcile();
      log.info("the mod view was switched off", { relayTold: gone });
      return result(true, gone ? null : WORDS.offNoAnswer);
    },

    async setMod(params) {
      const old = entry(params.userId);
      if (!old) return result(false, WORDS.noSuchMod);
      if (old.notAModSince !== null) return result(false, WORDS.notAMod(old.name));
      // S-55 "Adjust": ticks that are exactly a ready-made level read as that level, unless a level is given.
      const level = params.level ?? (params.ticks ? levelOfTicks(params.ticks) : old.level);
      const next: ModEntry = {
        ...old,
        level,
        ticks: params.ticks ? [...new Set(params.ticks)] : old.ticks,
        ...(params.on === undefined ? {} : { on: params.on, ...(params.on ? { takenAwayAt: null } : {}) }),
        ...(params.panicAllowed === undefined ? {} : { panicAllowed: params.panicAllowed }),
      };
      await settings.update(modViewArea, (s) => ({ ...s, mods: s.mods.map((m) => (m.userId === old.userId ? next : m)) }));
      // Switched off: their pages close at once (the settings listener closes them; the relay is given the new list).
      if (isChosen(old) && !isChosen(next)) cutOff(old.userId, null);
      if (isChosen(next)) drops.delete(old.userId);
      await reconcile();
      return result(true, isChosen(next) && notYet.includes(old.userId) ? WORDS.notToday(old.name) : null);
    },

    async takeAway(userId) {
      const old = entry(userId);
      if (!old) return result(false, WORDS.noSuchMod);
      // The drop goes first, so nothing they send after this moment is taken (MV-02, MV-10).
      cutOff(userId, "taken-away");
      await settings.update(modViewArea, (s) => ({ ...s, mods: s.mods.map((m) => (m.userId === userId ? { ...m, on: false, takenAwayAt: now() } : m)) }));
      log.info("a mod's access was taken away");
      await reconcile();
      return result(true);
    },

    readMods,

    async retry() {
      claimTries = 0;
      wrongKeys = 0;
      againTimer?.();
      againTimer = null;
      // "Replaced": claimed again with Twitch, which takes the channel back to this copy.
      if (relayState === "refused") claimedAs = null;
      if (socket.up()) return result(true);
      if (claimedAs !== null && claimedLink) {
        lineStarted = true;
        socket.start(claimedLink.channel, claimedLink.key);
      } else await reconcile();
      return result(true);
    },

    async undo(undoId) {
      const done = await desk.undo(undoId);
      return result(done.ok, done.message);
    },

    async answerClash(params) {
      const done = await held.answerClash(params);
      return result(done.ok, done.message);
    },

    answerRaid(params) {
      const done = desk.answerRaid(params.suggestionId, params.answer);
      changed();
      return Promise.resolve(result(done.ok, done.message));
    },

    async answerUnmute(params) {
      const done = await desk.answerUnmute(params.askId, params.answer);
      return result(done.ok, done.message);
    },

    async channels() {
      channelsAsked = true;
      const read = await readChannels();
      return typeof read === "string" ? result(false, read) : result(true);
    },

    async removeNote(params) {
      const done = await desk.removeNote(params.viewerId, params.byUserId);
      return result(done.ok, done.message);
    },

    async restoreNote(params) {
      const done = await desk.restoreNote(params.viewerId, params.byUserId);
      return result(done.ok, done.message);
    },

    async windowSession(channel, publicKey): Promise<ModViewWindowSession> {
      const fail = (message: string): ModViewWindowSession => ({ ok: false, message, url: null, session: null });
      if (!modLoginSchema.safeParse(channel).success) return fail(WORDS.notGiven(channel));
      channelsAsked = true;
      const session = await ownSession(publicKey);
      if (typeof session === "string") return fail(session);
      const given = (): boolean => channelsState.channels.some((c) => c.login === channel);
      if (!given()) {
        const read = await readChannels(publicKey);
        if (typeof read === "string") return fail(read);
        if (read.unchecked) return fail(WORDS.channelsUnasked);
      }
      if (!given() || http.base === null) return fail(WORDS.notGiven(channel));
      const fresh = ownSessions.get(publicKey ?? deviceKeys?.publicKey ?? "") ?? session;
      // The window lists these too: only the ones checked with Twitch.
      return { ok: true, message: null, url: `${http.base}/mods/${channel}`, session: { ...fresh, channels: channelsState.channels, channelsNext: null } };
    },

    async windowCall(params) {
      const given = channelsState.channels.find((c) => c.login === params.channel);
      return given ? windowCall(twitch, params, given.userId) : { ok: false, message: WORDS.notGiven(params.channel) };
    },

    reportWindows(open) {
      channelsState = { ...channelsState, open: open.filter((login) => modLoginSchema.safeParse(login).success).slice(0, MODVIEW_LIMITS.channelsPerMod) };
      changed();
    },
  };
  return link;
}
