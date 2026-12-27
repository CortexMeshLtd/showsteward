/**
 * Streamlabs (S-07's Streamlabs page, decision record 65, research 20): the streamer signs in, and
 * the donations made to them on Streamlabs play their alerts.
 *
 * - The sign-in goes through ShowSteward's relay, which adds the secret Streamlabs asks for and keeps
 *   nothing, as for Tiltify. The browser comes back to this computer (browser-return.ts). Only the
 *   socket token is asked for (scope `socket.token`). While the relay is not online (RELAY_ONLINE), no
 *   sign-in is offered.
 * - After the sign-in ShowSteward asks Streamlabs for the socket token and listens to Streamlabs' socket
 *   itself (streamlabs-socket.ts): no donation passes through the relay. Only Streamlabs donations are
 *   used; its Twitch and YouTube events are left out (streamlabs-events.ts).
 * - The access, refresh and socket tokens are one entry in the secret store and nowhere else
 *   (service-session.ts); every one is registered for redaction before it is used. Which account is signed in (its id and name, no
 *   secret) is in the donation log, so an emptied store is told apart from no sign-in.
 * - Streamlabs' page says both that its token never expires and, in its example, that it lasts an hour
 *   (research 20, CONFLICT). So nothing is refreshed on a timer: a refusal (401) is followed by one
 *   refresh through the relay, when there is a refresh token, and only Streamlabs' own "no" to that ends
 *   the sign-in (lesson 69).
 * - Streamlabs keeps nothing for an app that was away: a donation made while the socket is down still
 *   reaches Streamlabs, and its alert does not play here. The page says so while it is down.
 * - `epoch` goes up when the sign-in, the connection or the run changes; after every wait, work from
 *   before is dropped (lesson 18).
 */
import {
  RELAY_SIGN_INS,
  RELAY_WAITING_WORDS,
  type AppMethodHandlers,
  type DonationNeeds,
  type DonationOutcome,
  type DonationStatus,
  type StreamlabsSignIn,
} from "@showsteward/protocol";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { donationLogArea } from "./area.js";
import { openBrowserReturn, type BrowserReturn, type Returned } from "./browser-return.js";
import { backoffMs } from "./poller.js";
import { baseOf, type ServiceMode } from "./service-environment.js";
import { idOf, isRow, textOf, type ServiceFetch } from "./service-http.js";
import { createServiceSession, NO_END, SessionError, sessionFailureOf, tokenOf, type ServiceSession, type ServiceTokens } from "./service-session.js";
import { matchesFourthwall, readStreamlabsEvent, type RecentFourthwall } from "./streamlabs-events.js";
import { openStreamlabsSocket, STREAMLABS_SOCKET, type SocketEnd, type StreamlabsSocket } from "./streamlabs-socket.js";
import type { AdapterState, DonationAdapter, DonationSink } from "./types.js";

export const STREAMLABS_API = "https://streamlabs.com";
const SOCKET_TOKEN_PATH = "/api/v2.0/socket/token";
/** The streamer has this long in the browser. */
const SIGN_IN_MS = 10 * 60_000;
/** A line that had been working and dropped is tried again at once, nearly. */
const DROPPED_AGAIN_MS = 2_000;
/** A line that lasted this long counts as having worked: the waits start again from the shortest. */
const STEADY_AFTER_MS = 60_000;
const UNREADABLE_AGAIN_MS = 60_000;
/** Refused this many times running, with a socket token just asked for: said in other words. */
const REFUSED_SAY_AFTER = 3;

