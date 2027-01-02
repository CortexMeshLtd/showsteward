/**
 * Twitch sign-in and tokens for two account slots: the streamer ("broadcaster") and an optional
 * bot account ("bot", decision record 27). Device code sign-in with a public client ID and no
 * client secret; tokens only in the secret store; single-flight refresh per slot; validation at
 * start and hourly, as Twitch requires; permissions per feature.
 *
 * Other modules (Helix and EventSub clients, task 2.2) use it as a TwitchTokenProvider:
 *
 *   const token = await auth.getAccessToken("broadcaster");
 *   let response = await call(token);
 *   if (response.status === 401) response = await call(await auth.reportUnauthorized("broadcaster", token));
 *
 * (Leave a 401 whose message says "missing scope" alone: that is a permission, not a lapsed session.)
 */
import {
  isTwitchActivationUrl,
  TWITCH_SLOTS,
  type TwitchAccount,
  type TwitchAuthState,
  type TwitchFeature,
  type TwitchSignIn,
  type TwitchSlot,
  type TwitchSlotState,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { systemSchedule, type Clock, type HttpClient, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { twitchArea, type TwitchAccountFacts } from "./area.js";
import { NO_CLIENT_ID_REASON } from "./client-id.js";
import { fetchUserInfo, pollDeviceFlow, refreshTokens, revokeToken, startDeviceFlow, validateToken, type ReceivedTokens } from "./oauth.js";
import { featuresFor, SLOT_FEATURES, scopesToRequest } from "./scopes.js";
import { createSessionStore, type StoredSession } from "./store.js";

/** Twitch: "validate ... when it starts and on an hourly basis thereafter". */
export const VALIDATE_INTERVAL_MS = 60 * 60 * 1000;
/** After Twitch could not be reached, check again this soon. */
export const VALIDATE_RETRY_MS = 5 * 60 * 1000;
/** RFC 8628: on "slow_down", poll this much less often. */
const SLOW_DOWN_STEP_MS = 5_000;

export const REASONS = {
  ended:
    "Twitch ended this sign-in. That happens after 30 days without using ShowSteward, after a password change, or when ShowSteward is disconnected in your Twitch settings.",
  otherApp: "This sign-in was made for a different copy of ShowSteward.",
  missing: "ShowSteward could not find the saved sign-in on this computer.",
  unreadable: "ShowSteward could not read the saved sign-in from your computer's password store.",
  codeExpired: "The code ran out before it was approved. Start again to get a new one.",
  denied: "The request was declined on Twitch, so nothing was connected.",
  noAnswer: "Twitch did not answer while finishing the sign-in. Try again.",
  notSaved: "ShowSteward could not save the sign-in in your computer's password store, so it was not kept. Try again.",
  rejected: "Twitch did not accept the sign-in. Try again in a minute.",
  badClientId: "Twitch did not recognise ShowSteward, so sign-in cannot start. Please report this.",
  offline: "ShowSteward could not reach Twitch. Check your internet connection and try again.",
} as const;

export type TwitchAuthErrorCode =
  /** No client ID in this copy, so there is no Twitch sign-in at all. */
  | "unavailable"
  | "signed-out"
  /** The session ended on Twitch's side; `message` says why. */
  | "needs-sign-in"
  /** Twitch could not be reached. Nothing changed; try again. */
  | "network"
  /** Twitch answered with an error that is not about the session. */
  | "twitch-error"
  /** The OS password store failed. */
  | "storage";

/** The only error this module throws. Messages are plain words for a person and never hold a token. */
export class TwitchAuthError extends Error {
  readonly code: TwitchAuthErrorCode;
  readonly slot: TwitchSlot | null;
  constructor(code: TwitchAuthErrorCode, message: string, slot: TwitchSlot | null = null) {
    super(message);
    this.name = "TwitchAuthError";
    this.code = code;
    this.slot = slot;
  }
}

/** What later Twitch clients need. Nothing here changes when they arrive. */
export interface TwitchTokenProvider {
  /** The client ID to send in the Client-Id header; null when Twitch is unavailable. */
  readonly clientId: string | null;
  /** A usable access token, refreshed first when it has run out. Throws TwitchAuthError. */
  getAccessToken(slot: TwitchSlot): Promise<string>;
  /**
   * Twitch answered 401 to `rejectedToken`. Refreshes once (shared with any other caller doing
   * the same) and returns the token to retry with. If the session has ended, throws "needs-sign-in".
   */
  reportUnauthorized(slot: TwitchSlot, rejectedToken: string): Promise<string>;
  /** Whether the slot's current permissions cover a feature. */
  hasFeature(slot: TwitchSlot, feature: TwitchFeature): boolean;
  /**
   * Whether the slot holds at least one of these scopes. For a call Twitch allows with any of
   * several scopes, so it keeps working while its feature lacks a scope added later.
   */
  hasAnyScope(slot: TwitchSlot, scopes: readonly string[]): boolean;
}

export type SignInFailure = "cancelled" | "denied" | "expired" | "rejected" | "network" | "storage" | "wrong-account" | "same-account";
export type SignInOutcome = { ok: true; account: TwitchAccount } | { ok: false; failure: SignInFailure; message: string };

export interface StartedSignIn extends TwitchSignIn {
  /** Settles when the sign-in finishes, fails or is cancelled. Never rejects. */
  done: Promise<SignInOutcome>;
}

export interface TwitchAuth extends TwitchTokenProvider {
  /** Loads saved sessions (settings must be open), then checks them with Twitch in the background. */
  start(): Promise<void>;
  /** Stops timers and any sign-in in progress. Sessions stay saved. */
  stop(): void;
  state(): TwitchAuthState;
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: (state: TwitchAuthState) => void): () => void;
  /**
   * Starts a device code sign-in and returns the code and link to show. A signed-in slot keeps
   * working until the new sign-in succeeds (adding permissions). Replaces an earlier sign-in in
   * progress for the same slot. Throws TwitchAuthError when it cannot start.
   */
  signIn(slot: TwitchSlot, features?: readonly TwitchFeature[], options?: { switchAccount?: boolean }): Promise<StartedSignIn>;
  cancelSignIn(slot: TwitchSlot): void;
  /** Forgets the slot's tokens (and asks Twitch to revoke them). */
  signOut(slot: TwitchSlot): Promise<void>;
  /** For the health registry: never a failure; a lapsed session or an unreachable Twitch is degraded. */
  health(): HealthStatus;
}

export interface TwitchAuthDeps {
  /** From resolveTwitchClientId(). null: Twitch sign-in is unavailable, with a plain reason. */
  clientId: string | null;
  secrets: SecretStore;
  /** Must be open before start(); the `twitch` area (twitchArea) must be registered. */
  settings: Settings;
  http: HttpClient;
  clock: Clock;
  logger: Logger;
  /** diagnostics.registerSecret: every token is registered before anything else sees it. */
  registerSecret: (value: string) => void;
  schedule?: Schedule;
}

interface Pending {
  scopes: string[];
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresAt: number;
  intervalMs: number;
  adding: boolean;
  cancelTimer: (() => void) | null;
  resolve: (outcome: SignInOutcome) => void;
}

interface SlotRuntime {
  session: StoredSession | null;
  facts: TwitchAccountFacts | null;
  pending: Pending | null;
  /** Why the last sign-in attempt did not finish, or why a session could not be loaded. */
  notice: string | null;
  /** Bumped whenever the session is replaced or ended, so late answers for an old session are dropped. */
  gen: number;
  refreshing: Promise<StoredSession> | null;
  checking: Promise<void> | null;
  cancelCheck: (() => void) | null;
  /** The last check could not reach Twitch. */
  unchecked: boolean;
  /** The last password store write asked for (write()). */
  writing: Promise<void>;
  /** How often this slot was signed out, so a sign-in being kept meanwhile knows it lost. */
  signOuts: number;
}

const OTHER: Record<TwitchSlot, TwitchSlot> = { broadcaster: "bot", bot: "broadcaster" };
const SLOT_WORDS: Record<TwitchSlot, string> = { broadcaster: "channel account", bot: "bot account" };

const fallbackActivationUrl = (userCode: string): string => `https://www.twitch.tv/activate?public=true&device-code=${encodeURIComponent(userCode)}`;

export function createTwitchAuth(deps: TwitchAuthDeps): TwitchAuth {
  const { clientId, http, clock } = deps;
  const log = deps.logger.child("twitch-auth");
  const schedule = deps.schedule ?? systemSchedule;
  const store = createSessionStore(deps.secrets, deps.registerSecret);
  const now = (): number => clock.now().getTime();
  const listeners = new Set<(state: TwitchAuthState) => void>();
  const slots = {} as Record<TwitchSlot, SlotRuntime>;
  for (const slot of TWITCH_SLOTS) {
    slots[slot] = {
      session: null,
      facts: null,
      pending: null,
      notice: null,
      gen: 0,
      refreshing: null,
      checking: null,
      cancelCheck: null,
      unchecked: false,
      writing: Promise.resolve(),
      signOuts: 0,
    };
  }
  let started = false;

  // ------------------------------------------------------------ state

  const signedIn = (s: SlotRuntime): boolean => s.session !== null && s.facts !== null && s.facts.lapsed === null;

  function slotState(slot: TwitchSlot): TwitchSlotState {
    const s = slots[slot];
    const account = s.facts ? { userId: s.facts.userId, login: s.facts.login, displayName: s.facts.displayName } : null;
    const status = signedIn(s) ? "signed-in" : s.pending ? "awaiting-approval" : s.facts?.lapsed ? "needs-sign-in" : "signed-out";
    const { granted, missing } = featuresFor(slot, signedIn(s) ? s.session!.scopes : []);
    return {
      slot,
      status,
      account: status === "signed-in" || status === "needs-sign-in" ? account : null,
      signIn: s.pending
        ? { userCode: s.pending.userCode, verificationUri: s.pending.verificationUri, expiresAt: s.pending.expiresAt, adding: s.pending.adding }
        : null,
      reason: s.notice ?? s.facts?.lapsed ?? null,
      granted,
      missing,
      validatedAt: signedIn(s) ? s.facts!.validatedAt : null,
      signedInAt: status === "signed-in" || status === "needs-sign-in" ? (s.facts?.signedInAt ?? null) : null,
      broadcasterType: status === "signed-in" || status === "needs-sign-in" ? (s.facts?.broadcasterType ?? null) : null,
    };
  }

  function state(): TwitchAuthState {
    return {
      available: clientId !== null,
      unavailableReason: clientId === null ? NO_CLIENT_ID_REASON : null,
      broadcaster: slotState("broadcaster"),
      bot: slotState("bot"),
    };
  }

  function emit(): void {
    if (listeners.size === 0) return;
    const current = state();
    for (const listener of [...listeners]) {
      try {
        listener(current);
      } catch (err) {
        log.error("a Twitch sign-in listener failed", { error: err });
      }
    }
  }

  function saveFacts(slot: TwitchSlot): void {
    const facts = slots[slot].facts;
    deps.settings
      .update(twitchArea, (current) => ({ ...current, accounts: { ...current.accounts, [slot]: facts } }))
      .catch((err: unknown) => log.warn("could not save Twitch account details", { slot, error: err }));
  }

  // ------------------------------------------------------------ session end, refresh, validation

  function stopChecks(s: SlotRuntime): void {
    s.cancelCheck?.();
    s.cancelCheck = null;
    s.unchecked = false;
  }

  function scheduleCheck(slot: TwitchSlot, ms: number): void {
    const s = slots[slot];
    s.cancelCheck?.();
    s.cancelCheck = schedule(() => {
      s.cancelCheck = null;
      void check(slot);
    }, ms);
  }

  /** One password store write at a time for each slot, in the order asked: a save under way can't land after a sign-out's delete. */
  function write(slot: TwitchSlot, job: () => Promise<void>): Promise<void> {
    const s = slots[slot];
    const run = s.writing.then(job);
    s.writing = run.catch(() => undefined);
    return run;
  }

  /** The session ended on Twitch's side: forget the tokens, keep who it was, and say why. */
  async function lapse(slot: TwitchSlot, reason: string): Promise<void> {
    const s = slots[slot];
    s.gen++;
    s.session = null;
    stopChecks(s);
    if (s.facts) s.facts = { ...s.facts, lapsed: reason };
    else s.notice = reason;
    log.info("Twitch session ended; sign-in needed", { slot });
    saveFacts(slot);
    emit();
    // Not if a new sign-in was kept while this waited its turn.
    await write(slot, async () => {
      if (s.session === null) await store.remove(slot);
    }).catch((err: unknown) => log.warn("could not remove an ended Twitch session", { slot, error: err }));
  }

  const notSignedIn = (slot: TwitchSlot): TwitchAuthError => {
    const lapsed = slots[slot].facts?.lapsed;
    return lapsed
      ? new TwitchAuthError("needs-sign-in", lapsed, slot)
      : new TwitchAuthError("signed-out", `The ${SLOT_WORDS[slot]} is not signed in to Twitch.`, slot);
  };
  const unavailable = (): TwitchAuthError => new TwitchAuthError("unavailable", NO_CLIENT_ID_REASON);

  async function doRefresh(slot: TwitchSlot): Promise<StoredSession> {
    const s = slots[slot];
    const session = s.session;
    if (clientId === null) throw unavailable();
    if (!session) throw notSignedIn(slot);
    const gen = s.gen;
    let result;
    try {
      result = await refreshTokens(http, clientId, session.refreshToken);
    } catch {
      throw new TwitchAuthError("network", REASONS.offline, slot);
    }
    if (s.gen !== gen) {
      // Signed out or replaced meanwhile: nobody will use what Twitch just gave.
      if (result.kind === "tokens") void revokeToken(http, clientId, result.tokens.accessToken).catch(() => undefined);
      throw notSignedIn(slot);
    }
    if (result.kind === "invalid") {
      await lapse(slot, REASONS.ended);
      throw new TwitchAuthError("needs-sign-in", REASONS.ended, slot);
    }
    if (result.kind === "error") throw new TwitchAuthError("twitch-error", "Twitch could not renew the sign-in just now. Try again shortly.", slot);
    const next = toSession(result.tokens, session.scopes);
    // In memory first: callers get the new token even if the password store write fails. The old
    // refresh token is spent, so a failed write means signing in again after a restart.
    s.session = next;
    await write(slot, async () => {
      if (s.gen === gen) await store.save(slot, next);
    }).catch((err: unknown) => log.warn("could not save a renewed Twitch session", { slot, error: err }));
    if (s.gen !== gen) throw notSignedIn(slot); // signed out or replaced during the save
    log.debug("Twitch session renewed", { slot });
    emit();
    return next;
  }

  function toSession(tokens: ReceivedTokens, fallbackScopes: string[]): StoredSession {
    deps.registerSecret(tokens.accessToken);
    deps.registerSecret(tokens.refreshToken);
    return {
      clientId: clientId!,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresIn === null ? null : now() + tokens.expiresIn * 1000,
      scopes: tokens.scopes.length > 0 ? tokens.scopes : fallbackScopes,
    };
  }

  /** Single flight: every caller during one refresh shares it. */
  function refresh(slot: TwitchSlot): Promise<StoredSession> {
    const s = slots[slot];
    if (s.refreshing) return s.refreshing;
    const running = doRefresh(slot).finally(() => {
      if (s.refreshing === running) s.refreshing = null;
    });
    s.refreshing = running;
    return running;
  }

  function check(slot: TwitchSlot): Promise<void> {
    const s = slots[slot];
    s.checking ??= runCheck(slot).finally(() => {
      s.checking = null;
    });
    return s.checking;
  }

  /** Validate with Twitch. An expired access token is renewed first; a session Twitch no longer accepts ends. */
  async function runCheck(slot: TwitchSlot): Promise<void> {
    const s = slots[slot];
    if (!s.session || clientId === null) return;
    const gen = s.gen;
    const unreachable = (): void => {
      if (s.gen !== gen || !s.session) return;
      s.unchecked = true;
      log.warn("could not reach Twitch to check the sign-in", { slot });
      scheduleCheck(slot, VALIDATE_RETRY_MS);
      emit();
    };
    try {
      let result = await validateToken(http, s.session.accessToken);
      if (s.gen !== gen) return;
      if (result.kind === "invalid") {
        try {
          await refresh(slot);
        } catch (err) {
          if (err instanceof TwitchAuthError && (err.code === "needs-sign-in" || err.code === "signed-out")) return;
          unreachable();
          return;
        }
        if (s.gen !== gen || !s.session) return;
        result = await validateToken(http, s.session.accessToken);
        if (s.gen !== gen) return;
        if (result.kind === "invalid") {
          await lapse(slot, REASONS.ended);
          return;
        }
      }
      if (result.kind === "error") {
        unreachable();
        return;
      }
      if (result.clientId && result.clientId !== clientId) {
        await lapse(slot, REASONS.otherApp);
        return;
      }
      const session = s.session;
      if (!session) return;
      session.scopes = result.scopes;
      if (result.expiresIn !== null) session.expiresAt = now() + result.expiresIn * 1000;
      const sameUser = s.facts?.userId === result.userId;
      s.facts = {
        userId: result.userId,
        login: result.login,
        displayName: sameUser && s.facts?.login === result.login ? s.facts.displayName : result.login,
        scopes: result.scopes,
        validatedAt: now(),
        lapsed: null,
        signedInAt: sameUser ? (s.facts?.signedInAt ?? null) : null,
        broadcasterType: sameUser ? (s.facts?.broadcasterType ?? null) : null,
      };
      s.unchecked = false;
      saveFacts(slot);
      scheduleCheck(slot, VALIDATE_INTERVAL_MS);
      emit();
    } catch {
      unreachable();
    }
  }

  // ------------------------------------------------------------ device code sign-in

  function finish(slot: TwitchSlot, pending: Pending, outcome: SignInOutcome): void {
    const s = slots[slot];
    if (s.pending !== pending) return;
    s.pending = null;
    pending.cancelTimer?.();
    if (!outcome.ok && outcome.failure !== "cancelled") s.notice = outcome.message;
    log.info(outcome.ok ? "Twitch sign-in finished" : "Twitch sign-in did not finish", { slot, outcome: outcome.ok ? "ok" : outcome.failure });
    emit();
    pending.resolve(outcome);
  }

  const fail = (failure: SignInFailure, message: string): SignInOutcome => ({ ok: false, failure, message });

  function schedulePoll(slot: TwitchSlot, pending: Pending): void {
    pending.cancelTimer = schedule(() => void poll(slot, pending), pending.intervalMs);
  }

  async function poll(slot: TwitchSlot, pending: Pending): Promise<void> {
    const s = slots[slot];
    if (s.pending !== pending || clientId === null) return;
    if (now() >= pending.expiresAt) return finish(slot, pending, fail("expired", REASONS.codeExpired));
    let result;
    try {
      result = await pollDeviceFlow(http, clientId, pending.scopes, pending.deviceCode);
    } catch {
      // Offline for a moment: keep waiting until the code runs out.
      if (s.pending === pending) schedulePoll(slot, pending);
      return;
    }
    if (s.pending !== pending) return;
    switch (result.kind) {
      case "pending":
        return schedulePoll(slot, pending);
      case "slow-down":
        pending.intervalMs += SLOW_DOWN_STEP_MS;
        return schedulePoll(slot, pending);
      case "denied":
        return finish(slot, pending, fail("denied", REASONS.denied));
      case "expired":
        return finish(slot, pending, fail("expired", REASONS.codeExpired));
      case "rejected":
        if (result.status >= 500) return schedulePoll(slot, pending);
        log.warn("Twitch refused the sign-in", { slot, status: result.status, message: result.message });
        return finish(slot, pending, fail("rejected", REASONS.rejected));
      case "tokens":
        return complete(slot, pending, result.tokens);
    }
  }

  /** Twitch approved: find out who it is, check it fits the slot, then keep it. */
  async function complete(slot: TwitchSlot, pending: Pending, tokens: ReceivedTokens): Promise<void> {
    const s = slots[slot];
    const session = toSession(tokens, pending.scopes);
    const discard = (): void => void revokeToken(http, clientId!, session.accessToken).catch(() => undefined);
    let identity;
    try {
      identity = await validateToken(http, session.accessToken);
    } catch {
      identity = null;
    }
    if (s.pending !== pending) return discard();
    if (identity?.kind !== "valid") return finish(slot, pending, fail("network", REASONS.noAnswer));
    // The name Twitch shows, before anything is said about the account: validating gives only the sign-in name.
    const info = await fetchUserInfo(http, clientId!, session.accessToken).catch(() => null);
    const displayName = info?.displayName ?? identity.login;
    if (s.pending !== pending) return discard();

    if (pending.adding && s.facts && identity.userId !== s.facts.userId) {
      discard();
      const name = s.facts.displayName;
      return finish(
        slot,
        pending,
        fail(
          "wrong-account",
          `That was approved as ${displayName}, not ${name}. To add permissions, approve as ${name}, or sign out first to switch accounts.`,
        ),
      );
    }
    const other = slots[OTHER[slot]];
    if (signedIn(other) && other.facts!.userId === identity.userId) {
      discard();
      const message =
        slot === "bot"
          ? `${displayName} is your channel account. Sign in with the separate Twitch account you use as your bot.`
          : `${displayName} is already connected as your bot. Sign in with your channel account, or remove the bot first.`;
      return finish(slot, pending, fail("same-account", message));
    }

    session.scopes = identity.scopes;
    if (identity.expiresIn !== null) session.expiresAt = now() + identity.expiresIn * 1000;
    const signOuts = s.signOuts;
    try {
      await write(slot, () => store.save(slot, session));
    } catch (err) {
      log.warn("could not save a new Twitch session", { slot, error: err });
      discard();
      return finish(slot, pending, fail("storage", REASONS.notSaved));
    }
    // Signed out during the save: that stands, and its delete comes after this save.
    if (s.signOuts !== signOuts) return discard();
    // Saved, so kept, even if the sign-in was cancelled during the save: Twitch already approved it.
    const replaced = s.session;
    s.gen++;
    s.session = session;
    // Adding permissions keeps the first sign-in's date; a new or different account starts its own.
    const sameAccount = s.facts?.userId === identity.userId;
    s.facts = {
      userId: identity.userId,
      login: identity.login,
      displayName,
      scopes: identity.scopes,
      validatedAt: now(),
      lapsed: null,
      signedInAt: sameAccount && pending.adding ? (s.facts?.signedInAt ?? now()) : now(),
      broadcasterType: info?.broadcasterType ?? (sameAccount ? (s.facts?.broadcasterType ?? null) : null),
    };
    s.notice = null;
    s.unchecked = false;
    saveFacts(slot);
    scheduleCheck(slot, VALIDATE_INTERVAL_MS);
    if (replaced && replaced.accessToken !== session.accessToken) void revokeToken(http, clientId!, replaced.accessToken).catch(() => undefined);
    if (s.pending === pending) finish(slot, pending, { ok: true, account: { userId: identity.userId, login: identity.login, displayName } });
    else emit();
  }

  // ------------------------------------------------------------ the public surface

  return {
    clientId,

    async start() {
      if (started) return;
      started = true;
      const saved = deps.settings.get(twitchArea).accounts;
      for (const slot of TWITCH_SLOTS) {
        const s = slots[slot];
        s.facts = saved[slot];
        try {
          s.session = await store.load(slot);
        } catch (err) {
          log.warn("could not read a saved Twitch session", { slot, error: err });
          s.session = null;
          if (s.facts && !s.facts.lapsed) s.notice = REASONS.unreadable;
          continue;
        }
        if (!s.session && s.facts && !s.facts.lapsed) {
          s.facts = { ...s.facts, lapsed: REASONS.missing };
          saveFacts(slot);
        } else if (s.session && clientId !== null && s.session.clientId !== clientId) {
          await lapse(slot, REASONS.otherApp);
        }
      }
      emit();
      if (clientId === null) {
        log.info("Twitch sign-in unavailable: no client ID in this build");
        return;
      }
      for (const slot of TWITCH_SLOTS) if (slots[slot].session) void check(slot);
    },

    stop() {
      started = false;
      for (const slot of TWITCH_SLOTS) {
        const s = slots[slot];
        stopChecks(s);
        if (s.pending) finish(slot, s.pending, fail("cancelled", "Sign-in stopped."));
      }
    },

    state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async signIn(slot, features = [], options = {}) {
      if (clientId === null) throw unavailable();
      const s = slots[slot];
      if (s.pending) finish(slot, s.pending, fail("cancelled", "Replaced by a new sign-in."));
      s.notice = null;
      const scopes = scopesToRequest(slot, signedIn(s) ? s.session!.scopes : [], features);
      let begun;
      try {
        begun = await startDeviceFlow(http, clientId, scopes);
      } catch {
        throw new TwitchAuthError("network", REASONS.offline, slot);
      }
      if (begun.kind === "rejected") {
        log.warn("Twitch would not start a sign-in", { slot, status: begun.status, message: begun.message });
        s.notice = /client/i.test(begun.message) ? REASONS.badClientId : REASONS.rejected;
        emit();
        throw new TwitchAuthError("twitch-error", s.notice, slot);
      }
      deps.registerSecret(begun.deviceCode);
      // Two sign-ins started at once: the later one wins.
      if (s.pending) finish(slot, s.pending, fail("cancelled", "Replaced by a new sign-in."));
      let resolve!: (outcome: SignInOutcome) => void;
      const done = new Promise<SignInOutcome>((r) => (resolve = r));
      const pending: Pending = {
        scopes,
        deviceCode: begun.deviceCode,
        userCode: begun.userCode,
        verificationUri: isTwitchActivationUrl(begun.verificationUri) ? begun.verificationUri : fallbackActivationUrl(begun.userCode),
        expiresAt: now() + begun.expiresIn * 1000,
        intervalMs: Math.max(1, begun.interval) * 1000,
        // "Use a different account" (S-03): any account may approve; the one signed in now keeps working until it does.
        adding: signedIn(s) && options.switchAccount !== true,
        cancelTimer: null,
        resolve,
      };
      s.pending = pending;
      schedulePoll(slot, pending);
      log.info("Twitch sign-in waiting for approval", { slot, adding: pending.adding, scopes: scopes.length });
      emit();
      return { userCode: pending.userCode, verificationUri: pending.verificationUri, expiresAt: pending.expiresAt, adding: pending.adding, done };
    },

    cancelSignIn(slot) {
      const pending = slots[slot].pending;
      if (pending) finish(slot, pending, fail("cancelled", "Sign-in cancelled."));
    },

    async signOut(slot) {
      const s = slots[slot];
      if (s.pending) finish(slot, s.pending, fail("cancelled", "Signed out."));
      // Before the first wait, so anything Twitch or the password store answers from here on is void.
      const ended = s.session;
      const gen = ++s.gen;
      s.signOuts++;
      s.session = null;
      try {
        await write(slot, () => store.remove(slot));
      } catch (err) {
        log.warn("could not remove a Twitch session", { slot, error: err });
        // Still kept on this PC, so still signed in: what the screen says stays true.
        if (s.gen === gen) {
          s.session = ended;
          if (ended && !s.cancelCheck) scheduleCheck(slot, VALIDATE_RETRY_MS);
          emit();
        }
        throw new TwitchAuthError("storage", "ShowSteward could not remove the sign-in from your computer's password store. Try again.", slot);
      }
      if (ended && clientId !== null) void revokeToken(http, clientId, ended.accessToken).catch(() => undefined);
      if (s.gen !== gen) return; // a new sign-in was finished meanwhile
      s.facts = null;
      s.notice = null;
      stopChecks(s);
      saveFacts(slot);
      log.info("Twitch account signed out", { slot });
      emit();
    },

    async getAccessToken(slot) {
      if (clientId === null) throw unavailable();
      const s = slots[slot];
      if (s.refreshing) return (await s.refreshing).accessToken;
      if (!s.session) throw notSignedIn(slot);
      if (s.session.expiresAt !== null && now() >= s.session.expiresAt) return (await refresh(slot)).accessToken;
      return s.session.accessToken;
    },

    async reportUnauthorized(slot, rejectedToken) {
      if (clientId === null) throw unavailable();
      const s = slots[slot];
      if (s.refreshing) return (await s.refreshing).accessToken;
      if (!s.session) throw notSignedIn(slot);
      if (s.session.accessToken !== rejectedToken) return s.session.accessToken; // already renewed by someone else
      return (await refresh(slot)).accessToken;
    },

    hasFeature(slot, feature) {
      const s = slots[slot];
      return signedIn(s) && SLOT_FEATURES[slot].includes(feature) && featuresFor(slot, s.session!.scopes).granted.includes(feature);
    },

    hasAnyScope(slot, scopes) {
      const s = slots[slot];
      return signedIn(s) && scopes.some((scope) => s.session!.scopes.includes(scope));
    },

    health() {
      if (clientId === null) return { state: "off", off: "not-set-up", reason: NO_CLIENT_ID_REASON };
      const b = slots.broadcaster;
      const bot = slots.bot;
      const problems: string[] = [];
      if (b.facts?.lapsed) problems.push(`Your channel account (${b.facts.displayName}) needs signing in again. ${b.facts.lapsed}`);
      if (bot.facts?.lapsed)
        problems.push(`Your bot account (${bot.facts.displayName}) needs signing in again, so automatic chat messages come from your own account until then.`);
      if (b.unchecked || bot.unchecked) problems.push("ShowSteward could not reach Twitch to check the sign-in. It tries again in a few minutes.");
      if (problems.length > 0) return { state: "degraded", reason: problems.join(" ") };
      if (!signedIn(b)) return { state: "off", off: "not-set-up", reason: "Not connected to Twitch." };
      const botNote = signedIn(bot) ? ` Bot account: ${bot.facts!.displayName}.` : "";
      return { state: "ok", reason: `Signed in to Twitch as ${b.facts!.displayName}.${botNote}` };
    },
  };
}
