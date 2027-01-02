/**
 * The framework with everything around it made up, for this module's tests: the real event bus and
 * settings on a disk in memory, alerts and a stream that do as they are told. Not exported.
 */
import { eventCatalogue, type StreamEvent } from "@showsteward/protocol";
import { createEventBus, type Quiet } from "../engine/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { schedulerArea } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem, type Settings } from "../settings/index.js";
import type { StreamStatusState } from "../stream-status/index.js";
import { donationLogArea, donationsArea } from "./area.js";
import { createDonations, type DonationAlerts, type Donations } from "./donations.js";
import { OFF_STATE, type DonationAdapter, type DonationSink, type IncomingDonation } from "./types.js";

/** A logger that keeps every line, so a test can look for what must never be in one. */
export function keptLog(): { logger: Logger; text: () => string } {
  const lines: string[] = [];
  const write = (message: string, fields?: unknown): void => void lines.push(`${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write, info: write, warn: write, error: write, child: () => logger };
  return { logger, text: () => lines.join("\n") };
}

export interface Published {
  event: StreamEvent;
  test: boolean;
  quiet: Quiet | undefined;
}

export interface World {
  donations: Donations;
  settings: ReturnType<typeof createSettings>;
  published: Published[];
  /** Those counted before, whose alert had its turn. */
  played: { id: string; quiet: "alerts" | undefined }[];
  /** What the alerts answer. */
  alerts: {
    missing: string | null;
    notOnStream: string | null;
    skipped: string | null;
    waiting: number;
    again: string[];
    /** Alerts stay in their queue until `ended` says how they went. */
    slow: boolean;
  };
  ended(eventId: string, reason: string | null): void;
  laneChanged(): void;
  /** The stream goes live, as stream-status says it: the state first, then the event. */
  goLive(startedAt: number, what?: { newStream?: boolean; late?: boolean }): void;
  /** ShowSteward starts and the stream is found running, with nothing new to say. */
  foundLive(startedAt: number): void;
  goOffline(): void;
  stop(): Promise<void>;
}

export interface WorldOptions {
  adapters: readonly DonationAdapter[] | ((settings: Settings) => readonly DonationAdapter[]);
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  fs: MemoryFileSystem;
  stream?: StreamStatusState;
}

/** One run of ShowSteward over `fs`. Make another over the same one for a restart. */
export async function startWorld(options: WorldOptions): Promise<World> {
  const { clock, logger, fs, schedule } = options;
  const settings = createSettings({ root: "/data", clock, logger, areas: [donationsArea, donationLogArea, schedulerArea], fs });
  await settings.open();
  const bus = createEventBus({ clock, logger, catalogue: eventCatalogue });
  const published: Published[] = [];
  const played: World["played"] = [];
  const alerts: World["alerts"] = { missing: null, notOnStream: null, skipped: null, waiting: 0, again: [], slow: false };
  const endedListeners = new Set<Parameters<DonationAlerts["onEnded"]>[0]>();
  const laneListeners = new Set<() => void>();
  const streamListeners = new Set<(state: StreamStatusState) => void>();
  let stream: StreamStatusState = options.stream ?? ({ state: "unknown" } as StreamStatusState);
  const setStream = (next: object): void => {
    stream = next as StreamStatusState;
    for (const listener of [...streamListeners]) listener(stream);
  };
  const ended = (eventId: string, reason: string | null): void => [...endedListeners].forEach((listener) => listener({ eventId, reason }));
  const donations = createDonations({
    adapters: typeof options.adapters === "function" ? options.adapters(settings) : options.adapters,
    settings,
    currency: () => settings.get(donationsArea).currency || "GBP",
    bus: {
      subscribe: (listener, filter) => bus.subscribe(listener, filter),
      publish(input, how) {
        const result = bus.publish(input, how);
        if (result.ok) published.push({ event: result.value, test: how?.test === true, quiet: how?.quiet });
        return result;
      },
    },
    alerts: {
      missing: () => alerts.missing,
      notOnStream: () => alerts.notOnStream,
      during(event, publish) {
        publish();
        const reason = alerts.missing ?? alerts.skipped;
        if (reason === null && !alerts.slow) ended(event.id, null);
        return reason;
      },
      play: (event, options) => void played.push({ id: event.id, quiet: options?.quiet }),
      again(event) {
        alerts.again.push(event.id);
        return { ok: true };
      },
      waiting: () => alerts.waiting,
      stopped: () => false,
      keptForStream: () => [],
      onChange(listener) {
        laneListeners.add(listener);
        return () => void laneListeners.delete(listener);
      },
      onEnded(listener) {
        endedListeners.add(listener);
        return () => void endedListeners.delete(listener);
      },
      onStarted: () => () => undefined,
    },
    stream: {
      state: () => stream,
      subscribe(listener) {
        streamListeners.add(listener);
        return () => void streamListeners.delete(listener);
      },
    },
    clock,
    logger,
    schedule,
  });
  await donations.start();
  return {
    donations,
    settings,
    published,
    played,
    alerts,
    ended,
    laneChanged: () => [...laneListeners].forEach((listener) => listener()),
    goLive(startedAt, { newStream = true, late = false } = {}) {
      setStream({ state: "live", startedAt });
      bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt, newStream, late } });
    },
    foundLive: (startedAt) => setStream({ state: "live", startedAt }),
    goOffline() {
      setStream({ state: "offline" });
      bus.publish({ type: "stream.ended", source: "twitch", payload: { endedAt: clock.now().getTime() } });
    },
    async stop() {
      await donations.stop();
      await settings.flush();
    },
  };
}

/** A service that does as it is told. */
export function fakeService() {
  let campaign = "one";
  let sink: DonationSink | null = null;
  let status: "off" | "connecting" | "on" | "trouble" = "on";
  const adapter: DonationAdapter<"tiltify"> = {
    provider: "tiltify",
    connectedTo: () => campaign,
    state: () => ({ provider: "tiltify", ...OFF_STATE, status, relayReady: true, campaigns: null, campaign: null }),
    start(to) {
      sink = to;
      return Promise.resolve();
    },
    stop() {
      sink = null;
      return Promise.resolve();
    },
    retry: () => undefined,
    disconnect() {
      status = "off";
      return Promise.resolve({ ok: true });
    },
  };
  return {
    adapter,
    set(next: typeof status) {
      status = next;
      sink?.changed();
    },
    /** Another campaign is chosen. */
    follow(id: string) {
      campaign = id;
      sink?.changed();
    },
    missed: (count: number) => sink?.missed?.(count),
    give: (donation: Partial<IncomingDonation> & { key: string; at: number }): Promise<void> => {
      if (!sink) throw new Error("not started");
      return sink.receive({ kind: "donation", donorName: "Jo Example", amount: 5, currency: "GBP", message: "Hello", test: false, ...donation });
    },
  };
}

export const START = Date.UTC(2026, 11, 17, 19);
export const newTime = () => {
  const time = createFakeTime(START);
  return { ...time, now: (): number => time.clock.now().getTime() };
};
export const newDisk = (): MemoryFileSystem => createMemoryFileSystem();
