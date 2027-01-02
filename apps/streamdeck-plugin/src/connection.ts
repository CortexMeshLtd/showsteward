/**
 * The plugin's one connection to ShowSteward: finding it, the Remote API client, the state feed and
 * coming back after ShowSteward restarts. Keys and dials read `state` and `status` from here and
 * redraw when it changes; presses go through `run`.
 *
 * - It connects by itself (decision 44): ShowSteward's connection file (endpoint.ts) says where it is
 *   and holds its key. Both change each time ShowSteward starts, so every attempt reads it again.
 * - ShowSteward not running: the file is looked for every 2 seconds, so the keys come back by themselves.
 * - While connected the file is read every 5 seconds: if another copy of ShowSteward has started since,
 *   it has replaced the file, and the plugin follows it.
 * - Refused with the file's own key: not asked again until the file changes, so the plugin never
 *   runs into the Remote API's limit on wrong keys.
 * - A slow or failed answer to one press never drops the connection: only the feed closing does. A press
 *   that times out may still happen, and says so.
 * - A ShowSteward this plugin can't work with (its REMOTE_API_VERSION differs) says which of the two to
 *   update, and is not asked again until the file changes.
 *
 * Everything outside (the file, HTTP, the WebSocket, timers) is passed in, so the unit tests drive
 * it with fakes.
 */
import {
  createRemoteApiClient,
  RemoteApiError,
  remoteOrigin,
  type LocalConnection,
  type LocalHardware,
  type RemoteActionCallInput,
  type RemoteActionResult,
  type RemoteApiClient,
  type RemoteChoices,
  type RemoteHttp,
  type RemoteSocketFactory,
  type RemoteStateView,
  versionsDiffer,
} from "@showsteward/protocol";
import type { ConnectionKind } from "./inspector-messages.js";

export interface ConnectionDeps {
  /** Where ShowSteward is now, and its key; null while it isn't running (endpoint.ts). */
  find(): Promise<LocalConnection | null>;
  /** Which app this is (protocol localAppText), so ShowSteward can say "Stream Deck". */
  app: string;
  http: RemoteHttp;
  socket: RemoteSocketFactory;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  now(): number;
}

export interface ConnectionStatus {
  kind: ConnectionKind;
  /** Plain words for the inspector's status line. */
  message: string;
}

export const RETRY_MS = 2_000;
export const FOLLOW_MS = 5_000;
export const BUSY_MS = 60_000;
const CHOICES_FRESH_MS = 5_000;
/** How often the names of what the keys are for are read again, as the Loupedeck plugin does. */
export const NAMES_MS = 60_000;

export const MESSAGES: Readonly<Record<ConnectionKind, string>> = {
  connecting: "Connecting to ShowSteward…",
  connected: "Connected to ShowSteward.",
  offline: "ShowSteward isn't running on this PC. The keys will come back when it starts.",
  refused: "ShowSteward is running but refused to connect. Quit it and start it again.",
  update: "Update the plugin: this one is too old for the ShowSteward on this PC.",
};
/** It answers too many tries with "wait"; the plugin waits and tries again by itself. */
export const BUSY = "ShowSteward asked this plugin to wait. It tries again in a minute.";
export const OLD_SHOWSTEWARD = "Update ShowSteward: the one on this PC is too old for this plugin.";

const same = (a: LocalConnection | null, b: LocalConnection | null): boolean => a?.port === b?.port && a?.key === b?.key;

export class Connection {
  #status: ConnectionStatus = { kind: "connecting", message: MESSAGES.connecting };
  #state: RemoteStateView | null = null;
  #client: RemoteApiClient | null = null;
  /** The copy of ShowSteward this is connected (or connecting) to. */
  #using: LocalConnection | null = null;
  /** What the file held when ShowSteward refused it. */
  #refused: LocalConnection | null = null;
  /** What the file held when its ShowSteward turned out to need another plugin, and what to say. */
  #unfit: { found: LocalConnection; message: string } | null = null;
  #closeFeed: (() => void) | null = null;
  #timer: unknown = null;
  /** Bumped on every new attempt, so answers from an older one are dropped. */
  #generation = 0;
  #listeners = new Set<() => void>();
  #choices: { at: number; value: RemoteChoices } | null = null;
  /** The last ones read, whoever asked and whether or not it is still connected: what the keys' names come from. */
  #known: RemoteChoices | null = null;
  /** The hardware report ShowSteward was last given on this connection. */
  #toldHardware: string | null = null;

  constructor(private readonly deps: ConnectionDeps) {}

  get status(): ConnectionStatus {
    return this.#status;
  }

  /** The latest state from the feed; null until the feed has sent one, and while not connected. */
  get state(): RemoteStateView | null {
    return this.#state;
  }

  /** What actions could point at when it was last read, at most NAMES_MS ago while connected. Null until then. */
  get known(): RemoteChoices | null {
    return this.#known;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    void this.#connect();
  }