const WORDS = {
  off: "Streamlabs can't be used in this copy of ShowSteward.",
  relayOffline: `Streamlabs can't be connected yet: its sign-in goes through ShowSteward's relay. ${RELAY_WAITING_WORDS}`,
  noDoor: "ShowSteward couldn't get ready for your browser to come back to it. Try again, or restart your computer.",
  late: "The Streamlabs sign-in wasn't finished in time. Try again.",
  declined:
    "The sign-in was stopped on Streamlabs. Until Streamlabs approves ShowSteward, it lets only a few accounts sign in, so it may refuse yours. Try again later if you want to connect it.",
  /** Until the app is approved, an account not on its list gets through Streamlabs' page, and only the key it gives is refused (seen 2026-12-27). */
  notLetIn:
    "Streamlabs didn't let that account in. Until Streamlabs approves ShowSteward, only a few accounts can sign in. Check which account your browser is signed in to on Streamlabs, then try again.",
  replaced: "That sign-in was stopped. Try again from ShowSteward.",
  notFinished: "ShowSteward couldn't finish the Streamlabs sign-in. Check your internet connection, then try again.",
  refused: "Streamlabs didn't accept that sign-in. Try again.",
  noSocket: "Streamlabs didn't give ShowSteward what it needs to hear your donations. Wait a minute, then try again.",
  notSaved: "ShowSteward couldn't save the sign-in in your computer's password store, so it wasn't kept. Try again.",
  notRemoved: "Streamlabs is disconnected, but ShowSteward couldn't remove the saved sign-in from your computer's password store. Disconnect it once more.",
  notDisconnected: "ShowSteward couldn't save that Streamlabs is disconnected, so it may connect again when ShowSteward next starts. Try again.",
  signInAgain: "Streamlabs ended ShowSteward's sign-in, so new donations don't play your alerts. They still reach Streamlabs. Your settings here are kept.",
  unreadable: "ShowSteward couldn't read the saved Streamlabs sign-in from your computer's password store. It keeps trying.",
  down: "ShowSteward can't reach Streamlabs just now, and keeps trying. Donations made meanwhile still reach Streamlabs, but their alerts don't play here.",
  slower: "Streamlabs asked ShowSteward to wait before asking again. It carries on by itself.",
  keepsRefusing:
    "Streamlabs keeps turning ShowSteward's connection away. ShowSteward keeps trying. If it goes on, disconnect and sign in again. Donations made meanwhile still reach Streamlabs.",
} as const;

/** Streamlabs' answer to a code or a refresh. How long the token lasts isn't settled, so it is refreshed only when it is refused. */
function readStreamlabsTokens(answer: unknown, _now: number, before = ""): ServiceTokens | null {
  if (!isRow(answer)) return null;
  const access = tokenOf(answer.access_token);
  return access ? { access, refresh: tokenOf(answer.refresh_token) || before, expiresAt: NO_END } : null;
}

/** The socket token in Streamlabs' answer. Throws when there is none. */
function socketTokenIn(body: unknown): string {
  const token = isRow(body) ? tokenOf(body.socket_token) : "";
  if (token === "") throw new SessionError("down");
  return token;
}

export interface StreamlabsDeps {
  settings: Settings;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** "off" (tests, and any Core not told otherwise): nothing is ever contacted. Or a fake's address, for both the API and the socket. */
  mode: ServiceMode;
  /** ShowSteward's relay, for the sign-in (RELAY_URL); null when it is switched off. */
  relay: string | null;
  /** The relay can be used (relayReady: RELAY_ONLINE, or a test's own relay). While false, no sign-in is offered. */
  relayReady: boolean;
  /**
   * What ShowSteward's Fourthwall part heard lately, to drop the copies Fourthwall sends to Streamlabs
   * too (decision record 65). Left out while there is no Fourthwall part: nothing is dropped.
   */
  fourthwall?: RecentFourthwall;
  fetch?: ServiceFetch;
}

export interface Streamlabs extends DonationAdapter<"streamlabs"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.streamlabsSignIn" | "donations.streamlabsCancel">;
}

