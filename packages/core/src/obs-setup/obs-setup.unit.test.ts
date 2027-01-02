/**
 * W-05's switch over a made-up computer: an OBS that closes when it is told to (or doesn't), files in memory, and the
 * real OBS connection talking to the fake OBS. Nothing here can reach an OBS on this computer.
 */
import { describe, expect, it } from "vitest";
import { createObs, createObsLauncher, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import type { Logger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import type { CloseAnswer, ObsComputer, ObsProgram } from "./computer.js";
import { createObsSetup, RESTART_CLOSE_MS, SLOW_CLOSE_MS } from "./obs-setup.js";

const HOME = "C:\\Users\\streamer";
const FILE = `${HOME}\\AppData\\Roaming\\obs-studio\\plugin_config\\obs-websocket\\config.json`;
const EXE = "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe";
const PASSWORD = "hunter2-obs-password";
const OFF = { alerts_enabled: true, auth_required: true, first_load: false, server_enabled: false, server_password: PASSWORD, server_port: 4455, theirs: [1] };

/** A port's promise; what `work` throws rejects it. */
const soon =
  <A extends unknown[], T>(work: (...args: A) => T) =>
  (...args: A): Promise<T> =>
    new Promise((resolve) => resolve(work(...args)));

interface World {
  file?: string | null;
  program?: Partial<ObsProgram> | null;
  /** What asking OBS to close answers, and whether it then closes. null: it asks the streamer first, and takes no other request meanwhile. */
  close?: CloseAnswer;
  closesAfterMs?: number | null;
  /** Projectors open on top of OBS: each takes one request to close instead of it. */
  projectors?: number;
  /** The program's folder can't be listed. */
  hiddenFolder?: boolean;
  installed?: boolean;
  marks?: string[];
  starts?: boolean;
  /** Its server never answers, whatever its settings say. */
  answers?: boolean;
}

async function world(w: World = {}) {
  const time = createFakeTime();
  const fake = createFakeObs();
  const files = new Map<string, string>();
  if (w.file !== null) files.set(FILE, w.file ?? JSON.stringify(OFF));
  let programs: ObsProgram[] | null = w.program === null ? [] : [{ pid: 7, exe: EXE, args: [], ...w.program }];
  const closesAfterMs = w.closesAfterMs === undefined ? 1_000 : w.closesAfterMs;
  fake.running = false;
  const did: string[] = [];
  const looks = { running: 0 };
  const hooks: { beforeRename?: () => void; files?: (what: string) => void } = {};
  const step = (what: string): void => {
    did.push(what);
    hooks.files?.(what);
  };
  /** OBS starts: it listens when its settings say so, on the password in them. */
  const launch = (exe: string, args: readonly string[]): void => {
    programs = [{ pid: 8, exe, args: [...args] }];
    const settings = JSON.parse(files.get(FILE) ?? "{}") as Partial<typeof OFF>;
    fake.password = settings.auth_required ? (settings.server_password ?? null) : null;
    fake.running = settings.server_enabled === true && w.answers !== false;
  };
  const close = (): void => void (programs = []);
  let projectors = w.projectors ?? 0;
  let asking = false;
  const computer: ObsComputer = {
    platform: "win32",
    env: { ProgramFiles: "C:\\Program Files" },
    locations: { platform: "win32", home: HOME },
    files: {
      readText: (f) => Promise.resolve(files.get(f) ?? null),
      listDir: (folder) => Promise.resolve(w.hiddenFolder || folder.includes("Packages") ? [] : ["bin", "data", ...(w.marks ?? [])]),
      read: soon((f) => {
        hooks.files?.(`read ${f}`);
        return files.get(f) ?? null;
      }),
      write: soon((f, text) => {
        step(`write ${f}`);
        files.set(f, text);
      }),
      rename: soon((from, to) => {
        hooks.beforeRename?.();
        step(`rename ${to}`);
        files.set(to, files.get(from)!);
        files.delete(from);
      }),
      remove: soon((f) => void files.delete(f)),
      makeFolder: soon((f) => step(`folder ${f}`)),
      follow: (f) => Promise.resolve(f),
    },
    probe: soon(() => programs && { running: programs.length > 0, programs: programs.flatMap(({ exe, args }) => (exe ? [{ exe, args }] : [])) }),
    running: soon(() => {
      looks.running++;
      return programs && programs.length > 0;
    }),
    programs: soon(() => programs),
    places: soon(() => []),
    exists: soon((f) => (w.installed !== false && f === EXE) || programs?.some((p) => p.exe === f) === true),
    version: soon(() => "33.0.3"),
    askToClose: soon((program) => {
      if (program.exe === null) return "not-allowed";
      if (asking) return "busy";
      did.push(`close ${program.pid}`);
      const answer = w.close ?? "asked";
      if (answer !== "asked" || projectors-- > 0) return answer;
      if (closesAfterMs === null) asking = true;
      else time.schedule(close, closesAfterMs);
      return answer;
    }),
    start: soon((exe, args, cwd) => {
      did.push(`start ${[exe, ...args].join(" ")} in ${cwd}`);
      if (w.starts === false) throw new Error("no");
      launch(exe, args);
    }),
  };

  const logs: string[] = [];
  const write = (message: string, fields?: Record<string, unknown>): void => void logs.push(`${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write, info: write, warn: write, error: write, child: () => logger };
  const secrets: string[] = [];
  const settings = createSettings({ root: "/s", clock: time.clock, logger, areas: [obsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const obs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: time.clock,
    logger,
    registerSecret: (v) => secrets.push(v),
    socket: fake.socket,
    configFiles: computer.files,
    locations: computer.locations,
    processProbe: computer.probe,
    schedule: time.schedule,
  });
  await obs.start();
  await time.settle();
  let live = false;
  const setup = createObsSetup({
    obs,
    computer,
    launcher: createObsLauncher({ ...computer, logger }),
    live: () => live,
    registerSecret: (v) => secrets.push(v),
    logger,
    clock: time.clock,
    schedule: time.schedule,
  });
  const stages: string[] = [];
  setup.subscribe((s) => stages.push(s.stage));
  return {
    time,
    fake,
    obs,
    setup,
    h: setup.handlers,
    turnOn: () => void setup.handlers["obs.turnOnServer"]({}),
    files,
    did,
    looks,
    hooks,
    stages,
    logs,
    secrets,
    close,
    launch,
    setLive: (on: boolean) => void (live = on),
    setPrograms: (next: ObsProgram[] | null) => void (programs = next),
    saved: () => JSON.parse(files.get(FILE) ?? "null") as Record<string, unknown> | null,
  };
}
/** An OBS that ShowSteward is connected to. */
async function connected(w: World = {}) {
  const t = await world({ ...w, file: JSON.stringify({ ...OFF, server_enabled: true }), program: null });
  t.launch(EXE, ["--profile", "Games night"]);
  t.obs.retryNow();
  await t.time.advance(5_000);
  expect(t.obs.state()).toMatchObject({ status: "connected", readings: { streaming: false, recording: false } });
  return t;
}
const started = (did: readonly string[]): string[] => did.filter((d) => d.startsWith("start"));

describe("switching OBS's WebSocket server on (W-05)", () => {
  it("makes the folder, the file and a strong password when OBS has none yet, each a different one", async () => {
    const made: string[] = [];
    for (let i = 0; i < 2; i++) {
      const t = await world({ file: null });
      t.turnOn();
      await t.time.advance(5_000);
      expect(t.setup.state().stage).toBe("done");
      expect(t.did).toContain(`folder ${HOME}\\AppData\\Roaming\\obs-studio\\plugin_config\\obs-websocket`);
      const saved = t.saved()!;
      expect(saved).toMatchObject({ server_enabled: true, auth_required: true, server_port: 4455 });
      const password = String(saved.server_password);
      expect(password).toMatch(/^[A-Za-z0-9]{24}$/);
      expect(t.secrets).toContain(password);
      expect(t.logs.join()).not.toContain(password);
      made.push(password);
    }
    expect(made[0]).not.toBe(made[1]);
  });

  it("gives a file without a password one, and never switches the server on open to anybody", async () => {
    const t = await world({ file: JSON.stringify({ ...OFF, auth_required: false, server_password: "" }) });
    t.turnOn();
    await t.time.advance(5_000);
    expect(t.saved()).toMatchObject({ auth_required: true, server_enabled: true, theirs: [1], alerts_enabled: true });
    expect(String(t.saved()!.server_password)).toHaveLength(24);
  });

  it("has OBS ask for the password it has when it did not before, and leaves a server that is on as the streamer has it", async () => {
    const t = await world({ file: JSON.stringify({ ...OFF, auth_required: false }) });
    t.turnOn();
    await t.time.advance(5_000);
    expect(t.setup.state().stage).toBe("done");
    expect(t.saved()).toEqual({ ...OFF, server_enabled: true, auth_required: true });

    const open = JSON.stringify({ ...OFF, server_enabled: true, auth_required: false });
    const theirs = await world({ file: open });
    theirs.turnOn();
    await theirs.time.advance(5_000);
    expect(theirs.setup.state().stage).toBe("done");
    expect(theirs.files.get(FILE)).toBe(open);
  });

  it("changes the settings OBS uses, not those left beside it from when it was portable, and none when it can't tell", async () => {
    const left = "C:\\Program Files\\obs-studio\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json";
    const old = JSON.stringify({ ...OFF, server_password: "from-years-ago" });
    const t = await world();
    t.files.set(left, old);
    t.turnOn();
    await t.time.advance(5_000);
    expect(t.setup.state().stage).toBe("done");
    expect(t.saved()).toEqual({ ...OFF, server_enabled: true });
    expect(t.files.get(left)).toBe(old);

    const unsure = await world({ hiddenFolder: true });
    unsure.files.set(left, old);
    unsure.turnOn();
    await unsure.time.advance(5_000);
    expect(unsure.setup.state()).toMatchObject({ stage: "failed", message: expect.stringContaining("could not tell which settings") as unknown });
    expect(unsure.did).toEqual([]);
    expect([unsure.saved(), unsure.files.get(left)]).toEqual([OFF, old]);
  });

  it("changes a portable OBS's own file, not the other OBS's", async () => {
    const exe = "D:\\OBS Portable\\bin\\64bit\\obs64.exe";
    const own = "D:\\OBS Portable\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json";
    for (const how of [{ program: { exe, args: ["--portable"] } }, { program: { exe }, marks: ["portable_mode.txt"] }]) {
      const t = await world(how);
      t.turnOn();
      await t.time.advance(3_000);
      expect(JSON.parse(t.files.get(own)!)).toMatchObject({ server_enabled: true });
      expect(t.saved()).toEqual(OFF);
      expect(started(t.did)[0]).toContain(`start ${exe}`);
    }
  });

  it("writes nothing while OBS is open or may be, says to look at OBS after 10 seconds, and carries on when it closes", async () => {
    const t = await world({ closesAfterMs: null });
    t.turnOn();
    await t.time.advance(SLOW_CLOSE_MS - 1_000);
    expect(t.setup.state()).toEqual({ stage: "closing", message: null });
    await t.time.advance(2_000);
    expect(t.setup.state()).toMatchObject({ stage: "waiting", message: expect.stringContaining("Look at OBS") as unknown });
    t.setPrograms(null); // the system would not say
    await t.time.advance(60_000);
    expect(t.setup.state().stage).toBe("waiting");
    expect(t.saved()).toEqual(OFF);
    expect(t.did).toEqual(["close 7"]); // asked once: asking again would put another question on its screen
    t.close();
    await t.time.advance(5_000);
    expect(t.setup.state().stage).toBe("done");
  });

  it("puts the file back and opens OBS again whichever step of the change fails", async () => {
    // Every read, write, folder and rename after OBS has closed, one at a time.
    let steps = 0;
    for (let failing = 1; ; failing++) {
      const t = await world();
      steps = 0;
      let closed = false;
      const before = t.files.get(FILE);
      t.hooks.files = (what) => {
        closed ||= t.stages.includes("changing");
        // Putting back is allowed to work; what is tested is the way there.
        if (closed && ++steps === failing) throw new Error(`no ${what}`);
      };
      t.turnOn();
      await t.time.advance(10_000);
      if (steps < failing) break;
      // A rename that fails once is tried again: an antivirus may hold the file for a moment.
      if (t.setup.state().stage === "done") {
        expect(t.did.filter((d) => d === `rename ${FILE}`)).toHaveLength(2);
        continue;
      }
      expect(t.setup.state(), `step ${failing}`).toMatchObject({ stage: "failed", message: expect.stringContaining("as it was") as unknown });
      expect(t.files.get(FILE), `step ${failing}`).toBe(before);
      expect([...t.files.keys()], `step ${failing}`).toEqual([FILE]);
      expect(started(t.did)).toHaveLength(1);
    }
    expect(steps).toBeGreaterThan(6);
  });

  it("leaves the file alone when OBS is opened again just before the change, and starts no second OBS", async () => {
    const t = await world();
    t.hooks.files = (what) => {
      if (what.startsWith("write") && what.endsWith("-new")) t.setPrograms([{ pid: 9, exe: EXE, args: [] }]);
    };
    t.turnOn();
    await t.time.advance(5_000);
    expect(t.setup.state()).toMatchObject({ stage: "failed", message: expect.stringContaining("opened again") as unknown });
    expect(t.saved()).toEqual(OFF);
    expect(started(t.did)).toEqual([]);
  });
});

describe("is OBS on this computer (obs.getInstall)", () => {
  it("says what it finds, from the program while OBS is closed and from OBS once connected", async () => {
    const t = await world({ program: null });
    expect(await t.h["obs.getInstall"]({})).toEqual({ installed: true, version: "33.0.3", running: false, canSwitch: true, serverOn: false });
    await t.time.advance(3_000);
    t.setPrograms([{ pid: 7, exe: "D:\\OBS\\bin\\64bit\\obs64.exe", args: [] }]);
    expect(await t.h["obs.getInstall"]({})).toMatchObject({ installed: true, running: true });

    expect(await (await world({ program: null, installed: false, file: null })).h["obs.getInstall"]({})).toMatchObject({
      installed: false,
      running: false,
      version: null,
    });
    // Its settings are there and its program is not where OBS installs: it may be anywhere.
    expect(await (await world({ program: null, installed: false })).h["obs.getInstall"]({})).toMatchObject({ installed: null });
    const unsure = await world({ installed: false });
    unsure.setPrograms(null);
    expect(await unsure.h["obs.getInstall"]({})).toMatchObject({ running: null });
  });

  it("looks once for several questions close together", async () => {
    const t = await world();
    await Promise.all([t.h["obs.getInstall"]({}), t.h["obs.getInstall"]({})]);
    await t.h["obs.getInstall"]({});
    expect(t.looks.running).toBe(1);
  });

  it("looks at nothing and changes nothing in a Core that was given no OBS program", async () => {
    const quiet: Logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined, child: () => quiet };
    const setup = createObsSetup({ obs: null, computer: null, launcher: null, live: () => false, registerSecret: () => undefined, logger: quiet });
    expect(await setup.handlers["obs.getInstall"]({})).toEqual({ installed: null, version: null, running: null, canSwitch: false, serverOn: null });
    expect(() => setup.handlers["obs.turnOnServer"]({})).toThrow(/by hand/);
  });
});

describe("Restart OBS, for an OBS whose own browser has stopped", () => {
  const restart = async (t: Awaited<ReturnType<typeof connected>>, ms: number) => {
    const answer = Promise.resolve(t.h["obs.restart"]({}));
    await t.time.advance(ms);
    return answer;
  };

  it("never closes OBS while live, streaming, recording, or when that isn't known", async () => {
    const t = await connected();
    t.setLive(true);
    await expect(t.h["obs.restart"]({})).rejects.toThrow(/live on Twitch/);
    t.setLive(false);
    for (const on of ["setStreaming", "setRecording"] as const) {
      t.fake[on](true);
      await t.time.advance(100);
      await expect(t.h["obs.restart"]({})).rejects.toThrow(/streaming or recording/);
      t.fake[on](false);
      await t.time.advance(100);
    }
    t.fake.quit();
    await t.time.advance(1_000);
    await expect(t.h["obs.restart"]({})).rejects.toThrow(/not connected to OBS/);
    expect(t.did).toEqual([]);

    // Live by the time the programs have been read.
    const late = await connected();
    const answer = Promise.resolve(late.h["obs.restart"]({}));
    late.setLive(true);
    await late.time.advance(1_000);
    expect(await answer).toMatchObject({ ok: false, message: expect.stringContaining("live on Twitch") as unknown });
    expect(late.did).toEqual([]);
  });

  it.each([
    ["the channel goes live", (t: Awaited<ReturnType<typeof connected>>) => t.setLive(true)],
    ["OBS begins streaming", (t: Awaited<ReturnType<typeof connected>>) => t.fake.setStreaming(true)],
    ["OBS begins recording", (t: Awaited<ReturnType<typeof connected>>) => t.fake.setRecording(true)],
  ])("does not ask OBS to close a second time once %s", async (_what, begins) => {
    // A projector took the first request, so OBS is still open and would be asked again.
    const t = await connected({ projectors: 1 });
    const answer = Promise.resolve(t.h["obs.restart"]({}));
    await t.time.advance(1_000);
    expect(t.did).toEqual(["close 8"]);
    begins(t);
    await t.time.advance(RESTART_CLOSE_MS);
    expect(await answer).toMatchObject({ ok: false, message: expect.stringContaining("went live") as unknown });
    expect(t.did).toEqual(["close 8"]);
  });

  it("closes nothing when it can't tell which OBS, and says what to do when OBS stays open, can't be asked or doesn't open again", async () => {
    const two = await connected();
    two.setPrograms([1, 2].map((pid) => ({ pid, exe: EXE, args: [] })));
    expect(await restart(two, 1_000)).toMatchObject({ ok: false, message: expect.stringContaining("More than one OBS") as unknown });
    // Not known, and none seen though OBS is connected: opening "it" again would be a second OBS.
    for (const unseen of [null, []]) {
      two.setPrograms(unseen);
      expect(await restart(two, 1_000)).toMatchObject({ ok: false, message: expect.stringContaining("closed nothing") as unknown });
    }
    expect(two.did).toEqual([]);

    const stays = await connected({ closesAfterMs: null });
    expect(await restart(stays, RESTART_CLOSE_MS + 1_000)).toMatchObject({ ok: false, message: expect.stringContaining("asking you something") as unknown });
    stays.close(); // later, by hand: it is not opened behind the streamer's back
    await stays.time.advance(60_000);
    expect(stays.did).toEqual(["close 8"]);

    const tray = await connected({ close: "no-window" });
    expect(await restart(tray, 1_000)).toMatchObject({ ok: false, message: expect.stringContaining("choose Exit") as unknown });
    const shut = await connected({ starts: false });
    expect(await restart(shut, 5_000)).toEqual({ ok: false, message: "OBS has closed, but it did not open again. Open it yourself." });
  });

  it("is done one at a time, and not while W-05's switch is under way", async () => {
    const t = await connected();
    const first = Promise.resolve(t.h["obs.restart"]({}));
    await expect(t.h["obs.restart"]({})).rejects.toThrow(/already closing/);
    expect(() => t.h["obs.turnOnServer"]({})).toThrow(/already closing/);
    await t.time.advance(5_000);
    expect(await first).toMatchObject({ ok: true });
    expect(t.did.filter((d) => d.startsWith("close"))).toHaveLength(1);
  });
});
