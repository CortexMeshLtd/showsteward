/**
 * Philips Hue (S-53, S-17-lights) against the pretend bridge on 127.0.0.1, with real settings, a memory secure store
 * and pretend time. Finding uses a pretend network browser: nothing here touches the real network.
 */
import type { ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findHueTarget, LIGHT_WHITES } from "@showsteward/protocol";
import type { ActionContext } from "../engine/index.js";
import { hexToXy, lightsPutBackArea, type MdnsBrowse } from "../lights/index.js";
import type { Logger, Schedule } from "../ports/index.js";
import { atRest, networkAtRest } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem, type Settings } from "../settings/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import { PRETEND_HA_CERTS } from "../home-assistant/testing.js";
import { hueArea } from "./area.js";
import { parseBridgeAddress, probeBridge } from "./bridge-link.js";
import { createFakeHueBridge, type FakeHueBridge } from "./fake-bridge.js";
import {
  ADULT_FIRST,
  CERTIFICATE_EARLY,
  CERTIFICATE_ENDED,
  createHue,
  deviceType,
  DIFFERENT,
  FINDER_EVERY_MS,
  HUE_SECRET,
  KEY_REFUSED,
  NO_PRESS,
  NOT_ANSWERING,
  NOT_CONNECTED,
  NOTE_FIRST,
  PAIR_EVERY_MS,
  RECHECK_MS,
  type Hue,
  type HueDeps,
} from "./hue.js";
import { PRETEND_BRIDGES } from "./test-certs.js";

interface Harness {
  hue: Hue;
  fake: FakeHueBridge;
  time: FakeTime;
  fs: MemoryFileSystem;
  settings: Settings;
  secrets: ReturnType<typeof createMemorySecretStore>;
  logs: string[];
  redacted: string[];
  /** Timers waiting, by their wait. */
  pending(ms: number): number;
  deps: HueDeps;
  /** The stop start() gave. */
  closing: () => Promise<void>;
  /** Another ShowSteward on the same settings, secure store and bridge, as after a restart. `schedule`: its own timers. */
  again(schedule?: Schedule): Hue;
}

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function recordingLogger(lines: string[]): Logger {
  const put = (level: string) => (message: string, fields?: Record<string, unknown>) => void lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: put("debug"), info: put("info"), warn: put("warn"), error: put("error"), child: () => logger };
  return logger;
}

/** A pretend network browser that finds the pretend bridge, by its port and its id. */
const browseFinding =
  (fake: FakeHueBridge): MdnsBrowse =>
  (service) =>
    Promise.resolve(
      service === "_hue._tcp"
        ? [
            {
              instance: "Philips Hue - 1A2B3C",
              host: "Philips-hue.local",
              port: parseBridgeAddress(fake.address)!.port,
              addresses: ["127.0.0.1"],
              txt: { bridgeid: fake.id.toUpperCase() },
            },
          ]
        : [],
    );

async function setup(options: { browse?: (fake: FakeHueBridge) => MdnsBrowse | null; computerName?: string } = {}): Promise<Harness> {
  const time = createFakeTime(undefined, networkAtRest);
  const fake = createFakeHueBridge({ now: () => time.clock.now().getTime() });
  await fake.serve();
  cleanups.push(() => fake.close());
  const fs = createMemoryFileSystem();
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: recordingLogger([]), areas: [hueArea, lightsPutBackArea], fs });
  await settings.open();
  const timers: { ms: number; live: boolean }[] = [];
  const schedule: Schedule = (run, ms) => {
    const t = { ms, live: true };
    timers.push(t);
    const cancel = time.schedule(() => {
      t.live = false;
      run();
    }, ms);
    return () => {
      t.live = false;
      cancel();
    };
  };
  const secrets = createMemorySecretStore();
  const logs: string[] = [];
  const redacted: string[] = [];
  const deps: HueDeps = {
    settings,
    secrets,
    registerSecret: (v) => void redacted.push(v),
    browse: options.browse ? options.browse(fake) : null,
    finder: fake.finder,
    available: true,
    computerName: options.computerName ?? "Studio",
    clock: time.clock,
    logger: recordingLogger(logs),
    schedule,
  };
  const hue = createHue(deps);
  const closing = hue.start();
  cleanups.push(closing);
  cleanups.push(() => hue.stop());
  return {
    hue,
    fake,
    time,
    fs,
    settings,
    secrets,
    logs,
    redacted,
    deps,
    closing,
    again: (own = schedule) => createHue({ ...deps, schedule: own }),
    pending: (ms) => timers.filter((t) => t.live && t.ms === ms).length,
  };
}

/** Paired with the pretend bridge, its lists read, and (unless asked not to) the note about effects seen. */
async function paired(h: Harness, options: { noteSeen?: boolean } = {}): Promise<void> {
  await h.hue.adult();
  await h.hue.find(h.fake.address);
  h.fake.pressButton();
  await h.hue.pair([h.fake.id]);
  await atRest(() => expect(h.hue.state().health).toBe("connected"));
  await atRest(() => expect(h.hue.state().lists).not.toBeNull());
  if (options.noteSeen !== false) await h.hue.noteSeen();
}

