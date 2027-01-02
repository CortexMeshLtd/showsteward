/**
 * Plex (S-M08, S-M09): the sign-in, the server in use and the way to it, its music libraries read into
 * the shared library, and the "plex" music provider.
 *
 * What is where:
 * - `session`: the sign-in, from the secret store. null: signed out, or Plex ended it.
 * - the `plex` settings area: the account's name, the server, the libraries and how far each is read.
 *   It is the only copy; everything here reads it each time.
 * - `link`: the way to the server now. Only `goOnline` and `goOffline` change it while signed in.
 * - `epoch`: goes up when the account or the server changes. After every wait, work from an earlier one
 *   is dropped, so a late answer never brings back what was signed out of (lesson 18).
 * - The sign-in is Plex's short-lived kind (device-key.ts): a token that lasts 7 days, renewed with this
 *   copy's device key every RENEW_AFTER_MS and whenever plex.tv says it has run out. A sign-in of the older
 *   kind, from before, is moved over by itself. Signing out forgets the token and the key on this computer;
 *   plex.tv's documentation has no call to take the device off the account, so it stays listed there.
 *
 * Windows get `PlexState`, which never holds a token or an address.
 */
import type { AppMethodHandlers, MusicLabel, PlexState } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { LibraryStore, LibraryWriter } from "../music-library/index.js";
import type { MusicProvider, PlaylistSource } from "../music/index.js";
import type { StreamSource } from "../overlay-server/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import {
  createPlexApi,
  failureOf,
  isRow,
  numberOf,
  PlexCallError,
  readSections,
  readServers,
  shortId,
  textOf,
  type CallOptions,
  type FoundServer,
  type PlexConnection,
  type PlexFailure,
  type PlexFetch,
  type PlexSection,
} from "./api.js";
import { newLibrary, plexArea, type PlexLibraryRecord, type PlexSettings } from "./area.js";
import { createConversions } from "./conversions.js";
import { createPlexPlaylists, readMetadata } from "./playlists.js";
import { knock, reach, type Missed, type Reached } from "./reach.js";
import { deviceJwt, makeDeviceKey, type DeviceKey } from "./device-key.js";
import { createReporter, type PlayerFeed } from "./report.js";
import { createPlexSecrets, type PlexSession, type SessionServer } from "./session.js";
import { createStreaming } from "./streaming.js";
import { countLibrary, syncLibrary, SyncStopped } from "./sync.js";
import { ARTWORK_PREFIX, artworkPath, fileOf, loudnessGainOf, parseTrackId, sourceId, type PlexFile } from "./tracks.js";
import { insecureWords, noLongerYoursWords, notAcceptedWords, offlineWords, REASONS, refusedAwayWords, startingWords } from "./words.js";

/** As the trial asked: every two seconds. */
export const POLL_EVERY_MS = 2_000;
export const RETRY_EVERY_MS = 30_000;
/** While connected, the server is asked this often whether it is still there. */
export const CHECK_EVERY_MS = 60_000;
export const SYNC_EVERY_MS = 30 * 60_000;
/** A library that could not be read while the server is there is tried again after this. */
export const SYNC_AGAIN_MS = 60_000;
/** A server that would not play away from home is asked again after this: a refusal needs an end (lesson 15). */
export const REFUSED_AGAIN_MS = 10 * 60_000;
/** A short-lived sign-in lasts 7 days (developer.plex.tv); it is renewed long before that. */
export const RENEW_AFTER_MS = 3 * 24 * 60 * 60_000;
/** A renewal, or the move to the short-lived sign-in, that got no answer is tried again after this. */
export const RENEW_AGAIN_MS = 10 * 60_000;
/** When it is not reached over the home network, that is tried again this often. */
const BETTER_WAY_EVERY_MS = 5 * 60_000;
/** While offline, Plex is asked for the server's addresses again each this many tries. */
const ADDRESSES_EVERY = 10;
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

export interface PlexDeps {
  settings: Settings;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  library: LibraryStore;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  appVersion: string;
  /** Converted tracks are kept here while they play. Emptied at start and stop. */
  cacheDir: string;
  /**
   * "on": plex.tv. "off" (tests, and any Core not told otherwise): nothing is ever contacted. A fake
   * Plex's address (fake-plex.ts): that in place of plex.tv, and servers on 127.0.0.1 are allowed.
   */
  plex: "on" | "off" | { fake: string };
  fetch?: PlexFetch;
  /** Plex tracks have left the library; they leave the queue too (S-M09 "Sign out of Plex?"). */
  onSignedOut?: () => void;
}

type PlexMethods = Pick<
  AppMethodHandlers,
  | "plex.get"
  | "plex.signIn"
  | "plex.cancelSignIn"
  | "plex.signOut"
  | "plex.findServers"
  | "plex.useServer"
  | "plex.setLibraries"
  | "plex.sync"
  | "plex.retry"
  | "plex.removeServer"
  | "plex.setOptions"
>;

export interface Plex {
  /** Settings and the music library must be open. Connecting carries on in the background. */
  start(): Promise<void>;
  stop(): Promise<void>;
  state(): PlexState;
  subscribe(listener: (state: PlexState) => void): () => void;
  health(): HealthStatus;
  readonly handlers: PlexMethods;
  readonly provider: MusicProvider;
  readonly playlists: PlaylistSource;
  /** For the overlay server's /music-plex/<id>. */
  readonly stream: StreamSource;
  /** "Tell Plex what you played". Returns how to stop listening. */
  watchPlayer(player: PlayerFeed): () => void;
}

interface Link {
  state: "connecting" | "connected" | "offline";
  connection: PlexConnection | null;
  nextAttemptAt: number | null;
  /** Tries since it was last reached. */
  tries: number;
  /** Why it is offline, in plain words. */
  why: string | null;
}

interface Listed {
  server: FoundServer;
  online: boolean;
  local: boolean;
  musicLibraries: number | null;
}

interface SignIn {
  id: number;
  code: string;
  url: string;
  expiresAt: number;
  cancelPoll: () => void;
  /** Made for this sign-in and sent with its code: it renews the sign-in once approved. */
  key: DeviceKey;
}

type Renewed = "renewed" | "refused" | "failed";

/** A real wait, never a fake one: for how long a window waits for an answer. */
const atMost = (ms: number, work: Promise<unknown>): Promise<unknown> => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]).finally(() => clearTimeout(timer));
};

