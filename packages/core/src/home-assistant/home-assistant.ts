/**
 * Home Assistant (S-54, S-17-ha; decision record 63). ShowSteward asks Home Assistant to do things (lights,
 * scenes, scripts, any action) and reads its lists. One way only: nothing in Home Assistant can start anything
 * in ShowSteward, so no events are subscribed to.
 *
 * - Found on the network (mDNS `_home-assistant._tcp`) or typed: http, https or a Home Assistant Cloud address.
 * - A Home Assistant at home whose https certificate this PC doesn't trust (a self-signed one) can be trusted, as the
 *   Hue bridge's is remembered (certificate.ts; HA5-1): its fingerprint is shown once, the streamer trusts it, and from
 *   then on only that certificate is taken at that address; another one is refused before anything is sent
 *   (health `different`), until the streamer looks at it and trusts it again.
 * - Signed in on Home Assistant's own page in the browser (auth.ts): OAuth2 with PKCE and a state, and the browser
 *   comes back to this computer (donations/browser-return.ts). Home Assistant checks ShowSteward through a page on
 *   ShowSteward's website (site/home-assistant/), so it needs the internet for a sign-in. There is no other way in
 *   (decision record 63: no token route).
 * - The refresh token is kept in the secure store and nowhere else: not in settings, windows or logs. Access tokens
 *   live in memory for their 30 minutes. A new one is asked for at a connect once that has run out, and once a day,
 *   which also keeps the sign-in from ending (it ends after 90 days unused). When Home Assistant says it has ended,
 *   nothing is tried again until the streamer signs in again.
 * - Disconnect asks Home Assistant to end the sign-in, then forgets it. "Change the address" always means
 *   signing in again there (owner, 2026-12-23): the sign-in is never sent to a new address, not even to ask whether the
 *   same Home Assistant is behind it. The one before is used until then.
 * - One kept WebSocket session, pinged every 30 seconds, connected again after 5 seconds and up to a minute
 *   apart. The lists are read again after every reconnect (lesson 16).
 * - A step while Home Assistant isn't answering is skipped at once, with the reason, and nothing else waits.
 *   Steps are used for real in tests and rehearsals too ("Lights, web requests and programs are used for real").
 * - Put back: a snapshot scene (`scene.create` with `snapshot_entities`) before the change, turned on after the
 *   time, even after the rule has ended. A later step on the same entities wins: with its own put back it takes
 *   over the earlier snapshot, so they end as they were before both; without one, the earlier put back is dropped.
 *   Home Assistant keeps such a scene in memory only (research 19): a restart, or reloading scenes, loses it, and
 *   nothing can be put back. A put back due while Home Assistant isn't answering waits for it, up to 10 minutes.
 *   Each light has its own snapshot (LIGHT5-2), so a later step on one light leaves the others' put back alone, and
 *   a flash takes nothing over. What waits is kept on disk too (lights/put-back-area.ts, LIGHT5-3), and closing
 *   ShowSteward puts it back first (LIGHT5-1); a restart within those 10 minutes still does it.
 */
import {
  HA_ACTION,
  HA_RETURN_PATH,
  HA_SIGN_IN_VERSION,
  haCanPutBack,
  haStepSchema,
  putBackMs,
  type HaActions,
  type HaCertificate,
  type HaCheckResult,
  type HaDisconnectResult,
  type HaEntity,
  type HaFound,
  type HaHealth,
  type HaLists,
  type HaMoveResult,
  type HaSignInResult,
  type HaState,
  type HaStep,
  type LightsResult,
} from "@showsteward/protocol";
import type { ActionContext, ActionDefinition } from "../engine/index.js";
import { hexToRgb, lightsPutBackArea, whiteKelvin, type KeptHaPutBack, type MdnsBrowse } from "../lights/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { openBrowserReturn, type BrowserReturn, type Returned } from "../donations/index.js";
import { addressRefusal, isHomeNetwork, normaliseAddress, shortAddress } from "./address.js";
import { authorizeUrl, makePkce, refreshAccess, revokeSignIn, tradeCode, versionAtLeast, type TokenFailure, type TokenResult } from "./auth.js";
import { homeAssistantArea, type HomeAssistantSettings } from "./area.js";
import { outOfDateReason, peekCertificate, type HaPin } from "./certificate.js";
import { actionsOf, PUT_BACK_PREFIX, readLists } from "./lists.js";
import { HaGone, HaRefusal, openLink, type HaLink, type LinkFailure } from "./ws-link.js";

/** The refresh token's name in the secure store. */
export const HA_SECRET = "home-assistant.refresh-token";
/**
 * What the secure store holds: the refresh token, with the address of the Home Assistant that gave it, and the
 * fingerprint of the certificate the streamer trusted there (null for one any https site is checked as, or http).
 * The sign-in is sent only to that address, over that certificate (lesson 205).
 */
interface HeldSignIn {
  address: string;
  refresh: string;
  pin: string | null;
}
const keepSignIn = (address: string, refresh: string, pin: HaPin | null): string =>
  JSON.stringify({ address, refresh, ...(pin ? { pin: pin.fingerprint } : {}) });
function heldSignIn(raw: string | null): HeldSignIn | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<HeldSignIn>;
    return typeof v.address === "string" && typeof v.refresh === "string" && v.refresh !== ""
      ? { address: v.address, refresh: v.refresh, pin: typeof v.pin === "string" ? v.pin : null }
      : null;
  } catch {
    return null;
  }
}
/** At most this many certificates trusted this run and not signed in with yet. */
const TRUSTED_MAX = 10;
/** Where an earlier copy kept a long-lived token, now unused: deleted at start. */
export const OLD_TOKEN_SECRET = "home-assistant.token";
/** The streamer has this long in the browser; Home Assistant's code lasts 10 minutes too. */
export const SIGN_IN_MS = 10 * 60_000;
/** A new access token is asked for this often while connected, which keeps the sign-in from ending. */
export const REFRESH_EVERY_MS = 24 * 60 * 60_000;
/** An access token this close to its end is not used for a new session. */
const ACCESS_MARGIN_MS = 60_000;
/** A put back that came due while Home Assistant wasn't answering waits at most this long for it. */
const LATE_PUT_BACK_MS = 10 * 60_000;
/** How often the kept session is pinged, and how long a pong may take. */
export const PING_EVERY_MS = 30_000;
const PONG_MS = 10_000;
/** Waits before connecting again; the last repeats. */
export const RECONNECT_MS: readonly number[] = [5_000, 10_000, 20_000, 40_000, 60_000];
/** How long Home Assistant is looked for on the network. */
const FIND_MS = 3_000;
/** stop() puts back what waits in at most this long. */
const STOP_MS = 4_000;

export const NOT_CONNECTED = "Connect Home Assistant first, in Integrations.";
export const NOT_ANSWERING = "Home Assistant isn't answering, so this step was skipped.";
export const SIGNED_OUT = "Home Assistant ended ShowSteward's sign-in, so this step was skipped. Sign in again on the Home Assistant page.";
export const DIFFERENT =
  "Something answered at Home Assistant's address with another certificate than the one you trusted, so this step was skipped. Check it on the Home Assistant page.";
