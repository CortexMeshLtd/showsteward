/**
 * Test harness for the charity services' own tests: settings on a memory disk, secrets in memory, fake
 * time, and a sink that keeps what it is handed. Not exported from index.ts.
 */
import type { Logger, SecretStore } from "../ports/index.js";
import { networkAtRest } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type Settings } from "../settings/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import { donationLogArea } from "./area.js";
import { charitiesArea } from "./charities-area.js";
import type { DonationAdapter, DonationSink, IncomingDonation } from "./types.js";

export interface OpenDeps {
  settings: Settings;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  clock: FakeTime["clock"];
  schedule: FakeTime["schedule"];
  logger: Logger;
  currency: () => string;
}

export interface CharityHarness<A extends DonationAdapter> {
  readonly adapter: A;
  time: FakeTime;
  secrets: ReturnType<typeof createMemorySecretStore>;
  /** Everything handed on, in order. */
  received: IncomingDonation[];
  /** The next one can't be written down, once this many more have been. null: all can. */
  failsAfter: number | null;
  registered: Set<string>;
  settings(): Settings;
  logged(): string;
  /** Looks once nothing is on its way any more, and moves the fake clock by a step each time it isn't so yet. */
  until(what: string, met: () => boolean, stepMs?: number): Promise<void>;
  /** Moves the clock by this much, every answer in before each timer. */
  pass(ms: number): Promise<void>;
  /** The computer sleeps: the clock jumps, and timers come after it. */
  sleep(ms: number): Promise<void>;
  /** Closes ShowSteward; `open` starts it again with the same settings and secrets. */
  close(): Promise<void>;
  open(): Promise<void>;
}

/** A fake clock for a service that is asked over HTTP or a socket: it stands still while anything is on its way. */
export const newNetworkTime = (): FakeTime => createFakeTime(undefined, networkAtRest);
/** Steps `until` gives up after. */
const MOST_STEPS = 2_000;

export async function createCharityHarness<A extends DonationAdapter>(create: (deps: OpenDeps) => A, time = newNetworkTime()): Promise<CharityHarness<A>> {
  const fs = createMemoryFileSystem();
  const secrets = createMemorySecretStore();
  const registered = new Set<string>();
  const received: IncomingDonation[] = [];
  const lines: string[] = [];
  const write = (message: string, fields?: Record<string, unknown>): void => void lines.push(`${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write, info: write, warn: write, error: write, child: () => logger };
  let jumped = 0;
  const clock = { now: () => new Date(time.clock.now().getTime() + jumped) };
  let failsAfter: number | null = null;
  const sink: DonationSink = {
    receive(donation) {
      if (failsAfter !== null && failsAfter-- === 0) {
        failsAfter = null;
        return Promise.reject(new Error("The disk is full."));
      }
      received.push(donation);
      return Promise.resolve();
    },
    changed: () => undefined,
  };
  async function start(): Promise<{ settings: Settings; adapter: A }> {
    const settings = createSettings({ root: "/data/settings", clock, logger, areas: [charitiesArea, donationLogArea], fs });
    await settings.open();
    const adapter = create({
      settings,
      secrets,
      registerSecret: (value) => void registered.add(value),
      clock,
      schedule: time.schedule,
      logger,
      currency: () => "GBP",
    });
    await adapter.start(sink);
    return { settings, adapter };
  }
  let now = await start();

  return {
    get adapter() {
      return now.adapter;
    },
    time: { ...time, clock },
    secrets,
    received,
    get failsAfter() {
      return failsAfter;
    },
    set failsAfter(next) {
      failsAfter = next;
    },
    registered,
    settings: () => now.settings,
    logged: () => lines.join("\n"),
    async until(what, met, stepMs = 0) {
      await time.advance(0);
      for (let steps = 0; !met(); steps++) {
        // Without time to move, nothing more is going to happen.
        if (stepMs === 0 || steps === MOST_STEPS) throw new Error(`Waited too long for: ${what}. It was ${JSON.stringify(now.adapter.state())}`);
        await time.advance(stepMs);
      }
    },
    pass: (ms) => time.advance(ms),
    async sleep(ms) {
      jumped += ms;
      await time.settle();
    },
    async close() {
      await now.adapter.stop();
      await now.settings.flush();
    },
    async open() {
      now = await start();
    },
  };
}