export function createPlex(deps: PlexDeps): Plex {
  const log = deps.logger.child("plex");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const fake = typeof deps.plex === "object" ? deps.plex.fake : null;
  const accountBase = fake ?? "https://plex.tv";
  /** Where the documentation sends the sign-in itself: codes, keys, nonces and tokens. */
  const authBase = fake ?? "https://clients.plex.tv";
  const secrets = createPlexSecrets(deps.secrets, deps.registerSecret);
  const conversions = createConversions({ dir: deps.cacheDir, logger: log });

  let clientId = "";
  const api = createPlexApi({ fetch: deps.fetch ?? ((url, init) => fetch(url, init)), identity: () => ({ clientId, appVersion: deps.appVersion }) });

  let running = false;
  let session: PlexSession | null = null;
  /** The password store could not be read: not the same as signed out (lesson 6). */
  let unreadable = false;
  let signIn: SignIn | null = null;
  let beginning: Promise<PlexState> | null = null;
  let listed: Listed[] | null = null;
  let problem: string | null = null;
  let epoch = 0;
  let link: Link = { state: "offline", connection: null, nextAttemptAt: null, tries: 0, why: null };
  let connecting: Promise<void> | null = null;
  let renewing: Promise<Renewed> | null = null;
  let seenAt: number | null = null;
  let triedBetterAt = 0;
  let refusedAway: { forget: () => void } | null = null;
  let syncRun = 0;
  let syncing: Promise<void> = Promise.resolve();
  let lastLabels = "";
  const timers = new Map<string, () => void>();
  /** Reads going on or broken off, by library key. Not kept: after a restart a read carries on from the saved place. */
  const reads = new Map<string, { state: "syncing"; done: number; total: number } | { state: "stopped" }>();
  /** Libraries the streamer includes and the server does not list any more. They stay, and come back when it does. */
  const unlisted = new Set<string>();
  const seenIds = new Map<string, { ids: Set<string> | null }>();
  /** Every track that can be played, by source: what `available` asks about a whole queue at a time. */
  const held = new Map<string, Set<string>>();
  /** Why a track's sound failed after its address was given out, for the player's next try. */
  const failures = new Map<string, string>();
  const listeners = new Set<(state: PlexState) => void>();
  const cleanups: (() => void)[] = [];

  // ---------------------------------------------------------------- small helpers

  const prefs = (): PlexSettings => deps.settings.get(plexArea);
  function save(change: (s: PlexSettings) => PlexSettings): void {
    deps.settings.set(plexArea, change(prefs())).catch((err: unknown) => log.warn("Could not save Plex settings", { reason: String(err) }));
  }
  const library = (key: string): PlexLibraryRecord | undefined => prefs().libraries.find((l) => l.key === key);
  const saveLibrary = (key: string, change: Partial<PlexLibraryRecord>): void =>
    save((s) => ({ ...s, libraries: s.libraries.map((l) => (l.key === key ? { ...l, ...change } : l)) }));
  const saveServer = (change: Partial<NonNullable<PlexSettings["server"]>>): void => save((s) => (s.server ? { ...s, server: { ...s.server, ...change } } : s));
  const included = (): PlexLibraryRecord[] => prefs().libraries.filter((l) => l.included);

  const cancel = (name: string): void => {
    timers.get(name)?.();
    timers.delete(name);
  };
  function later(name: string, ms: number, run: () => void): void {
    cancel(name);
    timers.set(
      name,
      schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  }
  /** Work nobody waits for. Its failures are handled where they happen; one that was not is logged. */
  const background = (what: string, work: Promise<unknown>): void =>
    void work.catch((err: unknown) => log.warn(`Plex: ${what} failed`, { reason: err instanceof Error ? err.message : "unknown" }));

  function changed(): void {
    const state = view();
    for (const listener of [...listeners]) listener(state);
  }

  // ---------------------------------------------------------------- the shared library

  const writerFor = (server: string, record: PlexLibraryRecord): LibraryWriter =>
    deps.library.source({ id: sourceId(server, record.key), provider: "plex", name: record.name });

  /** Why no Plex track can play now; null when they can. */
  function whyNone(): string | null {
    const { account: who, server } = prefs();
    if (who && !session) return REASONS.signInAgain;
    if (!session) return REASONS.signedOut;
    if (!server) return REASONS.noServer;
    if (refusedAway) return refusedAwayWords(server.name);
    if (link.state === "connected") return null;
    return link.state === "connecting" ? REASONS.connecting : (link.why ?? offlineWords(server.name));
  }

  /** Tells the library, so every list shows the same as the player does. */
  let told: string | null | undefined;
  function tellLibrary(): void {
    const server = prefs().server?.id;
    const why = whyNone();
    if (!server || why === told) return;
    told = why;
    for (const record of included()) writerFor(server, record).setUnavailable("all", why ?? (unlisted.has(record.key) ? REASONS.unlisted : null));
  }

  function dropSource(server: string, key: string): void {
    const id = sourceId(server, key);
    held.delete(id);
    reads.delete(key);
    seenIds.delete(key);
    deps.library.removeSource(id);
  }

  function dropServer(): void {
    const { server } = prefs();
    if (server) for (const { key } of included()) dropSource(server.id, key);
    unlisted.clear();
    told = undefined;
  }

  const sourceOf = (id: string): string | null => {
    for (const [source, ids] of held) if (ids.has(id)) return source;
    return null;
  };

  /** A label set on Sources shows on the Plex page too. */
  function labelsMayHaveChanged(): void {
    const labels = JSON.stringify(view().libraries.map((l) => l.label));
    if (labels === lastLabels) return;
    lastLabels = labels;
    changed();
  }

  // ---------------------------------------------------------------- calls

  /** plex.tv, as the account. A short-lived sign-in that has run out is renewed, and the call made once more. */
  async function account(path: string, query?: CallOptions["query"], again = false): Promise<unknown> {
    const at = session;
    if (!at) throw new PlexCallError("token");
    const mine = epoch;
    try {
      return await api.json(accountBase, path, { token: at.token, timeoutMs: 8_000, ...(query ? { query } : {}) });
    } catch (err) {
      if (failureOf(err) !== "token" || mine !== epoch) throw err;
      if (again || !at.key) {
        lapse(REASONS.ended);
        throw err;
      }
      // Refused: renew() has ended the sign-in. No answer: it is tried again later, and the sign-in stands.
      if ((await renew()) === "renewed" && mine === epoch) return account(path, query, true);
      throw err;
    }
  }

  // ---------------------------------------------------------------- the short-lived sign-in

  const renewLater = (ms: number, run: () => Promise<unknown> = renew): void => later("renew", ms, () => background("renewing the sign-in", run()));

  /** One renewal at a time. `moving`: the first, for a sign-in of the older kind, which still stands if it is refused. */
  function renew(moving = false): Promise<Renewed> {
    renewing ??= renewNow(moving).finally(() => {
      renewing = null;
    });
    return renewing;
  }

  async function renewNow(moving: boolean): Promise<Renewed> {
    const key = session?.key;
    if (!session || !key) return "failed";
    const mine = epoch;
    cancel("renew");
    try {
      const answer = await api.json(authBase, "/api/v2/auth/nonce", { timeoutMs: 8_000 });
      const nonce = isRow(answer) ? textOf(answer.nonce, 500) : "";
      if (!nonce) throw new PlexCallError("unreadable");
      if (mine !== epoch) return "failed";
      const signed = deviceJwt(key, clientId, now(), { nonce });
      deps.registerSecret(signed);
      const given = await api.json(authBase, "/api/v2/auth/token", { method: "POST", body: { jwt: signed }, timeoutMs: 8_000 });
      const token = isRow(given) ? textOf(given.auth_token, 5000) : "";
      if (!token) throw new PlexCallError("unreadable");
      deps.registerSecret(token);
      if (mine !== epoch || !session) return "failed";
      session = { ...session, token, renewedAt: now() };
      // Not saved: the next start renews again with the key, which is.
      await secrets.save(session).catch(() => log.warn("Could not save the renewed Plex sign-in"));
      if (mine !== epoch) return "failed";
      renewLater(RENEW_AFTER_MS);
      log.info("Renewed the Plex sign-in");
      return "renewed";
    } catch (err) {
      if (mine !== epoch) return "failed";
      const failure = failureOf(err);
      if (failure === "token" || failure === "refused" || failure === "forbidden") {
        log.info("Plex would not renew the sign-in", { failure });
        if (!moving) lapse(REASONS.ended);
        return "refused";
      }
      // No answer, busy, or an answer that wasn't one: the sign-in stands until plex.tv says otherwise.
      log.info("Renewing the Plex sign-in failed; trying again later", { failure });
      renewLater(RENEW_AGAIN_MS);
      return "failed";
    }
  }

  /**
   * A sign-in of the older kind (made before ShowSteward had a device key): a key is made and kept, given to
   * plex.tv with the old token, and the first renewal gives the short-lived kind. plex.tv then lets the old
   * token run out. Until that works the old one is used as before.
   */
  async function moveToShortLived(): Promise<void> {
    const at = session;
    if (!at) return;
    const mine = epoch;
    let key = at.key;
    if (!key) {
      key = makeDeviceKey();
      deps.registerSecret(key.d);
      // Kept before plex.tv has it: if plex.tv takes it and the answer is lost, it can still be used.
      try {
        await secrets.save({ ...at, key });
      } catch {
        log.warn("Could not keep a key for the Plex sign-in; trying again later");
        if (mine === epoch) renewLater(RENEW_AGAIN_MS, moveToShortLived);
        return;
      }
      if (mine !== epoch || !session) return;
      session = { ...session, key };
    }
    try {
      await api.send(authBase, "/api/v2/auth/jwk", { method: "POST", token: at.token, body: { jwk: { ...key.jwk, use: "sig" } }, timeoutMs: 8_000 });
    } catch (err) {
      if (mine !== epoch) return;
      const failure = failureOf(err);
      if (failure === "token") return lapse(REASONS.ended);
      // 422: plex.tv has this key already, from a start that did not finish. Renewing says whether it is ours.
      if (failure !== "refused") {
        log.info("Moving to Plex's short-lived sign-in failed; trying again later", { failure });
        return renewLater(RENEW_AGAIN_MS, moveToShortLived);
      }
    }
    if (mine !== epoch) return;
    if ((await renew(true)) !== "refused" || mine !== epoch || !session) return;
    // plex.tv won't renew with this key: the older sign-in carries on, and a new key is made at the next start.
    log.warn("Plex did not take ShowSteward's device key; the older sign-in carries on");
    session = { ...session, key: null };
    await secrets.save(session).catch(() => log.warn("Could not save the Plex sign-in"));
  }

  /** Where the server is now. Throws when it is not connected. */
  function there(): { uri: string; token: string } {
    if (link.state !== "connected" || !link.connection || !session?.server) throw new PlexCallError("network");
    return { uri: link.connection.uri, token: session.server.token };
  }

  /** A call that failed says something about the way to the server: look again, without waiting for it. */
  function doubt(failure: PlexFailure): void {
    if (failure === "network" || failure === "timeout" || failure === "token" || failure === "starting") background("checking the server", connect());
  }

  async function onServer<T>(call: (uri: string, token: string) => Promise<T>): Promise<T> {
    const { uri, token } = there();
    const mine = epoch;
    try {
      const answer = await call(uri, token);
      if (mine === epoch) seenAt = now();
      return answer;
    } catch (err) {
      if (mine === epoch) doubt(failureOf(err));
      throw err;
    }
  }
  const json = (path: string, options?: CallOptions): Promise<unknown> => onServer((uri, token) => api.json(uri, path, { ...options, token }));
  const send = (path: string, options?: CallOptions): Promise<void> => onServer((uri, token) => api.send(uri, path, { ...options, token }));

  // ---------------------------------------------------------------- the way to the server

  /** The account's servers, as in the trial. */
  async function askForServers(): Promise<FoundServer[]> {
    const answer = await account("/api/v2/resources", { includeHttps: 1, includeRelay: 1, includeIPv6: 1 });
    return readServers(answer, session?.token ?? "", fake !== null);
  }

  const toSession = (server: FoundServer): SessionServer | null =>
    server.token ? { id: server.id, machineId: server.machineId, token: server.token, connections: server.connections } : null;

  /** Asks Plex where the server is now, and for its token: both change. */
  async function findAgain(): Promise<"found" | "gone" | "failed"> {
    const mine = epoch;
    let servers: FoundServer[];
    try {
      servers = await askForServers();
    } catch {
      return "failed";
    }
    if (mine !== epoch || !session) return "failed";
    const server = servers.find((s) => s.id === prefs().server?.id);
    if (!server) return "gone";
    session = { ...session, server: toSession(server) };
    if (server.token) deps.registerSecret(server.token);
    saveServer({ name: server.name, owned: server.owned });
    await secrets.save(session).catch(() => log.warn("Could not save the Plex server's new address"));
    return "found";
  }

  /** Looks for the server, one search at a time. */
  function connect(): Promise<void> {
    connecting ??= search().finally(() => {
      connecting = null;
    });
    return connecting;
  }

  async function search(): Promise<void> {
    const server = prefs().server;
    if (!running || !session || !server) return;
    const mine = epoch;
    cancel("retry");
    let result: Reached | Missed = session.server ? await reach(api, session.server) : { ok: false, failure: "network" };
    if (mine !== epoch) return again();
    let gone = false;
    if (!result.ok && (result.failure === "token" || !session.server || link.tries % ADDRESSES_EVERY === 0)) {
      const asked = await findAgain();
      if (mine !== epoch) return again();
      gone = asked === "gone";
      if (asked === "found") result = session.server ? await reach(api, session.server) : { ok: false, failure: "token" };
      if (mine !== epoch) return again();
    }
    if (result.ok) goOnline(result);
    else goOffline(gone ? noLongerYoursWords(server.name) : whyMissed(result.failure, server.name));
  }

  /** The server or account changed during a search, and whoever asked for the new one was given this search: look once more. */
  function again(): Promise<void> | undefined {
    return running && session && prefs().server && link.state !== "connected" ? search() : undefined;
  }

  function whyMissed(failure: PlexFailure, name: string): string {
    if (failure === "token" || failure === "forbidden") return notAcceptedWords(name);
    if (failure === "starting") return startingWords(name);
    if (session?.server?.connections.length === 0) return insecureWords(name);
    return offlineWords(name);
  }

  function goOnline({ connection, sections }: Reached): void {
    const before = link;
    const back = before.state !== "connected";
    // Another way in: what could not be played over the old one may be over this one.
    if (refusedAway && connection.uri !== before.connection?.uri) forgiveRefusal();
    link = { state: "connected", connection, nextAttemptAt: null, tries: 0, why: null };
    seenAt = now();
    if (back || before.connection?.uri !== connection.uri) {
      log.info("Connected to the Plex server", { way: connection.kind });
      saveServer({ local: connection.kind === "home", lastSeenAt: seenAt });
    }
    noteSections(sections);
    tellLibrary();
    later("check", CHECK_EVERY_MS, () => background("the regular check", check()));
    changed();
    if (!back) return;
    syncSoon();
    background("reading playlists", playlists.refresh());
  }

  function goOffline(why: string): void {
    cancel("check");
    cancel("sync");
    syncRun++;
    if (link.state === "connected" && seenAt !== null) saveServer({ lastSeenAt: seenAt });
    if (link.state !== "offline" || link.why !== why) log.info("The Plex server can't be used", { tries: link.tries });
    link = { state: "offline", connection: null, nextAttemptAt: now() + RETRY_EVERY_MS, tries: link.tries + 1, why };
    later("retry", RETRY_EVERY_MS, () => background("trying again", connect()));
    tellLibrary();
    changed();
  }

  async function check(): Promise<void> {
    const { connection } = link;
    const server = session?.server;
    if (link.state !== "connected" || !connection || !server) return;
    const mine = epoch;
    if (connection.kind !== "home" && server.connections.some((c) => c.kind === "home") && now() - triedBetterAt >= BETTER_WAY_EVERY_MS) {
      triedBetterAt = now();
      return connect();
    }
    try {
      await knock(api, connection, server);
    } catch {
      if (mine === epoch) await connect();
      return;
    }
    if (mine !== epoch || link.state !== "connected") return;
    if (unlisted.size > 0) {
      const before = unlisted.size;
      await listAgain(() => mine === epoch && link.state === "connected");
      if (mine !== epoch || link.state !== "connected") return;
      if (unlisted.size < before) syncSoon();
    }
    seenAt = now();
    later("check", CHECK_EVERY_MS, () => background("the regular check", check()));
    changed();
  }

  /**
   * The libraries the server has now. One the streamer includes stays when it is not listed, and says why it
   * can't play: a server may answer before it is ready, and a friend may share a library again.
   */
  function noteSections(sections: readonly PlexSection[]): void {
    const { server, libraries } = prefs();
    if (!server) return;
    const missing = included().filter(({ key }) => !sections.some((s) => s.key === key));
    unlisted.clear();
    for (const { key } of missing) unlisted.add(key);
    told = undefined;
    const listed = sections.map(({ key, name }) => ({ ...(libraries.find((l) => l.key === key) ?? newLibrary(key, name)), name }));
    const next = [...listed, ...missing];
    if (JSON.stringify(next) !== JSON.stringify(libraries)) save((s) => ({ ...s, libraries: next }));
  }

  /** Whether a library the server stopped listing is back. */
  async function listAgain(wanted: () => boolean): Promise<void> {
    const sections = await json("/library/sections").then(readSections, () => null);
    if (!sections || !wanted()) return;
    noteSections(sections);
    tellLibrary();
    changed();
  }

  // ---------------------------------------------------------------- a server that will not play away from home

  function forgiveRefusal(): void {
    refusedAway?.forget();
    refusedAway = null;
    failures.clear();
  }

  /** The server would not give a track's sound. Is it the track, the sign-in, or playing away from home? */
  async function whyRefused(trackId: string, failure: PlexFailure, converting: boolean): Promise<void> {
    if (failures.size >= 500) failures.clear();
    if (failure === "network" || failure === "timeout") {
      failures.set(trackId, REASONS.noAnswerTrack);
      return doubt(failure);
    }
    if (failure !== "token" && failure !== "forbidden") {
      failures.set(trackId, failure === "missing" ? REASONS.gone : converting ? REASONS.notConverted : REASONS.refusedTrack);
      return;
    }
    failures.set(trackId, REASONS.refusedTrack);
    const mine = epoch;
    const { connection } = link;
    try {
      await json("/library/sections");
    } catch {
      return; // the sign-in, or the server itself: `json` has started looking
    }
    // It answers everything but the sound, and not from home: that is its rule about playing away.
    if (mine !== epoch || !connection || connection.kind === "home" || link.connection?.uri !== connection.uri) return;
    refusedAway?.forget();
    const askAgain = (): void => {
      forgiveRefusal();
      tellLibrary();
      changed();
    };
    refusedAway = { forget: schedule(askAgain, REFUSED_AGAIN_MS) };
    log.info("The Plex server will not play away from its home network", { way: connection.kind });
    tellLibrary();
    changed();
  }

  // ---------------------------------------------------------------- reading the libraries

  function syncSoon(): void {
    cancel("sync");
    const mine = ++syncRun;
    const wanted = (): boolean => mine === syncRun && link.state === "connected";
    const before = syncing;
    syncing = (async () => {
      await before;
      if (wanted()) await syncAll(wanted);
    })().catch((err: unknown) => log.warn("Reading Plex libraries failed", { reason: err instanceof Error ? err.message : "unknown" }));
  }

  async function syncAll(wanted: () => boolean): Promise<void> {
    const server = prefs().server?.id;
    if (!server) return;
    let broken = false;
    /** The server answers, but has nothing for this library, or not for this account: its list says whether it has gone from it. */
    const takenOff = async (key: string, err: unknown): Promise<boolean> => {
      if (!["missing", "forbidden"].includes(failureOf(err))) return false;
      await listAgain(wanted);
      return unlisted.has(key) || !library(key);
    };
    if (unlisted.size > 0) await listAgain(wanted);
    if (!wanted()) return;
    for (const { key } of prefs().libraries.filter((l) => !unlisted.has(l.key))) {
      try {
        const counts = await countLibrary(json, key);
        if (!wanted()) return;
        saveLibrary(key, counts);
        changed();
      } catch (err) {
        if (!wanted()) return;
        if (!(await takenOff(key, err))) broken = true;
        if (!wanted()) return;
      }
    }
    for (const { key } of included().filter((l) => !unlisted.has(l.key))) {
      try {
        await readLibrary(server, key, () => wanted() && library(key)?.included === true);
        reads.delete(key);
      } catch (err) {
        if (!wanted()) return;
        if (err instanceof SyncStopped) continue;
        const gone = await takenOff(key, err);
        if (!wanted()) return;
        if (gone) {
          reads.delete(key);
          continue;
        }
        broken = true;
        reads.set(key, { state: "stopped" });
        log.info("Reading a Plex library stopped", { failure: failureOf(err) });
      }
      changed();
    }
    later("sync", broken ? SYNC_AGAIN_MS : SYNC_EVERY_MS, syncSoon);
  }

  async function readLibrary(server: string, key: string, wanted: () => boolean): Promise<void> {
    const record = (): PlexLibraryRecord => library(key) ?? newLibrary(key, "Music");
    const source = sourceId(server, key);
    const writer = writerFor(server, record());
    const ids = held.get(source) ?? new Set(writer.ids());
    held.set(source, ids);
    const seen = seenIds.get(key) ?? { ids: null };
    seenIds.set(key, seen);
    await syncLibrary({
      json,
      server,
      secret: clientId,
      writer: {
        upsert(tracks) {
          writer.upsert(tracks);
          for (const t of tracks) ids.add(t.id);
        },
        remove(gone) {
          writer.remove(gone);
          for (const id of gone) ids.delete(id);
        },
        setUnavailable: (which, why) => writer.setUnavailable(which, why),
        ids: () => writer.ids(),
      },
      wanted,
      record,
      save: (change) => saveLibrary(key, change),
      progress(done, total) {
        reads.set(key, { state: "syncing", done, total });
        changed();
      },
      seen,
      now,
    });
  }

  // ---------------------------------------------------------------- the account

  /** Everything that belongs to the sign-in or the server stops, before any wait. */
  function leave(): void {
    if (link.state === "connected" && seenAt !== null) saveServer({ lastSeenAt: seenAt });
    epoch++;
    syncRun++;
    session = null;
    seenAt = null;
    listed = null;
    problem = null;
    forgiveRefusal();
    for (const name of [...timers.keys()]) cancel(name);
    link = { state: "offline", connection: null, nextAttemptAt: null, tries: 0, why: null };
    reads.clear();
    streaming.clear();
    conversions.clear();
    playlists.clear();
  }

  /** Plex does not accept the sign-in any more. The tracks stay, and say why they can't play. */
  function lapse(reason: string): void {
    leave();
    save((s) => ({ ...s, account: { id: s.account?.id ?? "unknown", name: s.account?.name ?? "", lapsed: reason } }));
    log.info("The Plex sign-in has ended");
    tellLibrary();
    changed();
    void secrets.remove().catch(() => log.warn("Could not remove the ended Plex sign-in"));
  }

  async function beginSignIn(): Promise<PlexState> {
    if (deps.plex === "off" || !running) throw new IpcMethodError("unavailable", REASONS.off);
    if (session || (signIn && signIn.expiresAt > now())) return view();
    endSignIn();
    const mine = epoch;
    try {
      if (clientId === "") clientId = await secrets.clientId();
    } catch {
      throw new IpcMethodError("unavailable", REASONS.notSaved);
    }
    // The key goes with the code, so the approved sign-in is the short-lived kind (developer.plex.tv, JWT authentication).
    let key: DeviceKey;
    try {
      key = makeDeviceKey();
    } catch {
      throw new IpcMethodError("unavailable", REASONS.notStarted);
    }
    deps.registerSecret(key.d);
    let answer: unknown;
    try {
      answer = await api.json(authBase, "/api/v2/pins", { method: "POST", body: { jwk: key.jwk, strong: true } });
    } catch (err) {
      const failure = failureOf(err);
      throw new IpcMethodError(
        "unavailable",
        failure === "network" || failure === "timeout" ? REASONS.noAnswer : failure === "busy" ? REASONS.busy : REASONS.notStarted,
      );
    }
    const pin = isRow(answer) ? answer : {};
    const id = numberOf(pin.id);
    const code = textOf(pin.code, 64);
    if (!id || !/^[A-Za-z0-9]+$/.test(code)) throw new IpcMethodError("unavailable", REASONS.notStarted);
    if (mine !== epoch || !running) return view();
    // Plex's own page, always: never an address out of the answer.
    const url = `https://app.plex.tv/auth#?clientID=${encodeURIComponent(clientId)}&code=${code}&context%5Bdevice%5D%5Bproduct%5D=ShowSteward`;
    const lastsSec = Math.min(numberOf(pin.expiresIn) ?? 1800, 3600);
    signIn = { id, code, url, expiresAt: now() + lastsSec * 1000, cancelPoll: () => undefined, key };
    pollLater(signIn, POLL_EVERY_MS);
    log.info("Plex sign-in waiting for approval");
    changed();
    return view();
  }

  function endSignIn(why: string | null = null): void {
    signIn?.cancelPoll();
    signIn = null;
    problem = why;
  }

  function pollLater(pending: SignIn, ms: number): void {
    pending.cancelPoll = schedule(() => background("the sign-in", poll(pending)), ms);
  }

  async function poll(pending: SignIn): Promise<void> {
    if (signIn !== pending) return;
    const expired = (): void => {
      endSignIn(REASONS.codeExpired);
      changed();
    };
    if (now() >= pending.expiresAt) return expired();
    let token = "";
    let wait = POLL_EVERY_MS;
    try {
      // Signed by the key sent with the code: only this copy can collect the sign-in.
      const signed = deviceJwt(pending.key, clientId, now());
      deps.registerSecret(signed);
      const answer = await api.json(authBase, `/api/v2/pins/${pending.id}`, { query: { deviceJWT: signed } });
      token = isRow(answer) ? textOf(answer.authToken, 5000) : "";
    } catch (err) {
      if (signIn !== pending) return;
      const failure = failureOf(err);
      if (failure === "missing") return expired();
      if (failure === "refused") {
        endSignIn(REASONS.keyRefused);
        return changed();
      }
      // Anything else passes: the code is still good, so the wait goes on.
      if (failure === "busy") wait = 5 * POLL_EVERY_MS;
    }
    if (token !== "") deps.registerSecret(token);
    if (signIn !== pending) return;
    if (token === "") return pollLater(pending, wait);
    await approved(pending, token);
  }

  async function approved(pending: SignIn, token: string): Promise<void> {
    let who: unknown = null;
    try {
      who = await api.json(accountBase, "/api/v2/user", { token });
    } catch {
      // Only for the name.
    }
    if (signIn !== pending) return;
    const row = isRow(who) ? who : {};
    const name = [row.username, row.title, row.friendlyName].map((n) => textOf(n, 100)).find((n) => n !== "") ?? "your Plex account";
    const id = shortId(String(numberOf(row.id) ?? (textOf(row.uuid) || name)));
    const signedIn: PlexSession = { token, server: null, key: pending.key, renewedAt: now() };
    try {
      await secrets.save(signedIn);
    } catch {
      if (signIn !== pending) return;
      endSignIn(REASONS.notSaved);
      return changed();
    }
    if (signIn !== pending) {
      // Cancelled while it was being saved: it must not stay.
      await secrets.remove().catch(() => log.warn("Could not remove a cancelled Plex sign-in"));
      return;
    }
    endSignIn();
    epoch++;
    unreadable = false;
    // Another account: the old one's server and music go. The same one again: they are still there.
    if (prefs().account && prefs().account?.id !== id) {
      dropServer();
      save((s) => ({ ...s, server: null, libraries: [] }));
    }
    session = signedIn;
    save((s) => ({ ...s, account: { id, name, lapsed: null } }));
    log.info("Signed in to Plex");
    renewLater(RENEW_AFTER_MS);
    if (prefs().server) link = { ...link, state: "connecting", why: null, tries: 0 };
    tellLibrary();
    changed();
    background(
      "finding servers",
      findServers().catch(() => undefined),
    ); // its failure is on `problem`
    if (prefs().server) background("connecting", connect());
  }

  async function signOut(): Promise<null> {
    endSignIn();
    const had = session !== null || prefs().account !== null;
    dropServer();
    leave();
    unreadable = false;
    save((s) => ({ ...s, account: null, server: null, libraries: [] }));
    changed();
    if (had) deps.onSignedOut?.();
    try {
      await secrets.remove();
    } catch {
      throw new IpcMethodError("internal", REASONS.notRemoved);
    }
    log.info("Signed out of Plex");
    return null;
  }

  /**
   * X-04 "Remove this server": its libraries' tracks leave the library and the queue, as when signing out, but the
   * sign-in is kept, so another server can be chosen on the Plex page. Saved first: one that can't be kept is not changed.
   */
  async function removeServer(): Promise<null> {
    if (!session) throw new IpcMethodError("unavailable", REASONS.signedOut);
    if (!prefs().server) return null;
    const mine = epoch;
    const next: PlexSession = { ...session, server: null };
    try {
      await secrets.save(next);
    } catch {
      throw new IpcMethodError("internal", REASONS.serverNotSaved);
    }
    if (mine !== epoch || !session) throw new IpcMethodError("unavailable", REASONS.signedOut);
    dropServer();
    leave();
    session = next;
    save((s) => ({ ...s, server: null, libraries: [] }));
    changed();
    log.info("The Plex server was removed; still signed in");
    return null;
  }

  // ---------------------------------------------------------------- choosing a server

  /** Answers soon after Plex has listed them; whether a slow one is there, and its libraries, follow on `plex.state`. */
  async function findServers(): Promise<PlexState> {
    if (!session) throw new IpcMethodError("unavailable", REASONS.signedOut);
    const mine = epoch;
    let servers: FoundServer[];
    try {
      servers = await askForServers();
    } catch (err) {
      if (mine !== epoch) return view();
      problem = failureOf(err) === "busy" ? REASONS.busy : REASONS.noAnswer;
      changed();
      throw new IpcMethodError("unavailable", problem);
    }
    if (mine !== epoch) return view();
    problem = null;
    const next: Listed[] = servers.map((server) => {
      const before = listed?.find((l) => l.server.id === server.id);
      if (server.token) deps.registerSecret(server.token);
      return { server, online: before?.online ?? false, local: before?.local ?? false, musicLibraries: before?.musicLibraries ?? null };
    });
    listed = next;
    changed();
    const looks = next.map(async (entry) => {
      const result = await reach(api, entry.server);
      if (listed !== next) return;
      entry.online = result.ok;
      entry.local = result.ok && result.connection.kind === "home";
      if (result.ok) {
        entry.musicLibraries = result.sections.length;
        entry.server.lastSeenAt = now();
      }
      changed();
    });
    await atMost(3_000, Promise.all(looks));
    return view();
  }

  async function useServer(id: string): Promise<{ ok: boolean; message: string | null }> {
    const no = (message: string) => ({ ok: false, message });
    if (!session) return no(REASONS.signedOut);
    const server = listed?.find((l) => l.server.id === id)?.server;
    if (!server) return no(REASONS.notListed);
    if (prefs().server?.id === id && link.state === "connected") return { ok: true, message: null };
    const mine = epoch;
    const result = await reach(api, server);
    if (mine !== epoch || !session) return no(REASONS.signedOut);
    if (!result.ok) return no(server.insecure ? insecureWords(server.name) : whyMissed(result.failure, server.name));
    const next: PlexSession = { ...session, server: toSession(server) };
    try {
      // Saved first: a server that can't be kept is not changed to.
      await secrets.save(next);
    } catch {
      return no(REASONS.serverNotSaved);
    }
    if (mine !== epoch) {
      // Signed out while it was being saved: it must not stay.
      if (!session) await secrets.remove().catch(() => log.warn("Could not remove the Plex sign-in"));
      return no(REASONS.signedOut);
    }
    const keep = listed;
    // A renewal while it was being saved has the newer token.
    const renewed = session ?? next;
    if (prefs().server?.id !== id) dropServer();
    leave();
    listed = keep;
    session = { ...renewed, server: next.server };
    carryOnRenewing();
    if (prefs().server?.id !== id) {
      save((s) => ({ ...s, server: { id, name: server.name, owned: server.owned, local: false, lastSeenAt: null }, libraries: [] }));
    }
    goOnline(result);
    // S-M09's next step shows how many tracks each library has: most servers can say before it opens.
    await atMost(1_000, syncing);
    return { ok: true, message: null };
  }

  function setLibraries(wanted: readonly { key: string; label: MusicLabel }[]): null {
    const { server, libraries } = prefs();
    if (!session || !server) throw new IpcMethodError("unavailable", session ? REASONS.noServer : REASONS.signedOut);
    if (wanted.some((w) => !libraries.some((l) => l.key === w.key))) throw new IpcMethodError("bad_request", REASONS.libraryGone);
    const picked = (key: string): boolean => wanted.some((w) => w.key === key);
    for (const { key } of included()) if (!picked(key)) dropSource(server.id, key);
    save((s) => ({
      ...s,
      libraries: s.libraries.map((l) => {
        if (picked(l.key)) return { ...l, included: true };
        // Left out: its tracks are gone, so the next read starts at the top.
        return l.included ? { ...newLibrary(l.key, l.name), tracks: l.tracks, artists: l.artists, albums: l.albums } : l;
      }),
    }));
    for (const { key, label } of wanted) {
      const record = library(key);
      if (!record) continue;
      const source = sourceId(server.id, key);
      const writer = writerFor(server.id, record);
      if (!held.has(source)) {
        held.set(source, new Set(writer.ids()));
        writer.setUnavailable("all", whyNone());
      }
      if (deps.library.sourceLabel(source) !== label) deps.library.setSourceLabel(source, label);
    }
    if (link.state === "connected") syncSoon();
    changed();
    return null;
  }

  // ---------------------------------------------------------------- what windows see

  function syncView(record: PlexLibraryRecord): PlexState["libraries"][number]["sync"] {
    if (!record.included) return { state: "idle" };
    const read = reads.get(record.key);
    const { done } = record;
    const total = record.total || record.tracks;
    if (unlisted.has(record.key) && link.state === "connected") return { state: "stopped", done, total, why: whyNone() ?? REASONS.unlisted };
    if (read?.state === "syncing" && link.state === "connected") return read;
    // With the server away, the reason is the one everything else gives; reading starts again when it is back.
    if (read?.state === "stopped")
      return { state: "stopped", done, total, why: link.state === "connected" ? REASONS.readStopped : (whyNone() ?? REASONS.readStopped) };
    if (record.complete && record.syncedAt !== null) return { state: "synced", at: record.syncedAt };
    if (link.state === "connected") return { state: "syncing", done, total };
    return { state: "stopped", done, total, why: whyNone() ?? REASONS.connecting };
  }

  function accountView(): PlexState["account"] {
    const who = prefs().account;
    if (signIn) return { status: "awaiting-approval", code: signIn.code, url: signIn.url, expiresAt: signIn.expiresAt };
    if (session) return { status: "signed-in", name: who?.name ?? "" };
    const reason = who?.lapsed ?? (unreadable ? REASONS.unreadable : null);
    return who && reason ? { status: "needs-sign-in", name: who.name, reason } : { status: "signed-out" };
  }

  function view(): PlexState {
    const { server, libraries, tellPlex, showPlaylists } = prefs();
    return {
      account: accountView(),
      servers:
        listed?.map(({ server: s, online, local, musicLibraries }) => ({
          id: s.id,
          name: s.name,
          owned: s.owned,
          local,
          online,
          lastSeenAt: s.lastSeenAt,
          musicLibraries,
        })) ?? null,
      server: server
        ? {
            id: server.id,
            name: server.name,
            owned: server.owned,
            local: server.local,
            online: link.state === "connected",
            lastSeenAt: seenAt ?? server.lastSeenAt,
            musicLibraries: libraries.length,
            connection: link.state,
            nextAttemptAt: link.nextAttemptAt,
            route: link.connection?.kind ?? null,
          }
        : null,
      libraries: server
        ? libraries.map((l) => ({
            key: l.key,
            name: l.name,
            included: l.included,
            tracks: l.tracks,
            artists: l.artists,
            albums: l.albums,
            label: deps.library.sourceLabel(sourceId(server.id, l.key)),
            sync: syncView(l),
          }))
        : [],
      tellPlex,
      showPlaylists,
      problem: problem ?? (session && server && (refusedAway || link.state === "offline") ? whyNone() : null),
    };
  }

  // ---------------------------------------------------------------- the player's side

  const streaming = createStreaming({
    async open(path, options) {
      const first = there();
      try {
        return await api.open(first.uri, path, { ...options, token: first.token });
      } catch (err) {
        if (options.signal.aborted) throw err;
        // The way may have changed (the laptop left home): look again, and ask once more if it is there.
        await connect();
        const next = there();
        return api.open(next.uri, path, { ...options, token: next.token });
      }
    },
    onRefused: (trackId, failure, converting) => background("finding out why a track was refused", whyRefused(trackId, failure, converting)),
    conversions,
  });

  const playlists = createPlexPlaylists({
    json,
    send,
    server: () => {
      const server = session?.server;
      return server && link.state === "connected" && prefs().showPlaylists ? { id: server.id, machineId: server.machineId, secret: clientId } : null;
    },
    whyNot: () => (prefs().showPlaylists ? (whyNone() ?? REASONS.noServer) : REASONS.playlistsOff),
    sourceOf,
  });

  const whyNotTrack = (id: string): string | null => {
    const source = sourceOf(id);
    const { server } = prefs();
    if (server && [...unlisted].some((key) => sourceId(server.id, key) === source)) return whyNone() ?? REASONS.unlisted;
    return whyNone() ?? (source === null ? REASONS.notIncluded : null);
  };

  const health = (): HealthStatus => {
    const { account: who, server } = prefs();
    const ended = who?.lapsed ?? (unreadable ? REASONS.unreadable : null);
    if (ended) return { state: "degraded", reason: `${ended} Sign in again on the Plex page.` };
    if (!session || !server) return { state: "off", off: "not-set-up", reason: "Plex isn't connected." };
    if (refusedAway) return { state: "degraded", reason: refusedAwayWords(server.name) };
    if (link.state === "offline") return { state: "degraded", reason: `${link.why ?? offlineWords(server.name)} Its tracks are skipped until it's back.` };
    return { state: "ok" };
  };

  const provider: MusicProvider = {
    id: "plex",
    displayName: "Plex",
    capabilities: {
      playback: "full",
      // Searching and browsing are the shared library's.
      search: false,
      browse: false,
      playlists: "read-write",
      artwork: true,
      urlsExpire: false,
    },
    async resolve(track) {
      const why = whyNotTrack(track.id) ?? failures.get(track.id) ?? null;
      failures.delete(track.id);
      const parts = parseTrackId(track.id);
      if (why !== null || !parts) throw new Error(why ?? REASONS.notIncluded);
      const mine = epoch;
      let file: PlexFile | null;
      let gainDb: number | null;
      try {
        // Asked now, not kept from the sync: a file's address on the server changes when the file does.
        const about = await readMetadata(json, parts.ratingKey);
        file = fileOf(about);
        // In the same answer, so levelling costs no request and no wait. None: the page measures the track as it plays.
        gainDb = loudnessGainOf(about);
      } catch (err) {
        throw new Error(failureOf(err) === "missing" ? REASONS.gone : (whyNone() ?? REASONS.noAnswerTrack), { cause: err });
      }
      if (mine !== epoch) throw new Error(whyNone() ?? REASONS.notIncluded);
      if (!file) throw new Error(REASONS.noFile);
      return { url: streaming.ticket(track.id, parts.ratingKey, file), ...(gainDb === null ? {} : { gainDb }) };
    },
    available: (track) => whyNotTrack(track.id) === null,
    health,
  };

  const reporter = createReporter({
    enabled: (server) => prefs().tellPlex && link.state === "connected" && prefs().server?.id === server,
    send,
    metadata: (ratingKey) => readMetadata(json, ratingKey),
    now,
    schedule,
    logger: log,
  });

  async function picture(key: string): Promise<Uint8Array | null> {
    const server = prefs().server;
    const path = server && clientId ? artworkPath(key, server.id, clientId) : null;
    if (!path) return null;
    try {
      const { body, type } = await onServer((uri, token) => api.bytes(uri, path, MAX_PICTURE_BYTES, { token }));
      return /^image\//i.test(type) ? body : null;
    } catch {
      return null; // asked for again when it is next wanted
    }
  }

  // ---------------------------------------------------------------- start and stop

  async function loadSession(): Promise<void> {
    const { account: who, server } = prefs();
    if (!who || who.lapsed || session) return;
    const mine = epoch;
    let loaded: PlexSession | null;
    try {
      clientId = await secrets.clientId();
      loaded = await secrets.load();
      unreadable = false;
    } catch {
      unreadable = true;
      return;
    }
    if (mine !== epoch || session) return;
    if (!loaded) {
      save((s) => ({ ...s, account: { ...who, lapsed: REASONS.missing } }));
      return;
    }
    // Settings brought in from a backup or another computer can name another server than the sign-in does.
    session = { ...loaded, server: loaded.server && loaded.server.id === server?.id ? loaded.server : null };
    if (server) link = { ...link, state: "connecting", why: null };
  }

  /** Renews a short-lived sign-in when it is due, or moves one of the older kind over. */
  function carryOnRenewing(): void {
    if (!session) return;
    if (!session.key || session.renewedAt === null) return background("moving to the short-lived sign-in", moveToShortLived());
    renewLater(Math.max(0, session.renewedAt + RENEW_AFTER_MS - now()));
  }

  /** After the sign-in was loaded: to the server at once, and to Plex to ask whether the sign-in still stands. */
  function carryOn(): void {
    tellLibrary();
    changed();
    if (!session) return;
    carryOnRenewing();
    if (prefs().server) background("connecting", connect());
    // Only 401 and 498 mean no, and `account` ends it then. Anything else is no answer, not a refusal.
    background(
      "checking the sign-in",
      account("/api/v2/user").catch(() => undefined),
    );
  }

  return {
    async start() {
      running = true;
      if (deps.plex === "off") return;
      await conversions.start().catch(() => undefined);
      const { server } = prefs();
      cleanups.push(deps.library.artwork.later(ARTWORK_PREFIX, picture), deps.library.onChange(labelsMayHaveChanged));
      if (server) for (const record of included()) held.set(sourceId(server.id, record.key), new Set(writerFor(server.id, record).ids()));
      await loadSession();
      carryOn();
    },

    async stop() {
      if (!running) return;
      running = false;
      endSignIn();
      if (link.state === "connected" && seenAt !== null) saveServer({ lastSeenAt: seenAt });
      epoch++;
      syncRun++;
      forgiveRefusal();
      for (const name of [...timers.keys()]) cancel(name);
      for (const cleanup of cleanups.splice(0)) cleanup();
      streaming.clear();
      await conversions.stop();
    },

    state: view,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    health,

    handlers: {
      "plex.get": () => view(),
      "plex.signIn": () => {
        beginning ??= beginSignIn().finally(() => {
          beginning = null;
        });
        return beginning;
      },
      "plex.cancelSignIn": () => {
        endSignIn();
        changed();
        return null;
      },
      "plex.signOut": signOut,
      "plex.removeServer": removeServer,
      "plex.findServers": findServers,
      "plex.useServer": ({ id }) => useServer(id),
      "plex.setLibraries": ({ libraries }) => setLibraries(libraries),
      "plex.sync": () => {
        if (link.state !== "connected") throw new IpcMethodError("unavailable", whyNone() ?? REASONS.connecting);
        syncSoon();
        return null;
      },
      "plex.retry": async () => {
        if (!session) {
          if (deps.plex !== "off" && running) {
            await loadSession();
            carryOn();
          }
          return null;
        }
        forgiveRefusal();
        if (link.state === "offline") link = { ...link, state: "connecting", nextAttemptAt: null, tries: 0 };
        tellLibrary();
        changed();
        background("trying again", connect());
        return null;
      },
      "plex.setOptions": ({ tellPlex, showPlaylists }) => {
        save((s) => ({ ...s, tellPlex: tellPlex ?? s.tellPlex, showPlaylists: showPlaylists ?? s.showPlaylists }));
        if (showPlaylists === false) playlists.clear();
        else if (showPlaylists === true) background("reading playlists", playlists.refresh());
        changed();
        return null;
      },
    },

    provider,
    playlists,
    stream: streaming.source,
    watchPlayer: (player) => reporter.watch(player),
  };
}