/** Moves pretend time on in small steps until the promise settles, for steps that wait their turn to send. */
async function finish<T>(h: Harness, p: Promise<T>): Promise<T> {
  let done = false;
  const out = p.finally(() => void (done = true));
  out.catch(() => undefined);
  await networkAtRest();
  for (let ms = 0; ms < 20_000 && !done; ms += 50) await h.time.advance(50);
  if (!done) throw new Error("Not over after 20 pretend seconds.");
  return out;
}

const notes: string[] = [];
const ctx = { note: (t: string) => void notes.push(t) } as unknown as ActionContext;
const NO_PUT_BACK = { on: false, after: 30, unit: "seconds" as const };
const run = (h: Harness, params: Record<string, unknown>): Promise<void> => finish(h, Promise.resolve(h.hue.action.run(h.hue.action.parse(params), ctx)));
const lastCommand = (h: Harness) => h.fake.commands().at(-1);
const OFFICE = { kind: "room" as const, id: "room-office", name: "Office" };
const light = (h: Harness, short: string, name = short) => ({ kind: "light" as const, id: h.fake.ids.lights[short]!, name });

describe("finding a Hue Bridge", () => {
  it("finds one on the home network, checked with its own config, without asking Signify's finder", async () => {
    const h = await setup({ browse: browseFinding });
    const state = await h.hue.find();
    expect(state.finding).toMatchObject({ phase: "done", problem: null, finderNextAt: null });
    expect(state.finding.found).toEqual([{ id: PRETEND_BRIDGES.upstairs.id, name: "Upstairs", address: h.fake.address, via: "network" }]);
    expect(h.fake.finderAsks).toBe(0);
    expect(h.fake.received()).toEqual([{ method: "GET", path: "/api/0/config" }]);
  });

  it("asks Signify's finder only when the network finds nothing, and at most once in 15 minutes, also after a restart", async () => {
    const h = await setup({ browse: () => () => Promise.resolve([]) });
    const first = await h.hue.find();
    expect(first.finding.found).toEqual([{ id: PRETEND_BRIDGES.upstairs.id, name: "Upstairs", address: h.fake.address, via: "finder" }]);
    expect(h.fake.finderAsks).toBe(1);
    const askedAt = h.time.clock.now().getTime();
    expect(first.finding.finderNextAt).toBe(askedAt + FINDER_EVERY_MS);

    expect((await h.hue.find()).finding.found).toEqual([]);
    expect(h.fake.finderAsks).toBe(1);

    // A restart: the same settings files read again.
    await atRest(async () => expect(await h.fs.readText("/data/settings/hue.json")).toContain(String(askedAt)));
    const settings = createSettings({ root: "/data/settings", clock: h.time.clock, logger: recordingLogger([]), areas: [hueArea], fs: h.fs });
    await settings.open();
    const again = createHue({ ...h.deps, settings });
    cleanups.push(again.start());
    await again.find();
    expect(h.fake.finderAsks).toBe(1);
    await h.time.advance(FINDER_EVERY_MS);
    expect((await again.find()).finding.found).toHaveLength(1);
    expect(h.fake.finderAsks).toBe(2);
  });

  it("checks a typed address, and says plainly why one can't be used", async () => {
    const h = await setup();
    expect((await h.hue.find(h.fake.address)).finding.found).toEqual([
      { id: PRETEND_BRIDGES.upstairs.id, name: "Upstairs", address: h.fake.address, via: "typed" },
    ]);
    expect((await h.hue.find("http://192.168.1.40")).finding.problem).toBe("That isn't an address ShowSteward can use. Type it as 192.168.1.40.");
    expect((await h.hue.find("127.0.0.1:1")).finding.problem).toBe(
      "Nothing answered at 127.0.0.1:1. Check the router, and that the bridge's second light is on.",
    );

    // Something on HTTPS that says it is a bridge, with a certificate named after another one.
    const other = createHttpsServer({ key: PRETEND_BRIDGES.other.key, cert: PRETEND_BRIDGES.other.cert }, (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ name: "Not one", bridgeid: PRETEND_BRIDGES.upstairs.id.toUpperCase() }));
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => other.close(() => resolve())));
    expect((await h.hue.find(`127.0.0.1:${(other.address() as { port: number }).port}`)).finding.problem).toBe("That isn't a Hue Bridge.");
  });
});

describe("probing an address", () => {
  it("gives up on something that keeps the answer dribbling in, at the time it is given in all (HUE5-1)", async () => {
    let asked!: (res: ServerResponse) => void;
    const answer = new Promise<ServerResponse>((resolve) => (asked = resolve));
    const slow = createHttpsServer({ key: PRETEND_BRIDGES.other.key, cert: PRETEND_BRIDGES.other.cert }, (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      asked(res);
    });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => slow.close(() => resolve())));
    // The time it is given in all is pretend; how long it may be quiet is Node's own, and it is never quiet that long here.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    cleanups.push(() => vi.useRealTimers());
    let got: unknown = null;
    void probeBridge(parseBridgeAddress(`127.0.0.1:${(slow.address() as { port: number }).port}`)!, 60_000).then((it) => (got = it));
    const res = await answer;
    for (let second = 1; second < 60; second++) {
      res.write(" ");
      await networkAtRest();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(got).toBeNull();
    }
    res.write(" ");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(got).toEqual({ ok: false, why: "unreachable" });
  });
});