export function createStreamlabs(deps: StreamlabsDeps): Streamlabs {
  const log = deps.logger.child("streamlabs");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const apiBase = baseOf(deps.mode, STREAMLABS_API);
  const socketBase = deps.mode === "off" ? null : deps.mode === "on" ? STREAMLABS_SOCKET : deps.mode.fake;
  const { relay } = deps;
  const session =
    apiBase === null || socketBase === null || relay === null
      ? null
      : createServiceSession({
          id: "streamlabs",
          name: "Streamlabs",
          secrets: deps.secrets,
          registerSecret: deps.registerSecret,
          fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
          now,
          logger: log,
          apiBase,
          relay,
          read: readStreamlabsTokens,
        });

  let sink: DonationSink | null = null;
  let running = false;
  let epoch = 0;

  /** The socket token was refused: the next try asks Streamlabs for a new one first. */
  let fresh = false;
  let socket: StreamlabsSocket | null = null;
  let openedAt = 0;
  let joined = false;
  /** Joined at least once since the sign-in or the start: a line that drops says nothing until the next try fails too. */
  let heard = false;
  let retryTimer: (() => void) | null = null;
  let failures = 0;
  let refusedRunning = 0;
  let trouble: string | null = null;
  let checkedAt: number | null = null;
  /** Donations being handed on, one after another. */
  let handing: Promise<void> = Promise.resolve();

  let signIn: { door: BrowserReturn; cancelTimer: () => void } | null = null;
  let signInRun = 0;
  let signInStop = new AbortController();
  let signInProblem: string | null = null;

  const account = (): { id: string; name: string } | null => (session ? deps.settings.get(donationLogArea).streamlabsAccount : null);
  const saveAccount = (next: { id: string; name: string } | null): Promise<void> =>
    deps.settings.update(donationLogArea, (all) => ({ ...all, streamlabsAccount: next }));
  const changed = (): void => sink?.changed();

  /** The token to open the socket with: the one kept, or a new one when that was refused. */
  async function socketToken(from: ServiceSession, mine: number): Promise<string> {
    const kept = fresh ? null : await from.kept();
    if (kept) return kept;
    const token = socketTokenIn(await from.ask(SOCKET_TOKEN_PATH, {}, new AbortController().signal));
    deps.registerSecret(token);
    if (mine !== epoch) throw new SessionError("stopped");
    fresh = false;
    await from.keepWith(token);
    return token;
  }

  // ---------------------------------------------------------------- the socket

  function dropSocket(): void {
    socket?.close();
    socket = null;
    joined = false;
  }
  function cancelRetry(): void {
    retryTimer?.();
    retryTimer = null;
  }
  function again(ms: number): void {
    cancelRetry();
    const mine = epoch;
    retryTimer = schedule(() => {
      retryTimer = null;
      if (mine === epoch) void connect();
    }, ms);
  }

  function failed(why: string, wait: number): void {
    if (trouble !== why) log.info("Streamlabs can't be heard", { failures });
    trouble = why;
    changed();
    again(wait);
  }

  async function connect(): Promise<void> {
    cancelRetry();
    dropSocket();
    if (!session || !running || !account() || session.ended) return;
    const mine = ++epoch;
    let token: string;
    try {
      token = await socketToken(session, mine);
    } catch (err) {
      if (mine !== epoch) return;
      failures++;
      switch (sessionFailureOf(err)) {
        case "stopped":
          return;
        case "signed-out":
          trouble = null;
          changed();
          return;
        case "busy":
          return failed(WORDS.slower, err instanceof SessionError ? err.waitMs : 60_000);
        case "unreadable":
          return failed(WORDS.unreadable, UNREADABLE_AGAIN_MS);
        case "missing":
        case "refused":
        case "down":
          return failed(WORDS.down, backoffMs(failures));
      }
    }
    if (mine !== epoch || !running) return;
    openedAt = steady();
    socket = openStreamlabsSocket({
      base: socketBase ?? STREAMLABS_SOCKET,
      token,
      schedule,
      onJoined: () => {
        if (mine !== epoch) return;
        joined = true;
        heard = true;
        trouble = null;
        refusedRunning = 0;
        checkedAt = now();
        log.info("Listening to Streamlabs");
        changed();
      },
      onEvent: (data) => {
        if (mine === epoch) heardOf(data);
      },
      onEnded: (how, why) => {
        if (mine === epoch) lost(how, why);
      },
    });
  }

  function lost(how: SocketEnd, why: string): void {
    const wasJoined = joined;
    const lasted = wasJoined && steady() - openedAt >= STEADY_AFTER_MS;
    socket = null;
    joined = false;
    if (lasted) failures = 0;
    failures++;
    if (how === "refused") {
      fresh = true;
      refusedRunning++;
    }
    log.info("The Streamlabs socket ended; trying again", { how, why, failures });
    // The socket token was turned away: a new one is asked for straight away, as that is usually all it takes.
    if (how === "refused" && refusedRunning === 1) return again(DROPPED_AGAIN_MS);
    // A line that only dropped is shown as down once the next try has failed too.
    if (wasJoined && failures === 1) return again(DROPPED_AGAIN_MS);
    failed(refusedRunning >= REFUSED_SAY_AFTER ? WORDS.keepsRefusing : WORDS.down, backoffMs(failures));
  }

  /** One `event`: its donations handed on, one after another, unless one is Fourthwall's seen again. */
  function heardOf(data: unknown): void {
    const found = readStreamlabsEvent(data, now());
    if (found.length === 0) return;
    checkedAt = now();
    for (const donation of found) {
      if (deps.fourthwall && matchesFourthwall(donation, deps.fourthwall())) {
        log.info("A Streamlabs tip that matches a Fourthwall event was left out");
        continue;
      }
      handing = handing.then(async () => {
        try {
          await sink?.receive(donation);
        } catch (err) {
          log.warn("A Streamlabs donation could not be kept", { reason: err instanceof Error ? err.message : "unknown" });
        }
      });
    }
    changed();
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

  async function startSignIn(): Promise<StreamlabsSignIn> {
    if (!session) return { ok: false, message: WORDS.off };
    if (!deps.relayReady) return { ok: false, message: WORDS.relayOffline };
    endSignIn(null);
    const mine = signInRun;
    let door: BrowserReturn;
    try {
      door = await openBrowserReturn({ path: RELAY_SIGN_INS.streamlabs, onReturn: (returned) => finishSignIn(returned, mine) });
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
    return { ok: true, url: `${relay}/oauth/streamlabs/start?port=${door.port}&state=${door.state}` };
  }

  /** The browser is back. What this returns is said on its page; the windows hear it from the state. */
  async function finishSignIn(returned: Returned, mine: number): Promise<{ title: string; text: string }> {
    const didNot = (why: string): { title: string; text: string } => {
      if (mine === signInRun) {
        endSignIn(why);
        changed();
      }
      return { title: "You're not signed in to Streamlabs", text: why };
    };
    if (mine !== signInRun || !session) return didNot(WORDS.replaced);
    if (!returned) return didNot(WORDS.declined);
    signIn?.cancelTimer();
    const { signal } = signInStop;
    let next: ServiceTokens | null;
    let who: unknown;
    try {
      next = await session.trade(returned.code, signal);
    } catch {
      return didNot(mine === signInRun ? WORDS.notFinished : WORDS.replaced);
    }
    if (!next) return didNot(WORDS.refused);
    try {
      next.socket = socketTokenIn(await session.askWith(next, SOCKET_TOKEN_PATH, {}, signal));
      deps.registerSecret(next.socket);
      // Whose account it is, for the page: Streamlabs' /user, which names no scope. Without it the page says "Signed in".
      const user = await session.askWith(next, "/api/v2.0/user", {}, signal).catch(() => null);
      who = isRow(user) ? user.streamlabs : null;
    } catch (err) {
      return didNot(mine !== signInRun ? WORDS.replaced : sessionFailureOf(err) === "refused" ? WORDS.notLetIn : WORDS.noSocket);
    }
    if (mine !== signInRun) return didNot(WORDS.replaced);
    const signedIn = { id: isRow(who) ? idOf(who.id) : "", name: isRow(who) ? textOf(who.display_name, 200) || textOf(who.username, 200) : "" };
    try {
      if (!(await session.begin(next))) return didNot(WORDS.replaced);
      await saveAccount(signedIn);
    } catch {
      await session.forget().catch(() => undefined);
      return didNot(WORDS.notSaved);
    }
    if (mine !== signInRun) return didNot(WORDS.replaced);
    endSignIn(null);
    fresh = false;
    failures = 0;
    refusedRunning = 0;
    trouble = null;
    heard = false;
    checkedAt = now();
    log.info("Signed in to Streamlabs");
    if (running) void connect();
    changed();
    return { title: "You're signed in to Streamlabs", text: "You can close this page and go back to ShowSteward." };
  }

  // ---------------------------------------------------------------- what others see

  function standing(): { status: DonationStatus; problem: string | null; needs?: DonationNeeds } {
    if (!account()) return { status: signIn ? "connecting" : "off", problem: signIn ? null : signInProblem };
    if (session?.ended) return { status: "needs-you", problem: signInProblem ?? WORDS.signInAgain, needs: "sign-in" };
    if (trouble) return { status: "trouble", problem: trouble };
    if (!joined && !heard) return { status: "connecting", problem: signInProblem };
    return { status: "on", problem: null };
  }

  return {
    provider: "streamlabs",
    connectedTo: () => account()?.id ?? "",
    state(): AdapterState<"streamlabs"> {
      const signedIn = account();
      return {
        provider: "streamlabs",
        ...standing(),
        account: signedIn?.name ?? "",
        checkedAt,
        relayReady: session !== null && deps.relayReady,
        signedIn: signedIn !== null,
        signingIn: signIn !== null,
      };
    },
    start(to) {
      sink = to;
      running = true;
      heard = false;
      failures = 0;
      if (account()) void connect();
      return Promise.resolve();
    },
    async stop() {
      running = false;
      endSignIn(null);
      epoch++;
      cancelRetry();
      dropSocket();
      // A new refresh token on its way is kept first: the one before may not work any more (REL-15).
      await session?.settle();
      await handing;
      sink = null;
    },
    retry() {
      failures = 0;
      if (!running || !account() || session?.ended) return;
      if (joined) return;
      void connect();
    },
    async disconnect() {
      endSignIn(null);
      epoch++;
      cancelRetry();
      dropSocket();
      fresh = false;
      trouble = null;
      heard = false;
      checkedAt = null;
      try {
        await saveAccount(null);
      } catch {
        log.warn("Could not save that Streamlabs is disconnected");
        changed();
        return { ok: false, message: WORDS.notDisconnected } satisfies DonationOutcome;
      }
      changed();
      try {
        await session?.forget();
      } catch {
        return { ok: false, message: WORDS.notRemoved } satisfies DonationOutcome;
      }
      log.info("Streamlabs disconnected");
      return { ok: true };
    },
    handlers: {
      "donations.streamlabsSignIn": startSignIn,
      "donations.streamlabsCancel": () => {
        endSignIn(null);
        changed();
        return null;
      },
    },
  };
}
