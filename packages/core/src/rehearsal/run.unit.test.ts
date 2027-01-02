/** One rehearsal from its start to its end (D-47), and one found still on when ShowSteward opens. */
import type { ShowsState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { rehearsalNowArea, type RehearsalKept } from "./put-back.js";
import { createRehearsal } from "./rehearsal.js";
import { createRehearsalRun } from "./run.js";

const SHOW = "sh-friday01";

async function setup() {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rehearsalNowArea], fs: createMemoryFileSystem() });
  await settings.open();
  const rehearsal = createRehearsal();
  const world = { live: false, waiting: 0, putBack: null as string | null, log: [] as string[], notes: [] as string[], heard: [] as string[] };
  const put: RehearsalKept[] = [];
  const liveListeners = new Set<() => void>();
  const showListeners = new Set<(s: ShowsState) => void>();
  let shows = { running: null, starting: false, asking: null, picked: SHOW, shows: [{ show: { id: SHOW, name: "Friday", parts: [{ id: "pt-one00001", name: "One", minutes: null, things: [] }] } }] } as unknown as ShowsState; // prettier-ignore
  const setShow = (running: object | null): void => {
    shows = { ...shows, running } as ShowsState;
    for (const listener of [...showListeners]) listener(shows);
  };
  const runningShow = () => ({
    show: SHOW,
    part: "pt-one00001",
    startedAt: time.clock.now().getTime(),
    partStartedAt: time.clock.now().getTime(),
    problems: [],
  });
  const run = createRehearsalRun({
    rehearsal,
    bus: {
      publish: (input, meta) => {
        world.heard.push(`${input.type}${meta?.rehearsal ? "" : " REAL"}`);
        return { ok: true, value: input as never };
      },
    },
    settings,
    keeper: { putBack: (kept) => (put.push(kept), Promise.resolve(world.putBack)) },
    shows: {
      state: () => shows,
      subscribe: (listener: (s: ShowsState) => void) => (showListeners.add(listener), () => void showListeners.delete(listener)),
      startShow: () => (setShow(runningShow()), { ok: true }) as never,
      endForRehearsal: () => {
        world.log.push("show ended");
        if (shows.running) setShow(null);
      },
    },
    live: () => world.live,
    onLive: (listener) => (liveListeners.add(listener), () => void liveListeners.delete(listener)),
    alerts: { onOutcome: () => () => undefined },
    stopPretend: () => {
      // The switch is still on: what the plays say as they stop is the rehearsal's.
      world.log.push(`pretend stopped, switch ${rehearsal.active() ? "on" : "off"}`);
      return world.waiting;
    },
    commands: () => [],
    currency: () => "GBP",
    note: (text) => void world.notes.push(text),
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    random: () => 0.5,
  });
  const kept = () => settings.get(rehearsalNowArea).running;
  const goLive = (): void => {
    world.live = true;
    for (const listener of [...liveListeners]) listener();
  };
  return { time, settings, rehearsal, run, world, put, kept, goLive, setShow, runningShow };
}

describe("a rehearsal", () => {
  it("found still on at the start is put back and ended with its own show, never one started since", async () => {
    for (const started of ["then", "now"] as const) {
      const t = await setup();
      const kept: RehearsalKept = { areas: {}, counters: [{ id: "deaths", value: 4, last: null }] as never, goals: [] };
      const since = t.time.clock.now().getTime();
      await t.settings.set(rehearsalNowArea, { running: { startedAt: since, show: SHOW, kept } });
      const showThen = t.runningShow();
      await t.time.advance(60_000);
      t.world.putBack = started === "now" ? "Some counts could not be put back." : null;
      const stop = t.run.start();
      t.setShow(started === "then" ? showThen : t.runningShow());
      await t.time.settle();
      expect(t.world.log, started).toEqual(started === "then" ? ["show ended"] : []);
      expect([t.put, t.kept(), t.rehearsal.active()]).toEqual([[kept], null, false]);
      expect(t.world.notes[0]).toContain(started === "now" ? "Some counts could not be put back." : "what the pretend audience did has gone");
      await stop();
    }
  });
});