  /** Runs an action. Never throws: a refusal is `{ ok: false, reason }` in plain words. */
  async run(call: RemoteActionCallInput): Promise<RemoteActionResult> {
    const client = this.#client;
    if (!client) return { ok: false, reason: this.#status.message };
    try {
      return await client.run(call);
    } catch (err) {
      return { ok: false, reason: this.#trouble(err) };
    }
  }

  /**
   * Tells ShowSteward which Stream Decks are plugged in (S-21), when that has changed since it was
   * last told, and again after every new connection. Never throws: S-21 waits for the next change.
   */
  async hardware(report: LocalHardware): Promise<void> {
    const client = this.#client;
    const text = JSON.stringify(report);
    if (!client || this.#status.kind !== "connected" || text === this.#toldHardware) return;
    this.#toldHardware = text;
    try {
      await client.hardware(report);
    } catch {
      // An older ShowSteward doesn't know the request: its S-21 row shows the plugin version only.
      if (this.#client === client) this.#toldHardware = null;
    }
  }

  /** What actions can point at, for the inspector's lists; null when ShowSteward can't say. */
  async choices(): Promise<RemoteChoices | null> {
    const client = this.#client;
    if (!client || this.#status.kind !== "connected") return null;
    if (this.#choices && this.deps.now() - this.#choices.at < CHOICES_FRESH_MS) return this.#choices.value;
    try {
      const value = await client.choices();
      this.#choices = { at: this.deps.now(), value };
      const before = this.#known;
      this.#known = value;
      if (JSON.stringify(before) !== JSON.stringify(value)) this.#emit();
      return value;
    } catch (err) {
      this.#trouble(err);
      return null;
    }
  }

  // ---------------------------------------------------------------- inside

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }

  #set(kind: ConnectionKind, message = MESSAGES[kind]): void {
    if (kind === this.#status.kind && message === this.#status.message) return;
    this.#status = { kind, message };
    this.#emit();
  }

  /** Closes the feed and forgets the client, the state and any timer. */
  #drop(): void {
    if (this.#timer !== null) this.deps.clearTimer(this.#timer);
    this.#timer = null;
    const close = this.#closeFeed;
    this.#closeFeed = null;
    close?.();
    this.#client = null;
    this.#choices = null;
    if (this.#state) {
      this.#state = null;
      this.#emit();
    }
  }

  #later(ms: number, fn: () => Promise<void> = () => this.#connect()): void {
    if (this.#timer !== null) this.deps.clearTimer(this.#timer);
    const generation = this.#generation;
    this.#timer = this.deps.setTimer(() => {
      this.#timer = null;
      if (generation === this.#generation) void fn();
    }, ms);
  }

  /** Not connected any more: say so, and look again soon. */
  #lost(kind: ConnectionKind, wait = RETRY_MS, message = MESSAGES[kind]): void {
    this.#generation++;
    this.#drop();
    this.#set(kind, message);
    this.#later(wait);
  }

  /** Turns a thrown error into words. One slow or failed answer is not a lost connection: the feed says when that is gone. */
  #trouble(err: unknown): string {
    if (!(err instanceof RemoteApiError)) return "Something went wrong talking to ShowSteward.";
    // Another copy of ShowSteward has that port now: read the file again.
    if (err.code === "unauthorised") {
      this.#lost("offline");
      return MESSAGES.offline;
    }
    return err.message;
  }

  /** While connected: follow a copy of ShowSteward that has started since. */
  async #follow(): Promise<void> {
    const generation = this.#generation;
    const found = await this.deps.find().catch(() => null);
    if (generation !== this.#generation) return;
    if (found && !same(found, this.#using)) return this.#connect();
    if (this.#status.kind === "connected" && (!this.#choices || this.deps.now() - this.#choices.at >= NAMES_MS)) void this.choices();
    this.#later(FOLLOW_MS, () => this.#follow());
  }

  async #connect(): Promise<void> {
    const generation = ++this.#generation;
    this.#drop();
    const found = await this.deps.find().catch(() => null);
    if (generation !== this.#generation) return;
    if (!found) return this.#lost("offline");
    if (same(found, this.#refused)) return this.#lost("refused");
    if (this.#unfit && same(found, this.#unfit.found)) return this.#lost("update", RETRY_MS, this.#unfit.message);
    this.#using = found;
    if (this.#status.kind !== "offline") this.#set("connecting");

    const client = createRemoteApiClient({
      origin: remoteOrigin(found.port),
      token: found.key,
      app: this.deps.app,
      http: this.deps.http,
      socket: this.deps.socket,
    });
    try {
      await client.whoami();
    } catch (err) {
      if (generation !== this.#generation) return;
      const code = err instanceof RemoteApiError ? err.code : "unexpected";
      if (code === "unauthorised") {
        // Perhaps ShowSteward restarted since the file was read: the next look finds the new one.
        this.#refused = found;
        return this.#lost(this.#status.kind);
      }
      return code === "too-many-requests" ? this.#lost("refused", BUSY_MS, BUSY) : this.#lost("offline");
    }
    if (generation !== this.#generation) return;
    this.#client = client;
    this.#toldHardware = null;

    this.#closeFeed = client.feed({
      onEvent: (event) => {
        if (generation !== this.#generation) return;
        const update = event.type === "hello" ? versionsDiffer(event.version) : null;
        if (update) {
          this.#unfit = { found, message: update === "plugin" ? MESSAGES.update : OLD_SHOWSTEWARD };
          return this.#lost("update", RETRY_MS, this.#unfit.message);
        }
        if (event.type !== "state") return;
        const isNew = this.#status.kind !== "connected";
        this.#state = event.state;
        this.#status = { kind: "connected", message: MESSAGES.connected };
        this.#emit();
        if (isNew) void this.choices();
      },
      onClose: () => {
        if (generation !== this.#generation) return;
        // ShowSteward closed, or the feed never opened: start again.
        this.#closeFeed = null;
        this.#lost("offline");
      },
    });
    this.#later(FOLLOW_MS, () => this.#follow());
  }
}