describe("pairing", () => {
  it("a pairing cancelled while the new key is being kept leaves the paired bridge's key as it was (HUE5-3)", async () => {
    const h = await setup();
    await paired(h);
    const first = await h.secrets.get(HUE_SECRET);
    expect(first).not.toBeNull();
    await h.hue.find(h.fake.address);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let writing = false;
    const set = h.secrets.set.bind(h.secrets);
    h.secrets.set = async (name, value) => {
      writing = true;
      await gate;
      return set(name, value);
    };
    h.fake.pressButton();
    await h.hue.pair([h.fake.id]);
    await atRest(() => expect(writing).toBe(true));
    await h.hue.cancelPair();
    release();
    await atRest(async () => expect(await h.secrets.get(HUE_SECRET)).toBe(first));
    expect(h.hue.state().health).toBe("connected");
  });

  it("asks for 18 or over first, and only once", async () => {
    const h = await setup();
    await h.hue.find(h.fake.address);
    await expect(h.hue.pair([h.fake.id])).rejects.toThrow(ADULT_FIRST);
    expect(h.fake.deviceTypes()).toEqual([]);
    expect((await h.hue.adult()).adult).toBe(true);
    expect((await h.hue.adult()).adult).toBe(true);
  });

  it("asks every second until the button is pressed, and keeps the key only in the secure store", async () => {
    const h = await setup({ computerName: "Studio PC with a very long name!" });
    await h.hue.adult();
    await h.hue.find(h.fake.address);
    const asked = await h.hue.pair([h.fake.id]);
    expect(asked.pairing).toEqual({ bridges: [h.fake.id], endsAt: h.time.clock.now().getTime() + 30_000 });
    for (let i = 1; i <= 3; i++) {
      await atRest(() => expect(h.pending(PAIR_EVERY_MS)).toBe(1));
      expect(h.fake.deviceTypes()).toHaveLength(i);
      await h.time.advance(PAIR_EVERY_MS);
    }
    await atRest(() => expect(h.pending(PAIR_EVERY_MS)).toBe(1));
    expect(h.fake.keys()).toEqual([]);
    h.fake.pressButton();
    await h.time.advance(PAIR_EVERY_MS);
    await atRest(() => expect(h.hue.state().health).toBe("connected"));

    // The name ShowSteward is listed under: the computer's name cut to what the bridge takes.
    expect(h.fake.deviceTypes()[0]).toBe("ShowSteward#Studio PC with a ve");
    expect(deviceType("x".repeat(80)).length).toBeLessThanOrEqual(40);
    const key = h.fake.keys()[0]!;
    // Kept with the bridge it is for (H9).
    const { id, fingerprint } = h.settings.get(hueArea).bridge!;
    expect(JSON.parse((await h.secrets.get(HUE_SECRET))!)).toEqual({ id, fingerprint, key });
    expect(h.redacted).toContain(key);
    const state = h.hue.state();
    expect(state.pairing).toBeNull();
    expect(state.bridge).toMatchObject({ id: PRETEND_BRIDGES.upstairs.id, name: "Upstairs", address: h.fake.address });
    await atRest(() => expect(state.lists ?? h.hue.state().lists).not.toBeNull());
    await atRest(async () => expect(await h.fs.readText("/data/settings/hue.json")).toContain("fingerprint"));
    expect(h.settings.get(hueArea).bridge).toMatchObject({ id: PRETEND_BRIDGES.upstairs.id, certPem: PRETEND_BRIDGES.upstairs.cert });
    expect([...h.fs.files.values()].join("\n")).not.toContain(key);
    expect(JSON.stringify(h.hue.state())).not.toContain(key);
    expect(h.logs.join("\n")).not.toContain(key);
  });

  it("gives up after 30 seconds when the button isn't pressed", async () => {
    const h = await setup();
    await h.hue.adult();
    await h.hue.find(h.fake.address);
    await h.hue.pair([h.fake.id]);
    for (let i = 0; i < 40 && !h.hue.state().pairFailed; i++) {
      await atRest(() => expect(h.pending(PAIR_EVERY_MS) === 1 || h.hue.state().pairFailed !== null).toBe(true));
      await h.time.advance(PAIR_EVERY_MS);
    }
    expect(h.hue.state()).toMatchObject({ pairing: null, pairFailed: { kind: "no-press", reason: NO_PRESS }, bridge: null });
    expect(h.fake.deviceTypes()).toHaveLength(30);
    expect(await h.secrets.get(HUE_SECRET)).toBeNull();
  });
});