export const CERTIFICATE_ENDED =
  "Home Assistant's certificate has ended, going by this PC's clock, so this step was skipped. Check this PC's date and time, or make Home Assistant a new certificate.";
export const CERTIFICATE_EARLY =
  "Home Assistant's certificate isn't good yet, going by this PC's clock, so this step was skipped. Check this PC's date and time.";
const OFF = "Home Assistant is switched off in this copy of ShowSteward.";
/** Why a step was skipped. */
const SKIPPED: Readonly<Record<HaHealth, string>> = {
  checking: NOT_ANSWERING,
  connected: NOT_ANSWERING,
  "not-answering": NOT_ANSWERING,
  "signed-out": SIGNED_OUT,
  "missing-key": "ShowSteward's sign-in to Home Assistant isn't on this PC any more, so this step was skipped. Sign in again.",
  different: DIFFERENT,
  "certificate-ended": CERTIFICATE_ENDED,
  "certificate-early": CERTIFICATE_EARLY,
};
const SIGN_IN = {
  late: "The sign-in took longer than 10 minutes. Try again, and finish it in your browser.",
  replaced: "Another sign-in was started.",
  declined: "Home Assistant didn't send ShowSteward a sign-in.",
  noDoor: "ShowSteward couldn't open a way back from your browser on this PC. Try again.",
  noStore: "This PC's secure store couldn't keep the sign-in, so ShowSteward can't stay signed in. Nothing was kept.",
  noSession: "Home Assistant signed ShowSteward in, then didn't answer. Try again.",
} as const;
const BAD_ADDRESS =
  "That isn't an address ShowSteward can use. Type it as homeassistant.local:8123, as http://192.168.1.20:8123 for one at home with no https, or your Home Assistant Cloud address.";

export interface HomeAssistantDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  secrets: SecretStore;
  /** So a token never shows in a log. */
  registerSecret: (value: string) => void;
  /** Finds Home Assistant on the network; null: never looks (a copy made for testing). */
  browse: MdnsBrowse | null;
  /** In a copy made for testing: the pretend Home Assistant's address, offered by find(); null: none. */
  pretend: string | null;
  /** False: a copy made for testing with no pretend Home Assistant. It contacts nothing. */
  available: boolean;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface HomeAssistant {
  state(): HaState;
  subscribe(listener: (state: HaState) => void): () => void;
  /**
   * Connects when an address and a sign-in are kept, and takes up what an earlier run left to put back. Returns a stop,
   * which puts back what waits (as stop() does) before it closes the connection (LIGHT5-1).
   */
  start(): () => Promise<void>;
  /** Puts back whatever waits to be put back, now, then closes. */
  stop(): Promise<void>;
  find(): Promise<HaState>;
  check(address: string): Promise<HaCheckResult>;
  /** Starts signing in at this address: Home Assistant's own page, for the browser. It finishes when the browser comes back. */
  signIn(address: string): Promise<HaSignInResult>;
  cancelSignIn(): HaState;
  /** "Change the address": a new address is only checked, and signed in to next; the address in use is tried again. */
  moveTo(address: string): Promise<HaMoveResult>;
  /**
   * "Trust this certificate": trusts the certificate at this https address at home when it still has the fingerprint
   * the streamer was shown, for signing in there (or Change the address). Kept once signed in with it.
   */
  trust(address: string, fingerprint: string): Promise<HaCheckResult>;
  disconnect(): Promise<HaDisconnectResult>;
  refresh(): Promise<HaState>;
  tryLight(entityId: string): Promise<LightsResult>;
  actions(): Promise<HaActions>;
  readonly action: ActionDefinition<HaStep>;
}

/** One light's (or entity's) snapshot scene (LIGHT5-2: one each). */
interface Snapshot {
  entity: string;
  scene: string;
}

/** A put back waiting: the snapshot scenes to turn on, when it is due, and its timer. */
interface PutBackWait {
  parts: Snapshot[];
  /** LIGHT5-3: kept on disk with it, so a restart still puts it back. */
  due: number;
  cancel: () => void;
}

const keptOf = (w: PutBackWait, due: number): KeptHaPutBack => ({ due, scenes: w.parts.map((p) => p.scene), entities: w.parts.map((p) => p.entity) });
const waitOf = (k: KeptHaPutBack): PutBackWait => ({
  due: k.due,
  parts: k.scenes.map((scene, i) => ({ scene, entity: k.entities[i] ?? "" })),
  cancel: () => undefined,
});

/** A sign-in waiting for the browser to come back. */
interface SignInWait {
  address: string;
  /** The certificate trusted at `address`, if it has one of its own: the code and the sign-in go only over it. */
  pin: HaPin | null;
  version: string;
  verifier: string;
  door: BrowserReturn;
  endsAt: number;
  cancelTimer: () => void;
}

/** What there is to sign in a session with: an access token, or why there is none. */
type Access = { ok: true; token: string } | { ok: false; kind: "missing" | "store" | TokenFailure["kind"] };

/** What each reason for no session means for the health. "ended" (the sign-in) is signedOut()'s, which stops trying. */
const HEALTH_OF: Readonly<Record<LinkFailure["kind"] | Extract<Access, { ok: false }>["kind"], HaHealth>> = {
  missing: "missing-key",
  store: "not-answering",
  ended: "signed-out",
  unreachable: "not-answering",
  "not-ha": "not-answering",
  certificate: "not-answering",
  "no-https": "not-answering",
  refused: "not-answering",
  different: "different",
  "certificate-ended": "certificate-ended",
  "certificate-early": "certificate-early",
};
/** Healths that are tried again by themselves, and stay shown until a try works. */
const TRIED_AGAIN: Readonly<Record<HaHealth, boolean>> = {
  checking: false,
  connected: false,
  "not-answering": true,
  "signed-out": false,
  "missing-key": false,
  different: true,
  "certificate-ended": true,
  "certificate-early": true,
};

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const page = (title: string, text: string): { title: string; text: string } => ({ title, text });

