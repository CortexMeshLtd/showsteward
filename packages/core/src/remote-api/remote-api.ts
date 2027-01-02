/**
 * The Remote API (decision record 12; roadmap 11.1; docs/v2/12-remote-api.md): HTTP and a
 * WebSocket state feed for decks, the Stream Deck plugin and other remote controls, running the
 * one action list (../remote-actions).
 *
 * - The loopback listener (127.0.0.1) runs while the Core runs. Nothing can use it without a key.
 * - The LAN listener (every interface, its own port) runs only while "Web deck" is switched on
 *   (S-21), and accepts only paired devices from the home network.
 * - Each client has a token, shown once. Only its SHA-256 digest is kept, in the secret store.
 *   Revoking a client deletes the digest and closes its feeds at once.
 * - ShowSteward's own plugins (Stream Deck, Loupedeck) connect by themselves (decision 44): a local
 *   key, made fresh at each start, is in the connection file they read (connection-file.ts). It
 *   works on the loopback listener only, and is never logged, published or kept.
 * - While running, the loopback port is also written to `<dataRoot>/remote-api.json` (never a key),
 *   where other apps on this PC find it.
 */
import { rm, writeFile } from "node:fs/promises";
import { hostname, networkInterfaces } from "node:os";
import path from "node:path";
import { IpcMethodError } from "../ipc/index.js";
import {
  REMOTE_ACTION_GROUP_LABELS,
  REMOTE_DEFAULT_LAN_PORT,
  REMOTE_DEFAULT_PORT,
  REMOTE_DEFAULTS,
  REMOTE_ENDPOINT_FILE,
  REMOTE_LIMITS,
  REMOTE_SCOPE_LABELS,
  DECK_PAIR_PATH,
  LOCAL_APP_NAMES,
  parseLocalApp,
  remoteActionsFor,
  resolveDeckPress,
  type DeckInfo,
  type DeckPanic,
  type LocalAppId,
  type LocalHardware,
  type DeckRecent,
  type DeckSettings,
  type PairStartResult,
  remoteSettingsSchema,
  type RemoteActionCall,
  type RemoteActionResult,
  type RemoteApiState,
  type RemoteChoices,
  type RemoteClient,
  type RemoteClientKind,
  type RemoteDeviceForm,
  type RemoteScope,
  type RemoteSettings,
  type RemoteState,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { Clock, Logger, SecretStore } from "../ports/index.js";
import { defineArea, useThenSay, type Settings } from "../settings/index.js";
import { lanAddresses } from "./access.js";
import { removeConnectionFile, writeConnectionFile } from "./connection-file.js";
import { createListener, type Listener, type ListenerClient } from "./listener.js";
import { createPairing, deviceFormFrom, deviceNameFrom, uniqueName } from "./pairing.js";
import { digestSecretName, looksLikeToken, newClientId, newRemoteToken, tokenDigest, tokenMatches } from "./tokens.js";

export const remoteArea = defineArea<RemoteSettings>({
  name: "remote",
  version: 1,
  defaults: REMOTE_DEFAULTS,
  parse: (data) => remoteSettingsSchema.parse(data),
});

const LAST_USED_SAVE_MS = 60_000;
const FEED_DEBOUNCE_MS = 150;
const RECENT_DEBOUNCE_MS = 500;
/** How soon a key the password store would not give is read again. */
const KEY_RETRY_MS = 30_000;

export interface RemoteApiDeps {
  settings: Settings;
  secrets: SecretStore;
  dataRoot: string;
  /** Where the connection file for ShowSteward's own plugins goes; null writes none (tests). */
  connectionDir?: string | null;
  clock: Clock;
  logger: Logger;
  /** Runs one action (the one runner). */
  run: (call: RemoteActionCall, from: "deck" | "api", app: string | undefined, client: string) => Promise<RemoteActionResult>;
  /** K-06: the pinned panic key was used. Answers what to say back. */
  panic: (what: DeckPanic) => string;
  /** A client's last feed closed, or its key was revoked: whatever it was holding ends. */
  clientGone?: (client: string) => void;
  state: () => Promise<RemoteState>;
  choices: () => Promise<RemoteChoices>;
  /** The web deck's layouts (S-22). */
  deck: () => DeckSettings;
  /** K-03's read-only chat and events. */
  recent: () => Promise<DeckRecent>;
  /** The PC's name on the phone (K-01); default the system's host name. */
  pcName?: () => string;
  /** Tests only: a pairing phone's check code (pairing.ts). */
  pairingCheck?: (() => string | undefined) | undefined;
  /** The web deck's built page (index.html, assets/); without it the LAN listener serves only the API. */
  deckPageDir?: string | null;
  /** Overrides the port settings (tests: 0, any free port). */
  port?: number;
  lanPort?: number;
  /** Where the LAN listener binds (tests: 127.0.0.1, so nothing is opened to the network). */
  lanBind?: string;
  /** This PC's interfaces (tests pass their own). */
  interfaces?: () => ReturnType<typeof networkInterfaces>;
  /** Called after every change to listeners or clients. */
  onChange?: (state: RemoteApiState) => void;
}

export interface RemoteApi {
  start(): Promise<void>;
  stop(): Promise<void>;
  state(): RemoteApiState;
  /** Something the feed shows may have changed: the feed is brought up to date shortly. */
  stateMayHaveChanged(): void;
  health(): HealthStatus;
  readonly handlers: {
    "remote.get": () => RemoteApiState;
    "remote.setLan": (params: { enabled: boolean }) => Promise<RemoteApiState>;
    "remote.addClient": (params: { name: string; kind: RemoteClientKind; scopes: RemoteScope[] }) => Promise<{ client: RemoteClient; token: string }>;
    "remote.updateClient": (params: {
      id: string;
      name?: string | undefined;
      scopes?: RemoteScope[] | undefined;
      panicKey?: boolean | undefined;
    }) => Promise<RemoteApiState>;
    "remote.revoke": (params: { id: string }) => Promise<RemoteApiState>;
    "remote.pairStart": () => PairStartResult;
    "remote.pairStop": () => RemoteApiState;
    "remote.pairAnswer": (params: { id: string; allow: boolean }) => Promise<RemoteApiState>;
  };
  /** The deck layouts changed: paired decks read them again. */
  deckChanged(): void;
  /** New chat or events: tablet decks read their strip again (shortly). */
  recentChanged(): void;
}

export function createRemoteApi(deps: RemoteApiDeps): RemoteApi {
  const { settings } = deps;
  const log = deps.logger.child("remote-api");
  const digests = new Map<string, string>();
  /** Clients whose key could not be read (the password store is locked, or would not answer): they can't connect until it can. */
  const unread = new Set<string>();
  let keyTimer: ReturnType<typeof setTimeout> | null = null;
  const lastUsed = new Map<string, number>();
  let lastSavedUse = 0;
  let loopback: Listener | null = null;
  let lan: Listener | null = null;
  let problem: string | null = null;
  /** The connection file could not be written: the plugins can't find this ShowSteward. */
  let fileProblem: string | null = null;
  /** The local key, in memory only: a new one at each start, so one from an earlier run is refused. */
  const localKey = newRemoteToken();
  const localKeyDigest = tokenDigest(localKey);
  /** ShowSteward's own plugins that have connected since it started. */
  const localApps = new Map<LocalAppId, { version: string; lastSeenAt: number; connected: boolean; devices: LocalHardware["devices"] }>();
  let stopped = false;
  let feedTimer: ReturnType<typeof setTimeout> | null = null;
  let recentTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFeed = "";
  let lanChange: Promise<void> = Promise.resolve();
  const endpointFile = path.join(deps.dataRoot, REMOTE_ENDPOINT_FILE);
  const now = (): number => deps.clock.now().getTime();
  const interfaces = deps.interfaces ?? networkInterfaces;

  const current = (): RemoteSettings => settings.get(remoteArea);

  function state(): RemoteApiState {
    const s = current();
    const lanPort = lan?.port() ?? null;
    return {
      loopback: loopback?.port() ? { port: loopback.port()!, url: `http://127.0.0.1:${loopback.port()}/api/v1` } : null,
      lan: { enabled: s.lan.enabled, port: lanPort, addresses: lanPort === null ? [] : lanAddresses(interfaces()) },
      problem: problem ?? fileProblem ?? keyProblem(),
      clients: s.clients.map((c) => ({
        ...c,
        lastUsedAt: Math.max(lastUsed.get(c.id) ?? 0, c.lastUsedAt ?? 0) || null,
        connected: (loopback?.feeds(c.id) ?? 0) + (lan?.feeds(c.id) ?? 0),
      })),
      localApps: [...localApps].map(([id, seen]) => ({ id, ...seen })),
      pairing: pairing.state(),
    };
  }

  const changed = (): void => deps.onChange?.(state());
  const localClientId = (id: LocalAppId): string => `local:${id}`;

  async function addClient(
    name: string,
    kind: RemoteClientKind,
    scopes: RemoteScope[],
    form?: RemoteDeviceForm,
  ): Promise<{ client: RemoteClient; token: string }> {
    const s = current();
    if (s.clients.length >= REMOTE_LIMITS.maxClients)
      throw new IpcMethodError("bad_request", `ShowSteward keeps up to ${REMOTE_LIMITS.maxClients} remote controls. Remove one first.`);
    const id = newClientId();
    const token = newRemoteToken();
    const digest = tokenDigest(token);
    await deps.secrets.set(digestSecretName(id), digest);
    digests.set(id, digest);
    const client: RemoteClient = {
      id,
      name: name.trim(),
      kind,
      ...(form ? { form } : {}),
      scopes: [...new Set(scopes)],
      keyEnd: token.slice(-4),
      createdAt: now(),
      lastUsedAt: null,
    };
    await settings.update(remoteArea, (cur) => ({ ...cur, clients: [...cur.clients, client] }));
    log.info("a remote control was added", { client: id, kind, scopes: client.scopes });
    changed();
    return { client, token };
  }

  async function revoke(id: string): Promise<void> {
    // The key stops working first, then its feeds close, then it leaves the list for good. The
    // digest is tidied up last: one without a client opens nothing, so a failure there is only litter.
    digests.delete(id);
    unread.delete(id);
    loopback?.dropClient(id);
    lan?.dropClient(id);
    deps.clientGone?.(id);
    await settings.update(remoteArea, (s) => ({ ...s, clients: s.clients.filter((c) => c.id !== id) }));
    await deps.secrets.delete(digestSecretName(id)).catch((err: unknown) => log.warn("could not delete a revoked key's digest", { error: err }));
    lastUsed.delete(id);
    log.info("a remote control was revoked", { client: id });
    changed();
  }
  const pcName = (): string => (deps.pcName ?? hostname)() || "this PC";
  // K-01: pairing a phone or tablet (pairing.ts). A key nobody collected is revoked again.
  let revoking: Promise<void> = Promise.resolve();
  const pairing = createPairing({
    now,
    pcName,
    onChange: () => changed(),
    check: deps.pairingCheck,
    revoke: (id) => {
      revoking = revoking.then(() => revoke(id)).catch((err: unknown) => log.warn("could not revoke an uncollected key", { error: err }));
    },
  });

  // ---------- the keys

  /** Reads one client's digest. One the password store won't give costs only that client, and is read again shortly. */
  async function readKey(id: string): Promise<void> {
    try {
      const digest = await deps.secrets.get(digestSecretName(id));
      unread.delete(id);
      // Removed while it was read: its key stays off.
      if (!current().clients.some((c) => c.id === id)) return;
      if (digest) digests.set(id, digest);
      else log.warn("a client's key is missing from the secret store; it can't connect until added again", { client: id });
    } catch (err) {
      if (!unread.has(id)) log.warn("could not read a client's key; trying again shortly", { client: id, error: err });
      unread.add(id);
    }
  }

  function readKeysAgainSoon(): void {
    if (keyTimer || stopped || unread.size === 0) return;
    keyTimer = setTimeout(() => {
      keyTimer = null;
      const before = unread.size;
      void Promise.all([...unread].map(readKey)).then(() => {
        if (unread.size !== before) changed();
        readKeysAgainSoon();
      });
    }, KEY_RETRY_MS);
    keyTimer.unref?.();
  }

  const keyProblem = (): string | null =>
    unread.size === 0
      ? null
      : `${unread.size === 1 ? "One phone, tablet or app" : `${unread.size} phones, tablets or apps`} can't connect: this computer's password store would not give ShowSteward ${unread.size === 1 ? "its key" : "their keys"}. ShowSteward keeps trying.`;

  // ---------- who is calling

  function authenticate(token: string): ListenerClient | null {
    if (!looksLikeToken(token)) return null;
    const digest = tokenDigest(token);
    for (const client of current().clients) {
      const stored = digests.get(client.id);
      if (stored && stored.length === digest.length && tokenMatches(token, stored))
        return { id: client.id, name: client.name, kind: client.kind, scopes: client.scopes };
    }
    return null;
  }

  /** The loopback listener also takes the local key. ShowSteward's own plugins have every scope: they are the streamer's own decks. */
  function authenticateLocal(token: string, appText: string | null): ListenerClient | null {
    if (!looksLikeToken(token) || !tokenMatches(token, localKeyDigest)) return authenticate(token);
    const scopes: RemoteScope[] = ["look", "control", "moderate"];
    const app = parseLocalApp(appText);
    if (!app) return { id: "local", name: "An app on this PC", kind: "app", scopes };
    const before = localApps.get(app.id);
    localApps.set(app.id, { version: app.version, lastSeenAt: now(), connected: before?.connected ?? false, devices: before?.devices ?? [] });
    if (before?.version !== app.version) {
      log.info("a ShowSteward plugin connected", { app: app.id, version: app.version });
      changed();
    }
    return { id: localClientId(app.id), name: LOCAL_APP_NAMES[app.id], kind: "app", scopes, app: LOCAL_APP_NAMES[app.id] };
  }

  /** The clients that had a feed open at the last change. */
  let withFeeds: ReadonlySet<string> = new Set();

  /** A feed opened or closed: which plugins are connected, when they last were, and who has gone. */
  function feedsChanged(): void {
    // A feed just opened is sent the state by itself, and one that closed may open again having missed some: nothing is a repeat to them.
    lastFeed = "";
    const before = withFeeds;
    withFeeds = new Set([...(loopback?.feedClients() ?? []), ...(lan?.feedClients() ?? [])]);
    for (const id of before) if (!withFeeds.has(id)) deps.clientGone?.(id);
    for (const [id, app] of localApps) {
      const connected = (loopback?.feeds(localClientId(id)) ?? 0) > 0;
      // A plugin that has gone says nothing more about what is plugged in.
      if (connected !== app.connected) localApps.set(id, { ...app, connected, lastSeenAt: now(), ...(connected ? {} : { devices: [] }) });
    }
    changed();
  }

  /** S-21's Stream Deck row: what a plugin says is plugged in. */
  function hardware(client: ListenerClient, report: LocalHardware): void {
    const id = client.id.startsWith("local:") ? (client.id.slice("local:".length) as LocalAppId) : null;
    const app = id ? localApps.get(id) : undefined;
    if (!id || !app || JSON.stringify(app.devices) === JSON.stringify(report.devices)) return;
    localApps.set(id, { ...app, devices: report.devices });
    changed();
  }

  function used(client: ListenerClient): void {
    if (client.id.startsWith("local")) return;
    lastUsed.set(client.id, now());
    if (now() - lastSavedUse < LAST_USED_SAVE_MS) return;
    lastSavedUse = now();
    void settings
      .update(remoteArea, (s) => ({ ...s, clients: s.clients.map((c) => (lastUsed.has(c.id) ? { ...c, lastUsedAt: lastUsed.get(c.id)! } : c)) }))
      .catch((err: unknown) => log.warn("could not save when clients were last used", { error: err }));
  }

  // ---------- the routes

  /** S-21's switch for one device; on until it is switched off. */
  const hasPanicKey = (id: string): boolean => current().clients.find((c) => c.id === id)?.panicKey ?? true;

  const api = (from: "deck" | "api") => ({
    actions: () => ({
      groups: Object.entries(REMOTE_ACTION_GROUP_LABELS).map(([id, label]) => ({ id, label })),
      scopes: Object.entries(REMOTE_SCOPE_LABELS).map(([id, label]) => ({ id, label })),
      actions: remoteActionsFor("deck"),
    }),
    choices: deps.choices,
    state: deps.state,
    run: (call: RemoteActionCall, client: ListenerClient) => deps.run(call, client.kind === "device" ? "deck" : from, client.app, client.id),
    deck: (client: ListenerClient): DeckInfo => ({ device: client.name, pc: pcName().slice(0, 64), layouts: deps.deck(), panicKey: hasPanicKey(client.id) }),
    panic: (what: DeckPanic, client: ListenerClient) => {
      if (!hasPanicKey(client.id))
        return { ok: false as const, reason: "The panic key is switched off for this device. Switch it on in the Studio, on the Decks page." };
      log.info("the panic key was used", { client: client.id, what: what.do });
      return { ok: true as const, done: deps.panic(what) };
    },
    resolvePress: (press: Parameters<typeof resolveDeckPress>[1]) => resolveDeckPress(deps.deck(), press),
    recent: deps.recent,
  });

  /** The phone counts down from how long is left, not from a time on this PC's clock: the two may differ by minutes. */
  const withTimeLeft = <T extends { expiresAt: number }>(answer: T): T & { leftMs: number } => ({ ...answer, leftMs: Math.max(0, answer.expiresAt - now()) });

  const listenerPairing = {
    open: (code: string, userAgent: string | undefined, address: string) => {
      const taken = current().clients.map((c) => c.name);
      const outcome = pairing.open(code, uniqueName(deviceNameFrom(userAgent), taken), address, deviceFormFrom(userAgent));
      return outcome.ok ? { ok: true as const, body: withTimeLeft(outcome.result) } : outcome;
    },
    ask: (request: string) => withTimeLeft(pairing.ask(request)),
    status: (request: string) => withTimeLeft(pairing.status(request)),
    cancel: (request: string) => pairing.cancel(request),
  };

  function listener(kind: "loopback" | "lan", port: number): Listener {
    return createListener({
      kind,
      port,
      ...(deps.lanBind ? { lanBind: deps.lanBind } : {}),
      hostNames: () => (kind === "loopback" ? ["127.0.0.1", "localhost"] : ["127.0.0.1", "localhost", ...lanAddresses(interfaces())]),
      authenticate: kind === "loopback" ? authenticateLocal : authenticate,
      api: api(kind === "lan" ? "deck" : "api"),
      ...(kind === "lan" ? { pairing: listenerPairing, deckPageDir: deps.deckPageDir ?? null } : {}),
      onUsed: used,
      onFeedsChanged: feedsChanged,
      ...(kind === "loopback" ? { onHardware: hardware } : {}),
      logger: log,
      now,
    });
  }

  const portOf = (configured: number, override: number | undefined, fallback: number): number => override ?? (configured || fallback);

  /** A free port picked once (tests: port 0) is kept, so the web deck comes back on the same address, as a set port does. */
  let pickedLanPort: number | null = null;

  async function openLan(): Promise<void> {
    if (lan || stopped) return;
    const port = deps.lanPort === 0 && pickedLanPort !== null ? pickedLanPort : portOf(current().lan.port, deps.lanPort, REMOTE_DEFAULT_LAN_PORT);
    const next = listener("lan", port);
    try {
      await next.start();
      lan = next;
      if (deps.lanPort === 0) pickedLanPort = next.port();
      problem = null;
    } catch (err) {
      problem = `The web deck could not start: ${(err as NodeJS.ErrnoException).code ?? "the port is not free"}.`;
      log.warn("the LAN listener did not start", { error: err });
    }
  }

  async function closeLan(): Promise<void> {
    const current_ = lan;
    lan = null;
    await current_?.stop();
  }

  // ---------- the feed

  async function sendFeed(): Promise<void> {
    if ((loopback?.feeds() ?? 0) + (lan?.feeds() ?? 0) === 0) return;
    const next = await deps.state();
    const { at: _at, ...rest } = next;
    const key = JSON.stringify(rest);
    if (key === lastFeed) return;
    lastFeed = key;
    loopback?.broadcast({ type: "state", state: next });
    lan?.broadcast({ type: "state", state: next });
  }

  function stateMayHaveChanged(): void {
    if (feedTimer || stopped) return;
    feedTimer = setTimeout(() => {
      feedTimer = null;
      sendFeed().catch((err: unknown) => log.warn("could not update the feed", { error: err }));
    }, FEED_DEBOUNCE_MS);
  }

  function deckChanged(): void {
    loopback?.broadcast({ type: "deck" });
    lan?.broadcast({ type: "deck" });
  }

  return {
    async start() {
      for (const client of current().clients) await readKey(client.id);
      readKeysAgainSoon();
      const next = listener("loopback", portOf(current().port, deps.port, REMOTE_DEFAULT_PORT));
      try {
        const port = await next.start();
        loopback = next;
        await writeFile(endpointFile, `${JSON.stringify({ pid: process.pid, port, url: `http://127.0.0.1:${port}/api/v1` })}\n`, "utf8").catch((err: unknown) =>
          log.warn("could not write remote-api.json", { error: err }),
        );
        if (deps.connectionDir)
          await writeConnectionFile(deps.connectionDir, { pid: process.pid, port, key: localKey }).catch((err: unknown) => {
            fileProblem = "The Stream Deck and Loupedeck plugins can't find ShowSteward: the file they look for could not be saved.";
            log.warn("could not write the connection file", { code: (err as NodeJS.ErrnoException).code ?? "unknown" });
          });
      } catch (err) {
        problem = `Remote controls could not start: ${(err as NodeJS.ErrnoException).code ?? "the port is not free"}.`;
        log.warn("the loopback listener did not start", { error: err });
      }
      if (current().lan.enabled) await openLan();
      changed();
    },
    async stop() {
      stopped = true;
      if (feedTimer) clearTimeout(feedTimer);
      if (recentTimer) clearTimeout(recentTimer);
      if (keyTimer) clearTimeout(keyTimer);
      // A key allowed but not collected goes with the request: after this nobody could collect it.
      pairing.clear();
      pairing.dispose();
      await revoking;
      if (deps.connectionDir) await removeConnectionFile(deps.connectionDir, localKey).catch(() => undefined);
      await lanChange.catch(() => undefined);
      await Promise.all([loopback?.stop(), closeLan()]);
      loopback = null;
      await rm(endpointFile, { force: true }).catch(() => undefined);
    },
    state,
    stateMayHaveChanged,
    deckChanged,
    recentChanged() {
      if (recentTimer || stopped) return;
      recentTimer = setTimeout(() => {
        recentTimer = null;
        loopback?.broadcast({ type: "recent" });
        lan?.broadcast({ type: "recent" });
      }, RECENT_DEBOUNCE_MS);
    },
    health: () => {
      const reason = problem ?? fileProblem ?? keyProblem();
      return reason ? { state: "degraded", reason } : { state: "ok" };
    },
    handlers: {
      "remote.get": () => state(),
      "remote.setLan": async ({ enabled }) => {
        return useThenSay(
          settings.update(remoteArea, (s) => ({ ...s, lan: { ...s.lan, enabled } })),
          async () => {
            lanChange = lanChange.then(() => (enabled ? openLan() : closeLan()));
            await lanChange;
            if (!enabled) pairing.clear();
            if (!enabled && problem?.startsWith("The web deck")) problem = null;
            log.info(enabled ? "web deck switched on" : "web deck switched off", { port: lan?.port() ?? null });
            changed();
            return state();
          },
        );
      },
      "remote.addClient": ({ name, kind, scopes }) => addClient(name, kind, scopes),
      "remote.updateClient": async ({ id, name, scopes, panicKey }) => {
        const before = current().clients.find((c) => c.id === id);
        if (!before) throw new IpcMethodError("bad_request", "That remote control has already been removed.");
        await settings.update(remoteArea, (s) => ({
          ...s,
          clients: s.clients.map((c) =>
            c.id === id
              ? {
                  ...c,
                  ...(name ? { name: name.trim() } : {}),
                  ...(scopes ? { scopes: [...new Set(scopes)] } : {}),
                  ...(panicKey === undefined ? {} : { panicKey }),
                }
              : c,
          ),
        }));
        // A feed keeps the permissions it opened with, so it opens again with the new ones.
        if (scopes && (scopes.length !== before.scopes.length || scopes.some((s) => !before.scopes.includes(s)))) {
          loopback?.closeFeeds(id);
          lan?.closeFeeds(id);
        }
        // Its deck draws the panic key, or not, from what it reads again now.
        if (panicKey !== undefined && panicKey !== (before.panicKey ?? true)) deckChanged();
        changed();
        return state();
      },
      "remote.revoke": async ({ id }) => {
        await revoke(id);
        return state();
      },
      "remote.pairStart": () => {
        const port = lan?.port() ?? null;
        if (port === null) throw new IpcMethodError("bad_request", "Switch the web deck on first.");
        // Tests keep the LAN listener on 127.0.0.1, so their link must point there.
        const address = deps.lanBind === "127.0.0.1" ? "127.0.0.1" : lanAddresses(interfaces())[0];
        if (!address)
          throw new IpcMethodError("bad_request", "This PC isn't on a home network, so a phone can't reach it. Connect it to your router, then try again.");
        const code = pairing.start();
        const base = `http://${address}:${port}`;
        return { url: `${base}${DECK_PAIR_PATH}#${code.secret}`, code: code.typed, address: base, expiresAt: code.expiresAt };
      },
      "remote.pairStop": () => {
        pairing.stop();
        return state();
      },
      "remote.pairAnswer": async ({ id, allow }) => {
        const answered = await pairing.answer(id, allow, async (name, form) => {
          const { client, token } = await addClient(name, "device", ["look", "control", "moderate"], form);
          return { id: client.id, token, name: client.name };
        });
        if (!answered) throw new IpcMethodError("bad_request", "That device stopped asking. Pair it again.");
        log.info(allow ? "a device was allowed to pair" : "a device was refused", {});
        return state();
      },
    },
  };
}