describe("the paired bridge", () => {
  it("lists its rooms, zone, lights and scenes", async () => {
    const h = await setup();
    await paired(h);
    const lists = h.hue.state().lists!;
    expect(lists.rooms.map((r) => [r.name, r.lights.length, r.groupedLight])).toEqual([
      ["Office", 4, "grouped-office"],
      ["Living room", 5, "grouped-living"],
      ["Hallway", 2, "grouped-hallway"],
    ]);
    expect(lists.zones.map((z) => [z.name, z.lights.length])).toEqual([["Desk", 3]]);
    expect(lists.lights).toHaveLength(11);
    expect(lists.lights.find((l) => l.name === "Hall light")).toEqual({
      id: h.fake.ids.lights.hall,
      name: "Hall light",
      colour: false,
      whites: true,
      signals: ["no_signal", "on_off"],
    });
    expect(lists.scenes.map((s) => s.name)).toEqual(["Energise", "Party", "Relax", "Relax"]);
  });

  it("refuses a different certificate at the same address, and sends it nothing", async () => {
    const h = await setup();
    await paired(h);
    h.fake.swapCertificate();
    const before = h.fake.received().length;
    await expect(run(h, { target: light(h, "officeLamp"), do: "on", putBack: NO_PUT_BACK })).rejects.toThrow(DIFFERENT);
    expect(h.hue.state().health).toBe("different");
    expect(h.fake.received()).toHaveLength(before);
    expect(h.fake.commands()).toEqual([]);
  });

  it("says the paired bridge's certificate has ended, or isn't good yet, and never that it is another bridge (H8)", async () => {
    const h = await setup();
    await paired(h);
    await h.hue.stop();
    const { key } = JSON.parse((await h.secrets.get(HUE_SECRET))!) as { key: string };
    const before = h.fake.received().length;
    /** Paired with a bridge of this certificate, and this one (or `answers`) answers now. */
    const startedOn = async (trusted: "ended" | "early", answers: "ended" | "endedOther" | "early"): Promise<Hue> => {
      const { cert, fingerprint } = PRETEND_HA_CERTS[trusted];
      await h.settings.update(hueArea, (v) => ({ ...v, bridge: v.bridge && { ...v.bridge, certPem: cert, fingerprint } }));
      await h.secrets.set(HUE_SECRET, JSON.stringify({ id: h.fake.id, fingerprint, key }));
      h.fake.useCertificate(PRETEND_HA_CERTS[answers]);
      const hue = h.again();
      cleanups.push(hue.start());
      return hue;
    };
    const step = (hue: Hue): Promise<void> => Promise.resolve(hue.action.run(hue.action.parse({ target: OFFICE, do: "on" }), ctx));

    const ended = await startedOn("ended", "ended");
    await atRest(() => expect(ended.state().health).toBe("certificate-ended"));
    await expect(step(ended)).rejects.toThrow(CERTIFICATE_ENDED);
    await ended.stop();

    const early = await startedOn("early", "early");
    await atRest(() => expect(early.state().health).toBe("certificate-early"));
    await expect(step(early)).rejects.toThrow(CERTIFICATE_EARLY);
    await early.stop();

    // Node gives the same reason for another bridge's that has ended: that one is still "This isn't the bridge you paired".
    const other = await startedOn("ended", "endedOther");
    await atRest(() => expect(other.state().health).toBe("different"));
    await expect(step(other)).rejects.toThrow(DIFFERENT);
    // None of them was sent anything.
    expect(h.fake.received()).toHaveLength(before);
  });

  it("sends the key only to the bridge it was made with, and never to one a backup brought (H9)", async () => {
    const h = await setup();
    await paired(h);
    await h.hue.stop();
    const { bridge } = h.settings.get(hueArea);
    const { key } = JSON.parse((await h.secrets.get(HUE_SECRET))!) as { key: string };
    const before = h.fake.received().length;
    const started = (): Hue => {
      const hue = h.again();
      cleanups.push(hue.start());
      return hue;
    };

    // A key left behind, and a restore that brings a bridge: whether the key names its bridge or not, it isn't sent.
    const arrived = hueArea.fromBackup!({ ...hueArea.defaults, bridge }, { ...hueArea.defaults, bridge: null });
    for (const [left, kept] of [
      [JSON.stringify({ id: "001788fffe000000", fingerprint: PRETEND_BRIDGES.other.id, key }), bridge],
      [key, arrived.bridge],
    ] as const) {
      await h.secrets.set(HUE_SECRET, left);
      await h.settings.update(hueArea, (v) => ({ ...v, bridge: kept }));
      const hue = started();
      await atRest(() => expect(hue.state().health).toBe("missing-key"));
      await expect(Promise.resolve(hue.action.run(hue.action.parse({ target: OFFICE, do: "on" }), ctx))).rejects.toThrow(KEY_REFUSED);
      expect(await h.secrets.get(HUE_SECRET)).toBe(left);
      await hue.stop();
    }
    expect(h.fake.received()).toHaveLength(before);

    // Paired by an earlier copy, which kept the key alone: still paired, and the key's bridge is noted from now on.
    await h.settings.update(hueArea, (v) => ({ ...v, bridge }));
    await h.secrets.set(HUE_SECRET, key);
    const still = started();
    await atRest(() => expect(still.state().health).toBe("connected"));
    expect(JSON.parse((await h.secrets.get(HUE_SECRET))!)).toEqual({ id: bridge!.id, fingerprint: bridge!.fingerprint, key });
  });

  it("looks at the address it was paired at too, so Pair again finds a new bridge there while the finder must wait", async () => {
    const h = await setup();
    await paired(h);
    h.fake.swapCertificate();
    const asks = h.fake.finderAsks;
    const s = await h.hue.find();
    expect(s.finding.found.map((f) => f.address)).toEqual([h.fake.address]);
    expect(h.fake.finderAsks).toBe(asks);
  });

  it("skips a step at once while the bridge isn't answering, and checks it again every minute", async () => {
    const h = await setup();
    await paired(h);
    h.fake.down = true;
    await expect(run(h, { target: light(h, "officeLamp"), do: "on", putBack: NO_PUT_BACK })).rejects.toThrow(NOT_ANSWERING);
    expect(h.hue.state().health).toBe("not-answering");
    const looked = (): number => h.logs.filter((l) => l.includes("the Hue Bridge didn't answer")).length;
    const before = looked();
    await expect(Promise.resolve(h.hue.action.run(h.hue.action.parse({ target: light(h, "officeLamp"), do: "off" }), ctx))).rejects.toThrow(NOT_ANSWERING);
    // It looked at the bridge once more, and wasn't waited for: that is still going on.
    expect(looked()).toBe(before);

    // Only once that has ended is the bridge there again, for the look a minute later to find.
    await atRest(() => expect(looked()).toBe(before + 1));
    h.fake.down = false;
    expect(h.hue.state().health).toBe("not-answering");
    expect(h.pending(RECHECK_MS)).toBe(1);
    await h.time.advance(RECHECK_MS);
    await atRest(() => expect(h.hue.state().health).toBe("connected"));
  });

  it("finds the paired bridge at a new address, only with its own certificate", async () => {
    const h = await setup({ browse: browseFinding });
    await paired(h);
    await h.settings.update(hueArea, (v) => ({ ...v, bridge: v.bridge && { ...v.bridge, address: "127.0.0.1:1" } }));
    // Another bridge that says it is this one. The next look starts only once this one's is over.
    h.fake.useCertificate(PRETEND_BRIDGES.sameId);
    const looks = (): number => h.fake.received().filter((r) => r.path === "/api/0/config").length;
    const before = looks();
    for (let look = 1; look <= 2; look++) {
      await h.hue.refresh();
      await networkAtRest();
    }
    expect(looks()).toBe(before + 2);
    expect(h.hue.state()).toMatchObject({ bridge: { address: "127.0.0.1:1" }, health: "not-answering" });

    h.fake.useCertificate(PRETEND_BRIDGES.upstairs);
    await h.hue.refresh();
    await atRest(() => expect(h.hue.state().bridge?.address).toBe(h.fake.address));
    await atRest(() => expect(h.hue.state().health).toBe("connected"));
  });

  it("asks to pair again when the bridge refuses the key", async () => {
    const h = await setup();
    await paired(h);
    h.fake.forgetKeys();
    await h.hue.refresh();
    expect(h.hue.state().health).toBe("missing-key");
    await expect(run(h, { target: OFFICE, do: "on" })).rejects.toThrow(KEY_REFUSED);
  });

  it("forgets the key on disconnect", async () => {
    const h = await setup();
    await paired(h);
    const state = await h.hue.disconnect();
    expect(state).toMatchObject({ bridge: null, health: null, lists: null });
    expect(await h.secrets.get(HUE_SECRET)).toBeNull();
    expect(h.settings.get(hueArea).bridge).toBeNull();
    await expect(run(h, { target: OFFICE, do: "on" })).rejects.toThrow(NOT_CONNECTED);
  });
});

