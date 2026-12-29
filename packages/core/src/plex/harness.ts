/**
 * Test harness for this module's own tests: one ShowSteward install (settings on a memory disk, secrets
 * in memory, fake time, a music library in memory) against a fake Plex over real HTTP on 127.0.0.1,
 * with a real overlay server in front of the sound. Not exported from index.ts.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PlexState } from "@showsteward/protocol";
import type { TrackRef } from "../music/index.js";
import { createOverlayServer } from "../overlay-server/index.js";
import type { Logger } from "../ports/index.js";
import { pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { plexArea } from "./area.js";
import { createFakePlex, type FakePlex, type FakePlexServer } from "./fake-plex.js";
import { createMemoryLibrary, type MemoryLibrary } from "./memory-library.js";
import { createPlex, type Plex, type PlexDeps } from "./plex.js";

type Secrets = ReturnType<typeof createMemorySecretStore>;

export interface Harness {
  fake: FakePlex;
  plex: Plex;
  library: MemoryLibrary;
  secrets: Secrets;
  fs: MemoryFileSystem;
  time: PretendTime;
  /** Everything logged, as one text. */
  logged(): string;
  /** Values the module asked to have kept out of logs. */
  registered: Set<string>;
  /** Every state sent to windows. */
  states: PlexState[];
  /** Looks once nothing is on its way any more, and moves the fake clock by a step each time it isn't so yet. */
  until(what: string, met: () => boolean, stepMs?: number): Promise<void>;
  signIn(): Promise<void>;
  /** Signs in, uses `server`, and includes these libraries: they are being read, as far as they can be. */
  include(server: FakePlexServer, libraries?: Record<string, "stream" | "listen-only">): Promise<void>;
  /** The same, and they are read. */
  connect(server: FakePlexServer, libraries?: Record<string, "stream" | "listen-only">): Promise<void>;
  /** Asks for a track's address and loads it from the overlay server, as a player does. */
  play(track: TrackRef, range?: string): Promise<{ path: string; response: Response }>;
  load(path: string, range?: string): Promise<Response>;
  /** The library's track with this title. */
  track(title: string): TrackRef;
  /** Closes ShowSteward and opens it again: same settings, secrets and library. */
  restart(): Promise<void>;
  close(): Promise<void>;
}

/** `time`: another harness's, for a second one in a test. */
export async function createHarness({ time: given, ...options }: Partial<PlexDeps> & { time?: PretendTime } = {}): Promise<Harness> {
  const time = given ?? pretendTime();
  const fs = createMemoryFileSystem();
  const secrets = createMemorySecretStore();
  const library = createMemoryLibrary();
  const fake = await createFakePlex({ now: () => time.clock.now().getTime() });
  const cacheDir = await mkdtemp(path.join(tmpdir(), "showsteward-plex-"));
  const registered = new Set<string>();
  const lines: string[] = [];
  const write = (message: string, fields?: Record<string, unknown>): void => void lines.push(`${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write, info: write, warn: write, error: write, child: () => logger };
  const states: PlexState[] = [];

  async function open() {
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger, areas: [plexArea], fs });
    await settings.open();
    const plex = createPlex({
      settings,
      secrets,
      registerSecret: (value) => void registered.add(value),
      library,
      clock: time.clock,
      schedule: time.schedule,
      logger,
      appVersion: "1.2.3",
      cacheDir,
      plex: { fake: fake.url },
      ...options,
    });
    plex.subscribe((state) => states.push(state));
    const overlay = createOverlayServer({ mounts: [], port: 0, streams: { "music-plex": (...asked) => plex.stream(...asked) } });
    await overlay.start();
    await plex.start();
    return { settings, plex, overlay };
  }
  let now = await open();

  async function shut(): Promise<void> {
    await now.plex.stop();
    await now.overlay.stop();
    await now.settings.flush();
  }

  const harness: Harness = {
    fake,
    get plex() {
      return now.plex;
    },
    library,
    secrets,
    fs,
    time,
    logged: () => lines.join("\n"),
    registered,
    states,
    until: time.until,
    async signIn() {
      await now.plex.handlers["plex.signIn"]({});
      fake.approve();
      await harness.until("the sign-in", () => now.plex.state().account.status === "signed-in", 2_000);
      await harness.until("the servers", () => now.plex.state().servers?.every((s) => s.musicLibraries !== null) === true);
    },
    async include(server, libraries = { "1": "stream" }) {
      await harness.signIn();
      const id = now.plex.state().servers?.find((s) => s.name === server.name)?.id ?? "";
      const outcome = await now.plex.handlers["plex.useServer"]({ id });
      if (!outcome.ok) throw new Error(String(outcome.message));
      await now.plex.handlers["plex.setLibraries"]({ libraries: Object.entries(libraries).map(([key, label]) => ({ key, label })) });
    },
    async connect(server, libraries) {
      await harness.include(server, libraries);
      await harness.until("the libraries", () => now.plex.state().libraries.every((l) => !l.included || l.sync.state === "synced"));
    },
    async play(track, range) {
      const { url } = await now.plex.provider.resolve(track);
      return { path: url, response: await harness.load(url, range) };
    },
    load: (url, range) => fetch(`http://127.0.0.1:${now.overlay.address()?.port}${url}`, { headers: range ? { Range: range } : {} }),
    track(title) {
      const found = library.all("plex").find((t) => t.metadata.title === title);
      if (!found) throw new Error(`No track called ${title}`);
      return found;
    },
    async restart() {
      await shut();
      now = await open();
    },
    async close() {
      await shut();
      await fake.stop();
      await rm(cacheDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
  return harness;
}