export function createHomeAssistant(deps: HomeAssistantDeps): HomeAssistant {
  const log = deps.logger.child("home-assistant");
  const later = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const kept = (): HomeAssistantSettings => deps.settings.get(homeAssistantArea);
  const listeners = new Set<(state: HaState) => void>();

  let link: HaLink | null = null;
  /** Goes up whenever the session is replaced or dropped on purpose, so late answers are dropped (lesson 18). */
  let turn = 0;
  let health: HaState["health"] = null;
  let finding: HaState["finding"] = { phase: "idle", found: [] };
  let lists: HaLists | null = null;
  let listsAt: number | null = null;
  let areaLights = new Map<string, string[]>();
  let services: Record<string, unknown> | null = null;
  let entities: HaEntity[] = [];
  /** Counts sessions; the lists were last read in `listsSession`, which still had `snapshotsSeen`. */
  let sessionNo = 0;
  let listsSession = -1;
  let snapshotsSeen = new Set<string>();
  /** The session each waiting snapshot was made in. */
  const snapshotSession = new Map<string, number>();
  let started = false;
  let connecting = false;
  let tries = 0;
  let cancelRetry: (() => void) | null = null;
  let cancelPing: (() => void) | null = null;
  let cancelDaily: (() => void) | null = null;
  let putBacks: PutBackWait[] = [];
  /** Put backs that came due while Home Assistant wasn't answering, and when. */
  let latePutBacks: { wait: PutBackWait; dueAt: number }[] = [];
  let sceneCount = 0;
  let keptTaken = false;
  /** The access token in use, for which address, and when it ends. Never kept anywhere else. */
  let access: { token: string; address: string; pin: string | null; endsAt: number } | null = null;
  let signIn: SignInWait | null = null;
  /** Goes up whenever a sign-in starts, ends or is replaced (lesson 18). */
  let signInRun = 0;
  let signInProblem: string | null = null;
  /**
   * Certificates the streamer trusted this run (homeAssistant.trust), by address, for signing in or moving there. Kept
   * on disk only with the sign-in made over one; never used for the kept session until then.
   */
  const trusted = new Map<string, HaPin>();

  function state(): HaState {
    const s = kept();
    return {
      available: deps.available,
      address: s.address,
      name: s.name,
      version: s.version,
      auth: s.auth,
      certificate: s.certificate ? { fingerprint: s.certificate.fingerprint } : null,
      health: s.address && s.auth ? (health ?? "checking") : null,
      finding,
      signingIn: signIn ? { address: signIn.address, endsAt: signIn.endsAt } : null,
      signInProblem,
      lists: s.auth ? lists : null,
      listsAt: s.auth ? listsAt : null,
    };
  }
  const publish = (): void => {
    const next = state();
    for (const listener of listeners) listener(next);
  };
  const setHealth = (next: HaState["health"]): void => {
    if (health === next) return;
    health = next;
    publish();
  };
  const forgetLists = (): void => {
    lists = null;
    listsAt = null;
    areaLights = new Map();
    services = null;
    entities = [];
  };

  function drop(): void {
    turn++;
    cancelRetry?.();
    cancelRetry = null;
    cancelPing?.();
    cancelPing = null;
    cancelDaily?.();
    cancelDaily = null;
    const was = link;
    link = null;
    was?.close();
  }

  function retryLater(): void {
    if (!started || cancelRetry) return;
    const wait = RECONNECT_MS[Math.min(tries, RECONNECT_MS.length - 1)]!;
    tries++;
    cancelRetry = later(() => {
      cancelRetry = null;
      void connectKept();
    }, wait);
  }

  function pingLater(mine: number): void {
    cancelPing = later(() => {
      cancelPing = null;
      if (mine !== turn || !link) return;
      const current = link;
      void current.ping(PONG_MS).then((ok) => {
        if (mine !== turn) return;
        if (ok) pingLater(mine);
        else {
          log.warn("Home Assistant stopped answering pings");
          current.close();
        }
      });
    }, PING_EVERY_MS);
  }

  // ---------------------------------------------------------------- a certificate of its own (HA5-1)

  /** The certificate trusted at `address`: one trusted this run, else the one kept with the address in use; null for none. */
  function pinFor(address: string): HaPin | null {
    const s = kept();
    return trusted.get(address) ?? (s.address === address ? s.certificate : null);
  }

  /**
   * After a session couldn't open: the certificate to offer the streamer, when the reason is one this PC doesn't trust
   * (or not the one trusted) at an https address at home, and it hasn't ended. Anywhere else, nothing is offered.
   */
  async function offerFor(address: string, failure: LinkFailure): Promise<{ certificate: HaCertificate | null; reason: string }> {
    const none = { certificate: null, reason: failure.reason };
    if ((failure.kind !== "certificate" && failure.kind !== "different") || !address.startsWith("https://") || !isHomeNetwork(address)) return none;
    const seen = await peekCertificate(address, later);
    // Not known is never trusted (lesson 54): nothing to offer.
    if (!seen) return none;
    if (seen.validTo !== null && seen.validTo <= now())
      return {
        certificate: null,
        reason: `The certificate of ${shortAddress(address)} has ended, so ShowSteward can't trust it. Make Home Assistant a new one, then try again.`,
      };
    const before = pinFor(address);
    return {
      certificate: {
        fingerprint: seen.pin.fingerprint,
        name: seen.name,
        validTo: seen.validTo,
        changed: before !== null && before.fingerprint !== seen.pin.fingerprint,
      },
      reason: failure.reason,
    };
  }

  /** Remembers a certificate the streamer trusted, for signing in or moving there. */
  function noteTrusted(address: string, pin: HaPin): void {
    trusted.delete(address);
    trusted.set(address, pin);
    while (trusted.size > TRUSTED_MAX) trusted.delete(trusted.keys().next().value!);
  }

  // ---------------------------------------------------------------- the sign-in's tokens

  /** Keeps what Home Assistant gave in memory, so a token never shows in a log, with the certificate it came over. */
  function noteAccess(address: string, got: Extract<TokenResult, { ok: true }>, pin: HaPin | null): void {
    deps.registerSecret(got.access);
    access = { token: got.access, address, pin: pin?.fingerprint ?? null, endsAt: now() + got.lastsMs };
  }

  /**
   * An access token for `address`: the one in hand while it has a minute left, or a new one from the refresh token.
   * The refresh token goes only to the address it came from, whatever the settings say (HA5-1). `trustedNow`: over the
   * certificate the streamer has just trusted there, in place of the one kept.
   */
  async function accessFor(address: string, fresh = false, trustedNow = false): Promise<Access> {
    // The one kept with the address must be the one the sign-in was made with: a certificate written into the settings
    // by anything else isn't sent the sign-in.
    let pin = trustedNow ? pinFor(address) : kept().address === address ? kept().certificate : null;
    // The token in hand goes only over the certificate it came over.
    if (!fresh && access && access.address === address && access.pin === (pin?.fingerprint ?? null) && access.endsAt - ACCESS_MARGIN_MS > now())
      return { ok: true, token: access.token };
    let held: HeldSignIn | null;
    try {
      held = heldSignIn(await deps.secrets.get(HA_SECRET));
    } catch (err) {
      log.warn("could not read Home Assistant's sign-in from the secure store", { reason: reasonOf(err) });
      return { ok: false, kind: "store" };
    }
    if (held === null) return { ok: false, kind: "missing" };
    deps.registerSecret(held.refresh);
    if (held.address !== address) {
      log.warn("Home Assistant's sign-in is for another address, so it wasn't sent");
      return { ok: false, kind: "missing" };
    }
    // A restored backup leaves the certificate out (area.ts). The one this PC trusted here is still named beside the
    // sign-in, so when that very one answers it is kept again; any other is "different", as below.
    if (!trustedNow && pin === null && held.pin !== null) {
      const seen = await peekCertificate(address, later);
      if (!seen) return { ok: false, kind: "unreachable" };
      if (seen.pin.fingerprint === held.pin) {
        pin = seen.pin;
        await deps.settings.update(homeAssistantArea, (v) => (v.address === address && v.auth && !v.certificate ? { ...v, certificate: seen.pin } : v));
        log.info("kept again the certificate ShowSteward signed in to Home Assistant with");
      }
    }
    if (!trustedNow && (pin?.fingerprint ?? null) !== held.pin) {
      log.warn("the certificate kept for Home Assistant isn't the one ShowSteward signed in with, so the sign-in wasn't sent");
      return { ok: false, kind: "different" };
    }
    const got = await refreshAccess(address, held.refresh, pin);
    if (!got.ok) {
      log.info("Home Assistant gave no access token", { kind: got.kind });
      return { ok: false, kind: got.kind };
    }
    noteAccess(address, got, pin);
    return { ok: true, token: got.access };
  }

  /** The sign-in has ended in Home Assistant: nothing is tried again until the streamer signs in again. */
  function signedOut(): void {
    log.warn("Home Assistant ended ShowSteward's sign-in");
    access = null;
    drop();
    setHealth("signed-out");
  }

  /** Once a day while connected: a new access token, which keeps the sign-in from ending, and finds out if it has. */
  function dailyLater(mine: number, address: string): void {
    cancelDaily = later(() => {
      cancelDaily = null;
      if (mine !== turn) return;
      void accessFor(address, true).then((got) => {
        if (mine !== turn) return;
        if (!got.ok && (got.kind === "ended" || got.kind === "missing")) {
          if (got.kind === "missing") {
            drop();
            setHealth("missing-key");
          } else signedOut();
          return;
        }
        dailyLater(mine, address);
      });
    }, REFRESH_EVERY_MS);
  }

  // ---------------------------------------------------------------- the session

  async function readAll(current: HaLink, mine: number): Promise<void> {
    try {
      const read = await readLists(current);
      if (mine !== turn) return;
      lists = read.lists;
      areaLights = read.areaLights;
      services = read.services;
      entities = read.entities;
      snapshotsSeen = read.snapshots;
      listsSession = sessionNo;
      listsAt = now();
      publish();
    } catch (err) {
      if (mine === turn) log.warn("could not read Home Assistant's lists", { reason: reasonOf(err) });
    }
  }

  /** Takes a session that has signed in as the kept one. Resolves once its name, who is signed in and the lists have been read. */
  function adopt(next: HaLink, address: string): Promise<void> {
    drop();
    const mine = turn;
    link = next;
    sessionNo++;
    tries = 0;
    next.onClose(() => {
      if (mine !== turn) return;
      link = null;
      cancelPing?.();
      cancelPing = null;
      cancelDaily?.();
      cancelDaily = null;
      log.info("lost the connection to Home Assistant");
      setHealth("not-answering");
      retryLater();
    });
    setHealth("connected");
    pingLater(mine);
    dailyLater(mine, address);
    return (async () => {
      try {
        const config = await next.call<{ location_name?: unknown; version?: unknown }>({ type: "get_config" });
        const user = await next.call<{ name?: unknown }>({ type: "auth/current_user" }).catch(() => null);
        if (mine !== turn) return;
        const name = typeof config?.location_name === "string" ? config.location_name.slice(0, 100) : null;
        const version = typeof config?.version === "string" ? config.version.slice(0, 40) : next.version || null;
        const who = typeof user?.name === "string" && user.name !== "" ? user.name.slice(0, 100) : null;
        const s = kept();
        if (s.address && (s.name !== name || s.version !== version || (s.auth && who !== null && s.auth.user !== who)))
          await deps.settings.update(homeAssistantArea, (v) => ({ ...v, name, version, auth: v.auth && who !== null ? { ...v.auth, user: who } : v.auth }));
      } catch (err) {
        log.warn("could not read Home Assistant's name", { reason: reasonOf(err) });
      }
      await readAll(next, mine);
      if (mine === turn) putBackLate();
    })();
  }

  async function connectKept(): Promise<void> {
    if (!started || !deps.available) return;
    connecting = true;
    try {
      await connectOnce();
    } finally {
      connecting = false;
    }
  }

  async function connectOnce(): Promise<void> {
    const s = kept();
    if (!s.address || !s.auth || health === "signed-out") return;
    drop();
    const mine = turn;
    const got = await accessFor(s.address);
    if (mine !== turn) return;
    if (!got.ok) {
      if (got.kind === "ended") {
        signedOut();
        return;
      }
      // Another certificate answered, or one that has ended: nothing was sent, and it is looked at again later, as Hue's bridge is.
      setHealth(HEALTH_OF[got.kind]);
      if (got.kind !== "missing") retryLater();
      return;
    }
    if (health === null || !TRIED_AGAIN[health]) setHealth("checking");
    const opened = await openLink({
      address: s.address,
      token: got.token,
      schedule: later,
      pin: kept().address === s.address ? kept().certificate : s.certificate,
    });
    if (mine !== turn) {
      if (opened.ok) opened.link?.close();
      return;
    }
    if (opened.ok && opened.link) {
      void adopt(opened.link, s.address);
      return;
    }
    if (!opened.ok && opened.failure.kind === "refused") {
      // An access token refused: the next try asks for a new one, and finds out whether the sign-in has ended.
      log.info("Home Assistant refused the access token");
      access = null;
    } else log.info("Home Assistant didn't answer", { reason: opened.ok ? "no session" : opened.failure.kind });
    setHealth(opened.ok ? "not-answering" : HEALTH_OF[opened.failure.kind]);
    retryLater();
  }

  /** The kept session, or the reason a step can't run. Never waits for a reconnect: nothing else waits for it. */
  function ready(): HaLink {
    const s = kept();
    if (!s.address || !s.auth) throw new Error(NOT_CONNECTED);
    if (link && health === "connected") return link;
    // Try again now, so the next step has a chance; this one is skipped.
    if (started && !connecting && health !== null && TRIED_AGAIN[health]) {
      tries = 0;
      void connectKept();
    }
    throw new Error(SKIPPED[health ?? "checking"]);
  }

  async function callService(current: HaLink, service: string, data: Record<string, unknown>, target?: Record<string, unknown>): Promise<void> {
    const [domain, name] = service.split(".", 2) as [string, string];
    try {
      await current.call({ type: "call_service", domain, service: name, service_data: data, ...(target ? { target } : {}) });
    } catch (err) {
      if (err instanceof HaRefusal) throw new Error(`Home Assistant refused it: ${err.message}`, { cause: err });
      if (err instanceof HaGone) throw new Error("Home Assistant stopped answering, so whether this step worked isn't known.", { cause: err });
      throw err;
    }
  }

  // ---------------------------------------------------------------- put back

  /**
   * Turns the snapshot scenes on, then deletes them. Never throws. Not answering: it waits for Home Assistant, as do
   * the scenes it couldn't send (LIGHT5-3). True when nothing is left waiting.
   */
  async function putBack(wait: PutBackWait): Promise<boolean> {
    const current = link;
    if (!current || health !== "connected") {
      log.info("a put back waits for Home Assistant to answer", { entities: wait.parts.length });
      latePutBacks.push({ wait, dueAt: now() });
      void persist();
      return false;
    }
    const left: Snapshot[] = [];
    for (const part of wait.parts) {
      const scene = part.scene;
      // Home Assistant answers "done" for a scene it hasn't got: after a reconnect, the lists read since say whether it still has it.
      const madeIn = snapshotSession.get(scene);
      snapshotSession.delete(scene);
      if (madeIn !== sessionNo && listsSession === sessionNo && !snapshotsSeen.has(scene)) {
        log.warn("couldn't put things back: Home Assistant lost the snapshot, as it does when it restarts or reloads its scenes", { scene });
        continue;
      }
      try {
        await current.call({ type: "call_service", domain: "scene", service: "turn_on", service_data: {}, target: { entity_id: scene } });
      } catch (err) {
        log.warn("couldn't put things back", { scene, reason: reasonOf(err) });
        // Refused (the scene has gone): trying again won't help. Not answering: tried when Home Assistant answers again.
        if (!(err instanceof HaRefusal)) {
          if (madeIn !== undefined) snapshotSession.set(scene, madeIn);
          left.push(part);
          continue;
        }
      }
      try {
        await current.call({ type: "call_service", domain: "scene", service: "delete", service_data: {}, target: { entity_id: scene } });
      } catch {
        // A scene left behind does no harm, and goes when Home Assistant restarts.
      }
    }
    if (left.length > 0) latePutBacks.push({ wait: { ...wait, parts: left }, dueAt: now() });
    void persist();
    return left.length === 0;
  }

  /** Writes what waits to be put back, so a restart still does it (LIGHT5-3). Never throws. */
  function persist(): Promise<void> {
    const list = [...putBacks.map((w) => keptOf(w, w.due)), ...latePutBacks.map(({ wait, dueAt }) => keptOf(wait, dueAt))].filter((k) => k.scenes.length > 0);
    return Promise.resolve()
      .then(() => deps.settings.update(lightsPutBackArea, (v) => ({ ...v, homeAssistant: list })))
      .catch((err: unknown) => log.warn("couldn't keep what to put back", { reason: reasonOf(err) }));
  }

  /** Everything waiting, put back now, in at most STOP_MS; what couldn't be stays on disk for the next start (LIGHT5-1). */
  async function putBackAllNow(): Promise<void> {
    const waiting = putBacks;
    putBacks = [];
    for (const w of waiting) w.cancel();
    if (waiting.length > 0 && link && health === "connected") {
      const done = new Set<PutBackWait>();
      let cancelWait: () => void = () => undefined;
      await Promise.race([
        Promise.all(waiting.map(async (w) => void ((await putBack(w)) && done.add(w)))),
        new Promise<void>((resolve) => (cancelWait = later(resolve, STOP_MS))),
      ]);
      cancelWait();
      // Still on their way when the time ran out: kept, in case they never got there.
      for (const w of waiting) if (!done.has(w) && !latePutBacks.some((l) => l.wait === w)) latePutBacks.push({ wait: w, dueAt: now() });
    } else for (const w of waiting) latePutBacks.push({ wait: w, dueAt: now() });
    await persist();
  }

  /** What an earlier run left to put back: done once Home Assistant answers, or at its time (LIGHT5-3). */
  function takeUpKept(): void {
    if (keptTaken) return;
    keptTaken = true;
    let saved: KeptHaPutBack[];
    try {
      saved = deps.settings.get(lightsPutBackArea).homeAssistant;
    } catch {
      return;
    }
    const at = now();
    for (const k of saved) {
      if (at - k.due > LATE_PUT_BACK_MS) continue;
      const w = waitOf(k);
      if (k.due <= at) latePutBacks.push({ wait: w, dueAt: k.due });
      else putBackAfter(w, k.due - at);
    }
  }

  /** After a reconnect: the put backs that came due meanwhile, if they aren't too old. */
  function putBackLate(): void {
    const due = latePutBacks;
    latePutBacks = [];
    for (const { wait, dueAt } of due) {
      if (now() - dueAt <= LATE_PUT_BACK_MS) void putBack(wait);
      else log.warn("didn't put things back: Home Assistant answered too long after the time", { entities: wait.parts.length });
    }
    if (due.length > 0) void persist();
  }

  function dropScenes(scenes: readonly string[]): void {
    for (const scene of scenes) snapshotSession.delete(scene);
    const current = link;
    if (!current) return;
    for (const scene of scenes)
      void current.call({ type: "call_service", domain: "scene", service: "delete", service_data: {}, target: { entity_id: scene } }).catch(() => undefined);
  }

  /** The entities a step changes, for its put back: a light, an area's lights, or an action's targets. */
  async function entitiesOf(step: HaStep, current: HaLink): Promise<string[]> {
    if (step.what === "action") return step.targets.map((t) => t.id);
    if (step.what !== "lights" || !step.target) return [];
    if (step.target.kind === "light") return [step.target.id];
    if (!lists) await readAll(current, turn);
    return areaLights.get(step.target.id) ?? [];
  }

  /**
   * Before a change to `entities`: earlier put backs that touch them are taken over (with `keep`) or dropped.
   * Gives what was taken over.
   */
  function takeOver(entityIds: readonly string[], keep: boolean): PutBackWait | null {
    // LIGHT5-2: only these entities' snapshots move or go; the rest of an earlier put back stays at its time.
    const taken: Snapshot[] = [];
    for (const w of putBacks) {
      const mine = w.parts.filter((p) => entityIds.includes(p.entity));
      if (mine.length === 0) continue;
      taken.push(...mine);
      w.parts = w.parts.filter((p) => !entityIds.includes(p.entity));
    }
    if (taken.length === 0) return null;
    for (const w of putBacks) if (w.parts.length === 0) w.cancel();
    putBacks = putBacks.filter((w) => w.parts.length > 0);
    void persist();
    if (!keep) {
      dropScenes(taken.map((p) => p.scene));
      return null;
    }
    return { parts: taken, due: 0, cancel: () => undefined };
  }

  async function preparePutBack(step: HaStep, current: HaLink): Promise<PutBackWait | null> {
    const changed = await entitiesOf(step, current);
    if (changed.length === 0) return null;
    // LIGHT5-2: a flash ends as the lights were, so an earlier put back of them still stands.
    if (step.what === "lights" && step.do === "flash") return null;
    const wanted = step.putBack.on && haCanPutBack(step);
    const taken = takeOver(changed, wanted);
    if (!wanted) return null;
    const wait: PutBackWait = taken ?? { parts: [], due: 0, cancel: () => undefined };
    const fresh = changed.filter((e) => !wait.parts.some((p) => p.entity === e));
    try {
      const made = await Promise.all(
        fresh.map(async (entity) => {
          const sceneId = `${PUT_BACK_PREFIX.slice("scene.".length)}${now().toString(36)}_${++sceneCount}`;
          await current.call({ type: "call_service", domain: "scene", service: "create", service_data: { scene_id: sceneId, snapshot_entities: [entity] } });
          snapshotSession.set(`scene.${sceneId}`, sessionNo);
          return { entity, scene: `scene.${sceneId}` };
        }),
      );
      wait.parts.push(...made);
    } catch (err) {
      // Nothing is changed; a snapshot made before the failure is left in Home Assistant, where it does no harm.
      if (err instanceof HaRefusal) throw new Error(`Home Assistant couldn't note how things were, so nothing was changed: ${err.message}`, { cause: err });
      throw new Error(NOT_ANSWERING, { cause: err });
    }
    return wait.parts.length > 0 ? wait : null;
  }

  function putBackAfter(wait: PutBackWait, ms: number): void {
    wait.due = now() + ms;
    wait.cancel = later(() => {
      putBacks = putBacks.filter((w) => w !== wait);
      void putBack(wait);
    }, ms);
    putBacks.push(wait);
    void persist();
  }

  // ---------------------------------------------------------------- the step

  function stepCall(step: HaStep): { service: string; data: Record<string, unknown>; target?: Record<string, unknown>; words: string } | null {
    switch (step.what) {
      case "lights": {
        if (!step.target) return null;
        const target = step.target.kind === "area" ? { area_id: step.target.id } : { entity_id: step.target.id };
        const who = step.target.name || step.target.id;
        switch (step.do) {
          case "on":
            return { service: "light.turn_on", data: { transition: step.fadeSeconds }, target, words: `turned on ${who}` };
          case "off":
            return { service: "light.turn_off", data: { transition: step.fadeSeconds }, target, words: `turned off ${who}` };
          case "flash":
            return { service: "light.turn_on", data: { flash: step.flash }, target, words: `flashed ${who}` };
          case "colour": {
            const kelvin = whiteKelvin(step.colour);
            const colour = kelvin !== null ? { color_temp_kelvin: kelvin } : { rgb_color: hexToRgb(step.colour) };
            return {
              service: "light.turn_on",
              // 0% is the dimmest, as on Hue: brightness_pct 0 would turn the lights off (HA5-3), and brightness 1 of 255
              // is the dimmest Home Assistant has.
              data: { ...colour, ...(step.brightness === 0 ? { brightness: 1 } : { brightness_pct: step.brightness }), transition: step.fadeSeconds },
              target,
              words: `set ${who} to ${step.colour} at ${step.brightness === 0 ? "the dimmest" : `${step.brightness}%`}`,
            };
          }
        }
        return null;
      }
      case "scene":
        return step.scene
          ? {
              service: "scene.turn_on",
              data: { transition: step.fadeSeconds },
              target: { entity_id: step.scene.id },
              words: `turned on the scene ${step.scene.name}`,
            }
          : null;
      case "script":
        return step.script
          ? // script.turn_on starts it and doesn't wait for its end (research 19); the next step goes on meanwhile.
            { service: "script.turn_on", data: {}, target: { entity_id: step.script.id }, words: `started the script ${step.script.name}` }
          : null;
      case "action":
        return step.action
          ? {
              service: step.action.id,
              data: step.data,
              ...(step.targets.length > 0 ? { target: { entity_id: step.targets.map((t) => t.id) } } : {}),
              words: `ran ${step.action.name || step.action.id}`,
            }
          : null;
    }
  }

  const action: ActionDefinition<HaStep> = {
    name: HA_ACTION,
    label: "Home Assistant",
    timeoutMs: 10_000,
    outsideEffects: true,
    parse(params) {
      const parsed = haStepSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${issue?.path.join(".") || "The step"}: ${issue?.message ?? "it can't be read."}`);
      }
      return parsed.data;
    },
    // A scene, script or action step from a file or an assistant is held by the engine itself until it is looked at
    // (protocol needs-look.ts, HA5-2): it never gets here.
    problem: () => (kept().auth && deps.available ? null : NOT_CONNECTED),
    async run(step: HaStep, ctx: ActionContext) {
      if (!deps.available) throw new Error(OFF);
      const call = stepCall(step);
      if (!call) throw new Error("The step isn't finished: choose what it changes.");
      const current = ready();
      const wait = await preparePutBack(step, current);
      try {
        await callService(current, call.service, call.data, call.target);
      } catch (err) {
        // Nothing changed for sure only after a refusal (lesson 11); a snapshot is still put back after the time.
        if (wait) putBackAfter(wait, putBackMs(step.putBack));
        throw err;
      }
      if (wait) putBackAfter(wait, putBackMs(step.putBack));
      ctx.note(`Home Assistant ${call.words}${wait ? `, put back after ${step.putBack.after} ${step.putBack.unit}` : ""}`);
    },
  };

  // ---------------------------------------------------------------- signing in

  function endSignIn(why: string | null): void {
    signInRun++;
    signIn?.cancelTimer();
    signIn?.door.close();
    signIn = null;
    signInProblem = why;
  }

  /** The browser is back from Home Assistant. What this returns is said on its page; the windows hear it from the state. */
  async function finishSignIn(returned: Returned, mine: number): Promise<{ title: string; text: string }> {
    const didNot = (why: string): { title: string; text: string } => {
      if (mine === signInRun) {
        endSignIn(why);
        publish();
      }
      return page("You're not signed in to Home Assistant", why);
    };
    const waiting = signIn;
    if (mine !== signInRun || !waiting) return didNot(SIGN_IN.replaced);
    if (!returned) return didNot(SIGN_IN.declined);
    waiting.cancelTimer();
    const { address, verifier, pin } = waiting;
    const traded = await tradeCode(address, returned.code, verifier, pin);
    if (!traded.ok) {
      log.info("Home Assistant didn't trade the code", { kind: traded.kind });
      return didNot(traded.kind === "ended" ? "Home Assistant didn't take the sign-in back from ShowSteward. Try again." : traded.reason);
    }
    const refresh = traded.refresh;
    deps.registerSecret(traded.access);
    if (refresh) deps.registerSecret(refresh);
    const throwAway = (): void => {
      if (refresh) void revokeSignIn(address, refresh, pin);
    };
    if (mine !== signInRun) {
      throwAway();
      return didNot(SIGN_IN.replaced);
    }
    if (!refresh) return didNot(SIGN_IN.declined);
    const opened = await openLink({ address, token: traded.access, schedule: later, pin });
    if (!opened.ok || !opened.link || mine !== signInRun) {
      if (opened.ok) opened.link?.close();
      throwAway();
      return didNot(mine === signInRun ? SIGN_IN.noSession : SIGN_IN.replaced);
    }
    const session = opened.link;
    // The sign-in this one replaces: ended in its Home Assistant, as far as it answers, over the certificate it was made with.
    const old = heldSignIn(await deps.secrets.get(HA_SECRET).catch(() => null));
    const before = kept();
    const oldPin = old && before.address === old.address && (before.certificate?.fingerprint ?? null) === old.pin ? before.certificate : null;
    try {
      // The sign-in, with the certificate it was made over (lesson 205): kept together, in one write.
      await deps.secrets.set(HA_SECRET, keepSignIn(address, refresh, pin));
    } catch (err) {
      session.close();
      throwAway();
      log.warn("couldn't keep Home Assistant's sign-in", { reason: reasonOf(err) });
      return didNot(SIGN_IN.noStore);
    }
    // An old sign-in held for a certificate no longer known is not sent anywhere: it ends when unused for 90 days.
    if (old && old.refresh !== refresh && (old.pin === null || oldPin !== null)) void revokeSignIn(old.address, old.refresh, oldPin);
    if (mine !== signInRun) {
      session.close();
      return didNot(SIGN_IN.replaced);
    }
    // A new Home Assistant, or another user: the old lists don't hold.
    forgetLists();
    noteAccess(address, traded, pin);
    await deps.settings.update(homeAssistantArea, () => ({
      address,
      name: null,
      version: opened.version || waiting.version || null,
      auth: { kind: "signed-in" as const, user: null, madeAt: now() },
      certificate: pin,
    }));
    trusted.delete(address);
    endSignIn(null);
    health = null;
    log.info("signed in to Home Assistant", { address: shortAddress(address) });
    await adopt(session, address);
    publish();
    return page("You're signed in to Home Assistant", "You can close this page and go back to ShowSteward.");
  }

  // ---------------------------------------------------------------- the page

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      started = true;
      const off = deps.settings.subscribe(homeAssistantArea, () => publish());
      // An earlier copy's long-lived token: that way in is gone (decision record 63).
      void deps.secrets.delete(OLD_TOKEN_SECRET).catch(() => undefined);
      takeUpKept();
      void connectKept();
      return async () => {
        started = false;
        off();
        // LIGHT5-1: things go back before the connection closes, whichever of this and stop() comes first.
        await putBackAllNow();
        endSignIn(null);
        drop();
      };
    },

    async stop() {
      await putBackAllNow();
      started = false;
      endSignIn(null);
      drop();
    },

    async find() {
      if (!deps.available) return state();
      finding = { phase: "looking", found: finding.found };
      publish();
      const found: HaFound[] = [];
      // What any device on the network says it is: shown as it is, and never plain http away from home.
      const add = (f: HaFound): void => {
        if (!addressRefusal(f.address) && !found.some((x) => x.address === f.address)) found.push(f);
      };
      if (deps.pretend) {
        const address = normaliseAddress(deps.pretend);
        if (address) {
          const checked = await openLink({ address, token: null, schedule: later, timeoutMs: FIND_MS });
          add({ name: "Home", address, version: checked.ok ? checked.version : "" });
        }
      }
      if (deps.browse) {
        try {
          for (const s of await deps.browse("_home-assistant._tcp", FIND_MS)) {
            const address =
              normaliseAddress(s.txt.internal_url ?? "") ??
              normaliseAddress(s.txt.base_url ?? "") ??
              (s.addresses[0] ? normaliseAddress(`http://${s.addresses[0]}:${s.port}`) : null);
            if (address) add({ name: (s.txt.location_name || s.instance).slice(0, 100), address, version: (s.txt.version ?? "").slice(0, 40) });
          }
        } catch (err) {
          log.warn("looking for Home Assistant on the network failed", { reason: reasonOf(err) });
        }
      }
      finding = { phase: "done", found: found.slice(0, 20) };
      publish();
      return state();
    },

    async check(typed) {
      if (!deps.available) return { ok: false, address: null, version: null, reason: OFF, certificate: null };
      const address = normaliseAddress(typed);
      if (!address) return { ok: false, address: null, version: null, reason: BAD_ADDRESS, certificate: null };
      const refused = addressRefusal(address);
      if (refused) return { ok: false, address, version: null, reason: refused, certificate: null };
      const opened = await openLink({ address, token: null, schedule: later, pin: pinFor(address) });
      if (opened.ok) return { ok: true, address, version: opened.version || null, reason: null, certificate: null };
      log.info("no Home Assistant at that address", { kind: opened.failure.kind });
      const offer = await offerFor(address, opened.failure);
      return { ok: false, address, version: null, reason: offer.reason, certificate: offer.certificate };
    },

    async trust(typed, fingerprint) {
      const no = (address: string | null, reason: string, certificate: HaCertificate | null = null): HaCheckResult => ({
        ok: false,
        address,
        version: null,
        reason,
        certificate,
      });
      if (!deps.available) return no(null, OFF);
      const address = normaliseAddress(typed);
      if (!address) return no(null, BAD_ADDRESS);
      // Only a Home Assistant at home: away from home, a certificate any PC trusts (or Home Assistant Cloud) is the way.
      if (!address.startsWith("https://") || !isHomeNetwork(address))
        return no(
          address,
          `ShowSteward trusts a certificate of your own only for an https address on your home network. Use your Home Assistant Cloud address, or an address with a certificate this PC trusts.`,
        );
      const seen = await peekCertificate(address, later);
      if (!seen) return no(address, `Nothing answered at ${shortAddress(address)}. Check the address, and that Home Assistant is running.`);
      if (seen.validTo !== null && seen.validTo <= now())
        return no(
          address,
          `The certificate of ${shortAddress(address)} has ended, so ShowSteward can't trust it. Make Home Assistant a new one, then try again.`,
        );
      // Only the certificate the streamer was shown (lesson 106): another one now is shown in its place, never trusted.
      if (seen.pin.fingerprint !== fingerprint) {
        const before = pinFor(address);
        log.warn("a different certificate answered at Home Assistant's address than the one shown, so it wasn't trusted");
        return no(address, `The certificate at ${shortAddress(address)} changed after it was shown to you, so it wasn't trusted. Check this one.`, {
          fingerprint: seen.pin.fingerprint,
          name: seen.name,
          validTo: seen.validTo,
          changed: before !== null && before.fingerprint !== seen.pin.fingerprint,
        });
      }
      // It must be Home Assistant answering over that certificate, as check() asks.
      const opened = await openLink({ address, token: null, schedule: later, pin: seen.pin });
      if (!opened.ok) {
        log.info("no Home Assistant behind the certificate to trust", { kind: opened.failure.kind });
        return no(address, opened.failure.reason);
      }
      noteTrusted(address, seen.pin);
      log.info("trusted Home Assistant's own certificate", { address: shortAddress(address) });
      return { ok: true, address, version: opened.version || null, reason: null, certificate: null };
    },

    async signIn(typed) {
      const no = (reason: string): HaSignInResult => ({ ok: false, url: null, reason });
      if (!deps.available) return no(OFF);
      const address = normaliseAddress(typed);
      if (!address) return no(BAD_ADDRESS);
      const refused = addressRefusal(address);
      if (refused) return no(refused);
      endSignIn(null);
      const mine = signInRun;
      publish();
      // A certificate of its own goes with the sign-in from here to the end (lesson 106).
      const pin = pinFor(address);
      const checked = await openLink({ address, token: null, schedule: later, pin });
      if (mine !== signInRun) return no(SIGN_IN.replaced);
      if (!checked.ok) return no(checked.failure.reason);
      if (!versionAtLeast(checked.version, HA_SIGN_IN_VERSION))
        return no(
          `This Home Assistant is ${checked.version ? `version ${checked.version}` : "an older version"}. Signing in needs ${HA_SIGN_IN_VERSION} or newer, so update Home Assistant first.`,
        );
      let door: BrowserReturn;
      try {
        door = await openBrowserReturn({ path: HA_RETURN_PATH, onReturn: (returned) => finishSignIn(returned, mine) });
      } catch {
        return no(SIGN_IN.noDoor);
      }
      if (mine !== signInRun) {
        door.close();
        return no(SIGN_IN.replaced);
      }
      const pkce = makePkce();
      const cancelTimer = later(() => {
        if (mine !== signInRun) return;
        endSignIn(SIGN_IN.late);
        publish();
      }, SIGN_IN_MS);
      signIn = { address, pin, version: checked.version, verifier: pkce.verifier, door, endsAt: now() + SIGN_IN_MS, cancelTimer };
      publish();
      log.info("signing in to Home Assistant in the browser", { address: shortAddress(address) });
      return { ok: true, url: authorizeUrl(address, door.port, door.state, pkce.challenge), reason: null };
    },

    cancelSignIn() {
      endSignIn(null);
      publish();
      return state();
    },

    async moveTo(typed) {
      const no = (reason: string, certificate: HaCertificate | null = null): HaMoveResult => ({ ok: false, same: false, reason, certificate });
      if (!deps.available) return no(OFF);
      const address = normaliseAddress(typed);
      if (!address) return no(BAD_ADDRESS);
      const refused = addressRefusal(address);
      if (refused) return no(refused);
      const s = kept();
      if (!s.address || !s.auth) return no(NOT_CONNECTED);
      const pin = pinFor(address);
      const checked = await openLink({ address, token: null, schedule: later, pin });
      if (!checked.ok) {
        // A certificate this PC doesn't trust, or not the one trusted: offered, as check() does.
        const offer = await offerFor(address, checked.failure);
        return no(offer.reason, offer.certificate);
      }
      // A new address: signed in to again, always. Nothing of the sign-in in use is sent there.
      if (address !== s.address) return { ok: true, same: false, reason: null, certificate: null };
      // The same address and the same certificate: only connect again. A certificate trusted since goes the long way,
      // so the sign-in is kept with it only once its Home Assistant has taken the sign-in over it.
      if ((pin?.fingerprint ?? null) === (s.certificate?.fingerprint ?? null)) {
        tries = 0;
        if (health !== "connected") await connectKept();
        const ended = health === "signed-out" || health === "missing-key";
        return { ok: true, same: !ended, reason: null, certificate: null };
      }
      const got = await accessFor(address, true, true);
      if (!got.ok) {
        if (got.kind === "unreachable") return no(`Nothing answered at ${shortAddress(address)} as Home Assistant. Check the address.`);
        if (got.kind === "different")
          return no(
            `${shortAddress(address)} answered with another certificate than the one you trusted, so ShowSteward sent nothing. Check the address again.`,
          );
        if (got.kind === "store") return no("This PC's secure store couldn't be read. Try again.");
        if (got.kind === "certificate-ended" || got.kind === "certificate-early") return no(outOfDateReason(got.kind, address));
        // The sign-in has ended, or isn't for this address: sign in again.
        return { ok: true, same: false, reason: null, certificate: null };
      }
      const opened = await openLink({ address, token: got.token, schedule: later, pin });
      if (!opened.ok || !opened.link) return no(opened.ok ? SIGN_IN.noSession : opened.failure.reason);
      log.info("Home Assistant answers over the certificate trusted now", { address: shortAddress(address) });
      try {
        const held = heldSignIn(await deps.secrets.get(HA_SECRET));
        if (held) await deps.secrets.set(HA_SECRET, keepSignIn(address, held.refresh, pin));
      } catch (err) {
        opened.link.close();
        log.warn("couldn't keep Home Assistant's sign-in", { reason: reasonOf(err) });
        return no(SIGN_IN.noStore);
      }
      await deps.settings.update(homeAssistantArea, (v) => ({ ...v, address, version: opened.version || v.version, certificate: pin }));
      trusted.delete(address);
      health = null;
      await adopt(opened.link, address);
      publish();
      return { ok: true, same: true, reason: null, certificate: null };
    },

    async disconnect() {
      const waiting = putBacks;
      putBacks = [];
      latePutBacks = [];
      for (const w of waiting) w.cancel();
      void persist();
      endSignIn(null);
      drop();
      let held: HeldSignIn | null = null;
      try {
        held = heldSignIn(await deps.secrets.get(HA_SECRET));
      } catch (err) {
        log.warn("couldn't read Home Assistant's sign-in to end it", { reason: reasonOf(err) });
      }
      // Ended in Home Assistant first, so nothing is left there that ShowSteward has forgotten; only over the certificate
      // the sign-in was made with, never one written into the settings since.
      const s = kept();
      const pin = held && s.address === held.address && (s.certificate?.fingerprint ?? null) === held.pin ? s.certificate : null;
      const signedOutThere = held !== null && (held.pin === null || pin !== null) ? await revokeSignIn(held.address, held.refresh, pin) : false;
      if (held !== null && !signedOutThere) log.info("Home Assistant didn't answer, so the sign-in is still listed there");
      try {
        await deps.secrets.delete(HA_SECRET);
      } catch (err) {
        log.warn("couldn't delete Home Assistant's sign-in", { reason: reasonOf(err) });
      }
      await deps.settings.update(homeAssistantArea, () => ({ address: null, name: null, version: null, auth: null, certificate: null }));
      trusted.clear();
      access = null;
      health = null;
      forgetLists();
      publish();
      return { signedOutThere };
    },

    async refresh() {
      if (!deps.available || !kept().auth) return state();
      if (link && health === "connected") await readAll(link, turn);
      else {
        tries = 0;
        await connectKept();
      }
      return state();
    },

    async tryLight(entityId) {
      try {
        const current = ready();
        await callService(current, "light.turn_on", { flash: "short" }, { entity_id: entityId });
        return { ok: true, reason: null };
      } catch (err) {
        return { ok: false, reason: reasonOf(err).replace(", so this step was skipped", "") };
      }
    },

    async actions() {
      if (!services && link && health === "connected") await readAll(link, turn);
      return { actions: services ? actionsOf(services) : [], entities };
    },

    action,
  };
}