describe("the Hue step", () => {
  it("says what is missing before it can run", async () => {
    const h = await setup();
    expect(h.hue.action.problem?.(h.hue.action.parse({}))).toBe(NOT_CONNECTED);
    await expect(run(h, { target: OFFICE })).rejects.toThrow(NOT_CONNECTED);
    expect(await h.hue.tryTarget(OFFICE)).toEqual({ ok: false, reason: NOT_CONNECTED });
    await paired(h, { noteSeen: false });
    expect(h.hue.action.problem?.(h.hue.action.parse({}))).toBeNull();
    await expect(run(h, { target: OFFICE })).rejects.toThrow(NOTE_FIRST);
    expect(h.fake.commands()).toEqual([]);
  });

  it("sends each kind of step as the bridge expects, fades included", async () => {
    const h = await setup();
    await paired(h);
    const fade = { duration: 400 };
    // Worked out apart from the app, with Philips' own sums (wide gamut, D65), in which pure red is 0.7006, 0.2993.
    expect(hexToXy("#ff0000")).toEqual({ x: 0.7006, y: 0.2993 });
    const pink = { x: 0.4922, y: 0.2473 };
    const blue = { x: 0.1578, y: 0.1364 };
    // Daylight, 5,500 K: a million divided by it.
    const daylight = 182;
    const cases: [Record<string, unknown>, string, Record<string, unknown>][] = [
      // S-17-lights: "Turn on works the same way, with their last colour": no brightness the step doesn't show.
      [{ target: OFFICE, do: "on", brightness: 70 }, "grouped_light/grouped-office", { on: { on: true }, dynamics: fade }],
      [{ target: light(h, "sofa"), do: "off", fadeSeconds: 2 }, `light/${h.fake.ids.lights.sofa}`, { on: { on: false }, dynamics: { duration: 2_000 } }],
      [
        { target: light(h, "shelf"), do: "colour", colour: "#ff5ca8", brightness: 50, fadeSeconds: 1.5 },
        `light/${h.fake.ids.lights.shelf}`,
        { on: { on: true }, dimming: { brightness: 50 }, color: { xy: pink }, dynamics: { duration: 1_500 } },
      ],
      [
        { target: light(h, "hall"), do: "colour", colour: LIGHT_WHITES[1]!.colour, brightness: 40 },
        `light/${h.fake.ids.lights.hall}`,
        { on: { on: true }, dimming: { brightness: 40 }, color_temperature: { mirek: daylight }, dynamics: fade },
      ],
      [
        { target: { kind: "zone", id: "zone-desk", name: "Desk" }, do: "scene", scene: { id: "scene-party", name: "Party" } },
        "scene/scene-party",
        { recall: { action: "active", duration: 400 } },
      ],
      [
        { target: OFFICE, do: "flash", flash: { how: "blink", colours: ["#ff5ca8"], seconds: 5 } },
        "grouped_light/grouped-office",
        { signaling: { signal: "on_off", duration: 5_000 } },
      ],
      [
        { target: OFFICE, do: "flash", flash: { how: "blink-colour", colours: ["#ff5ca8"], seconds: 10 } },
        "grouped_light/grouped-office",
        { signaling: { signal: "on_off_color", duration: 10_000, colors: [{ xy: pink }] } },
      ],
      [
        { target: OFFICE, do: "flash", flash: { how: "swap", colours: ["#ff5ca8", "#3d7bff"], seconds: 3 } },
        "grouped_light/grouped-office",
        { signaling: { signal: "alternating", duration: 3_000, colors: [{ xy: pink }, { xy: blue }] } },
      ],
      [
        { target: OFFICE, do: "flash", flash: { how: "breathe", colours: ["#ff5ca8"], seconds: 3 } },
        "grouped_light/grouped-office",
        { alert: { action: "breathe" } },
      ],
      // The hallway has a whites-only light that can't blink in colour: the bridge's breathe instead.
      [
        { target: { kind: "room", id: "room-hallway", name: "Hallway" }, do: "flash", flash: { how: "blink-colour", colours: ["#ff5ca8"], seconds: 3 } },
        "grouped_light/grouped-hallway",
        { alert: { action: "breathe" } },
      ],
    ];
    for (const [params, path, body] of cases) {
      await run(h, { putBack: NO_PUT_BACK, ...params });
      expect(lastCommand(h)).toMatchObject({ path, body });
      expect(Object.keys(lastCommand(h)!.body).sort()).toEqual(Object.keys(body).sort());
    }
    // The bridge did what it was asked.
    expect(h.fake.light(h.fake.ids.lights.shelf!)).toMatchObject({ on: true, brightness: 50, xy: pink });
    expect(h.fake.light(h.fake.ids.lights.hall!)).toMatchObject({ on: true, brightness: 40, mirek: daylight });
    expect(h.fake.light(h.fake.ids.lights.sofa!).on).toBe(false);
    expect(h.fake.activeScene("zone-desk")).toEqual({ id: "scene-party", active: "static" });
    expect(h.fake.light(h.fake.ids.lights.shelf!).signal).toBe("alternating");
    expect(notes.at(-1)).toBe("Philips Hue made Hallway breathe once");
  });

  it("keeps a step's room, light and scene by name when the bridge paired now has new ids, and only when one has that name (S-53)", async () => {
    const h = await setup();
    await paired(h);
    // As after pairing a new bridge: the ids the step kept are gone, the names are there.
    await run(h, { target: { kind: "room", id: "room-on-the-old-bridge", name: "office" }, do: "off", putBack: NO_PUT_BACK });
    expect(lastCommand(h)).toMatchObject({ path: "grouped_light/grouped-office", body: { on: { on: false } } });
    expect(notes.at(-1)).toBe("Philips Hue turned off Office (found by its name on the bridge paired now)");
    await run(h, {
      target: { kind: "zone", id: "zone-on-the-old-bridge", name: "Desk" },
      do: "scene",
      scene: { id: "scene-on-the-old-bridge", name: "Party" },
      putBack: NO_PUT_BACK,
    });
    expect(lastCommand(h)).toMatchObject({ path: "scene/scene-party" });
    // A room is never found as a zone, and a name that isn't there is not guessed at.
    await expect(run(h, { target: { kind: "zone", id: "gone", name: "Office" }, do: "off", putBack: NO_PUT_BACK })).rejects.toThrow(
      "The zone Office isn't on your Hue Bridge any more.",
    );
    const lists = h.hue.state().lists!;
    const twice = { ...lists, rooms: [...lists.rooms, { ...lists.rooms[0]!, id: "room-second-office" }] };
    expect(findHueTarget(twice, { kind: "room", id: "gone", name: "Office" })).toBeNull();
    expect(findHueTarget(twice, { kind: "room", id: "room-second-office", name: "Anything" })).toMatchObject({ id: "room-second-office", byName: false });
  });

  it("sends a room at most once a second", async () => {
    const h = await setup();
    await paired(h);
    const start = (what: "on" | "off"): Promise<void> =>
      Promise.resolve(h.hue.action.run(h.hue.action.parse({ target: OFFICE, do: what, putBack: NO_PUT_BACK }), ctx));
    // Pretend time stands still while a command is on its way, so each is noted at the time it was sent.
    await start("on");
    const second = start("off");
    await atRest(() => expect(h.pending(1_000)).toBe(1));
    expect(h.fake.commands()).toHaveLength(1);
    await h.time.advance(1_000);
    await second;
    const [a, b] = h.fake.commands();
    expect([a!.body.on, b!.body.on]).toEqual([{ on: true }, { on: false }]);
    expect(b!.at - a!.at).toBe(1_000);
  });

  it("tries a target with the bridge's own breathe", async () => {
    const h = await setup();
    await paired(h);
    expect(await h.hue.tryTarget(light(h, "deskStrip"))).toEqual({ ok: true, reason: null });
    expect(lastCommand(h)).toMatchObject({ path: `light/${h.fake.ids.lights.deskStrip}`, body: { alert: { action: "breathe" } } });
    expect(h.fake.light(h.fake.ids.lights.deskStrip!).breaths).toBe(1);
  });
});

describe("putting the lights back", () => {
  const putBack30 = { on: true, after: 30, unit: "seconds" as const };

  it("puts a light back exactly as it was", async () => {
    const h = await setup();
    await paired(h);
    const id = h.fake.ids.lights.officeLamp!;
    const before = h.fake.light(id);
    await run(h, { target: light(h, "officeLamp"), do: "colour", colour: "#3d7bff", brightness: 100, putBack: putBack30 });
    expect(h.fake.light(id)).toMatchObject({ brightness: 100, xy: hexToXy("#3d7bff") });
    await h.time.advance(30_000);
    await atRest(() => expect(h.fake.light(id)).toEqual(before));
    expect(lastCommand(h)).toMatchObject({
      path: `light/${id}`,
      body: { on: { on: true }, dimming: { brightness: 60 }, color: { xy: before.xy }, dynamics: { duration: 400 } },
    });
  });

  it("puts a room back by recalling the scene it was showing", async () => {
    const h = await setup();
    await paired(h);
    expect(h.fake.activeScene("room-office")).toEqual({ id: "scene-office-relax", active: "static" });
    await run(h, { target: OFFICE, do: "colour", colour: "#ff4a4a", putBack: putBack30 });
    expect(h.fake.activeScene("room-office")).toBeNull();
    const sent = h.fake.commands().length;
    await h.time.advance(30_000);
    await atRest(() => expect(h.fake.activeScene("room-office")).toEqual({ id: "scene-office-relax", active: "static" }));
    expect(h.fake.commands().slice(sent)).toEqual([
      expect.objectContaining({ path: "scene/scene-office-relax", body: { recall: { action: "active", duration: 400 } } }),
    ]);
  });

  it("lets a later step on the same light win", async () => {
    const h = await setup();
    await paired(h);
    const id = h.fake.ids.lights.tv!;
    const before = h.fake.light(id);
    await run(h, { target: light(h, "tv"), do: "colour", colour: "#ff5ca8", putBack: putBack30 });
    await h.time.advance(10_000);
    // With its own put back it takes over: the light ends as it was before both.
    await run(h, { target: light(h, "tv"), do: "colour", colour: "#4fd27a", putBack: putBack30 });
    await h.time.advance(25_000);
    expect(h.fake.light(id).xy).toEqual(hexToXy("#4fd27a"));
    await h.time.advance(10_000);
    await atRest(() => expect(h.fake.light(id)).toEqual(before));

    // Without one, the earlier put back is dropped for that light.
    await run(h, { target: light(h, "tv"), do: "colour", colour: "#ff5ca8", putBack: putBack30 });
    await h.time.advance(10_000);
    await run(h, { target: light(h, "tv"), do: "colour", colour: "#ffb340", putBack: NO_PUT_BACK });
    const sent = h.fake.commands().length;
    await h.time.advance(60_000);
    // Lights are sent one at a time: a put back would have arrived before this one.
    await run(h, { target: light(h, "window"), do: "off", putBack: NO_PUT_BACK });
    expect(h.fake.commands().slice(sent)).toMatchObject([{ path: `light/${h.fake.ids.lights.window}` }]);
    expect(h.fake.light(id).xy).toEqual(hexToXy("#ffb340"));
  });

  it("a flash leaves an earlier put back alone, so the room still goes back (LIGHT5-2)", async () => {
    const h = await setup();
    await paired(h);
    await run(h, { target: OFFICE, do: "colour", colour: "#ff4a4a", putBack: putBack30 });
    await run(h, { target: OFFICE, do: "flash", flash: { how: "blink", colours: ["#ff5ca8"], seconds: 2 }, putBack: NO_PUT_BACK });
    await h.time.advance(30_000);
    await atRest(() => expect(h.fake.activeScene("room-office")).toEqual({ id: "scene-office-relax", active: "static" }));
  });

  it("the stop start() gives puts the lights back before it closes the link (LIGHT5-1)", async () => {
    const h = await setup();
    await paired(h);
    const id = h.fake.ids.lights.window!;
    const before = h.fake.light(id);
    await run(h, { target: light(h, "window"), do: "off", putBack: { on: true, after: 5, unit: "minutes" } });
    await finish(h, h.closing());
    expect(h.fake.light(id)).toEqual(before);
  });

  it("a put back that falls while the bridge is away, or while ShowSteward is closed, is done when it answers (LIGHT5-3)", async () => {
    const h = await setup();
    await paired(h);
    const id = h.fake.ids.lights.officeLamp!;
    const before = h.fake.light(id);
    await run(h, { target: light(h, "officeLamp"), do: "colour", colour: "#3d7bff", putBack: putBack30 });
    h.fake.down = true;
    await h.time.advance(30_000);
    await atRest(() => expect(h.hue.state().health).toBe("not-answering"));
    await atRest(() => expect(h.settings.get(lightsPutBackArea).hue).toHaveLength(1));
    h.fake.down = false;
    await h.time.advance(RECHECK_MS);
    await atRest(() => expect(h.fake.light(id)).toEqual(before));
    await atRest(() => expect(h.settings.get(lightsPutBackArea).hue).toEqual([]));

    // A copy whose long timers never fire, as one that crashed: the next start puts its put back once it is due.
    const crashed = h.again((run, ms) => (ms >= 30_000 ? () => undefined : h.deps.schedule!(run, ms)));
    void crashed.start();
    await atRest(() => expect(crashed.state().health).toBe("connected"));
    await finish(
      h,
      Promise.resolve(
        crashed.action.run(crashed.action.parse({ target: light(h, "officeLamp"), do: "off", putBack: { on: true, after: 1, unit: "minutes" } }), ctx),
      ),
    );
    expect(h.fake.light(id).on).toBe(false);
    await atRest(() => expect(h.settings.get(lightsPutBackArea).hue).toHaveLength(1));
    const later = h.again();
    cleanups.push(later.start());
    cleanups.push(() => later.stop());
    await atRest(() => expect(later.state().health).toBe("connected"));
    await h.time.advance(60_000);
    await atRest(() => expect(h.fake.light(id)).toEqual(before));
  });

  it("never puts back after a flash, and puts back what waits when ShowSteward stops", async () => {
    const h = await setup();
    await paired(h);
    await run(h, { target: light(h, "floor"), do: "flash", flash: { how: "blink", colours: ["#ff5ca8"], seconds: 2 }, putBack: putBack30 });
    const id = h.fake.ids.lights.window!;
    const before = h.fake.light(id);
    await run(h, { target: light(h, "window"), do: "off", putBack: { on: true, after: 5, unit: "minutes" } });
    expect(h.fake.light(id).on).toBe(false);
    const sent = h.fake.commands().length;
    await finish(h, h.hue.stop());
    expect(h.fake.light(id)).toEqual(before);
    expect(
      h.fake
        .commands()
        .slice(sent)
        .map((c) => c.path),
    ).toEqual([`light/${id}`]);
  });
});

describe("the hue settings", () => {
  it("keeps a bridge only in the one spelling ShowSteward writes", () => {
    const good = {
      id: PRETEND_BRIDGES.upstairs.id,
      name: "Upstairs",
      address: "192.168.1.40",
      pairedAt: 1,
      certPem: PRETEND_BRIDGES.upstairs.cert,
      fingerprint: Array.from({ length: 32 }, () => "AB").join(":"),
    };
    expect(hueArea.parse({ bridge: good, adult: true, effectsNoteSeen: true, finderAskedAt: 5 })).toEqual({
      bridge: good,
      adult: true,
      effectsNoteSeen: true,
      finderAskedAt: 5,
    });
    for (const bad of [
      { id: good.id.toUpperCase() },
      { address: "192.168.1.40:443" },
      { address: "http://192.168.1.40" },
      { fingerprint: "ab" },
      { certPem: "nope" },
    ]) {
      expect(hueArea.parse({ bridge: { ...good, ...bad } }).bridge).toBeNull();
    }
    expect(hueArea.parse({ key: "secret", adult: "yes" })).toEqual({ bridge: null, adult: false, effectsNoteSeen: false, finderAskedAt: null });
  });
});
