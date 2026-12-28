import { describe, expect, it } from "vitest";
import { WINDOW_WRITABLE_AREAS } from "@showsteward/protocol";
import { silentLogger, systemClock } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { coreAreas, coreAreasFor } from "./areas.js";
import { defaultConnectionDir, resolveConnectionDir } from "./data-root.js";
import type { OverlayAddress } from "../overlay-server/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createTwitchAuth, NO_CLIENT_ID_REASON } from "../twitch-auth/index.js";
import { createObs, OBS_PASSWORD_SECRET } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { OBS_OFF_REASON } from "../obs-actions/index.js";
import { createObsHandlers, createSettingsHandlers, createStatusHandlers, createTwitchHandlers } from "./handlers.js";
import { obsHealthWhileOnAir, toHealthReport } from "./health.js";

const codeOf = (run: () => unknown): Promise<unknown> =>
  Promise.resolve()
    .then(run)
    .then(
      () => "ok",
      (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`,
    );

describe("the connection file's folder (decision 44)", () => {
  it("is the user's own, not the data folder's; the override moves it, and a test copy writes none", () => {
    expect(defaultConnectionDir({ LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }, "win32", "C:\\Users\\me")).toBe(
      "C:\\Users\\me\\AppData\\Local\\ShowSteward",
    );
    expect(defaultConnectionDir({}, "win32", "C:\\Users\\me")).toBe("C:\\Users\\me\\AppData\\Local\\ShowSteward");
    expect(defaultConnectionDir({}, "darwin", "/Users/me")).toBe("/Users/me/Library/Application Support/ShowSteward");
    expect(resolveConnectionDir({ SHOWSTEWARD_DATA_DIR: "/repo/.dev-data", LOCALAPPDATA: "/local" })).toBe(defaultConnectionDir({ LOCALAPPDATA: "/local" }));
    expect(resolveConnectionDir({ SHOWSTEWARD_OVERLAY_PORT: "0" })).toBeNull();
    expect(resolveConnectionDir({ SHOWSTEWARD_OVERLAY_PORT: "0", SHOWSTEWARD_CONNECTION_DIR: "place" })).toMatch(/place$/);
  });
});

describe("app handlers", () => {
  it("serve settings over IPC and turn settings errors into readable IPC errors", async () => {
    const settings = createSettings({ root: "/data/settings", clock: systemClock, logger: silentLogger, areas: coreAreas, fs: createMemoryFileSystem() });
    const handlers = createSettingsHandlers(settings);
    expect(await codeOf(() => handlers["settings.get"]({ area: "app" }))).toBe("unavailable: Settings are still loading; try again.");
    await settings.open();

    // A new copy starts on English (United Kingdom).
    expect(handlers["settings.get"]({ area: "app" })).toEqual({
      area: "app",
      value: { logLevel: "info", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true },
    });
    // Unknown keys are dropped; the answer is the document as saved.
    await expect(handlers["settings.set"]({ area: "app", value: { logLevel: "debug", extra: 1 } })).resolves.toEqual({
      area: "app",
      value: { logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true },
    });
    expect(await codeOf(() => handlers["settings.set"]({ area: "app", value: { logLevel: "loud" } }))).toMatch(/^bad_request: /);
    expect(await codeOf(() => handlers["settings.get"]({ area: "no-such-area" }))).toBe('bad_request: No settings area "no-such-area".');
    expect(settings.get("app")).toEqual({ logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true });
    // S-02's Clock and "Open the dashboard when I go live".
    await handlers["settings.set"]({ area: "app", value: { logLevel: "debug", clock: "12h", openDashboardOnLive: true, layoutDemo: true } });
    expect(settings.get("app")).toEqual({ logLevel: "debug", clock: "12h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true });
    expect(await codeOf(() => handlers["settings.set"]({ area: "app", value: { clock: "36h" } }))).toMatch(/^bad_request: /);
    // S-02's Language: the two Englishes the mock-up draws, and nothing else.
    await handlers["settings.set"]({ area: "app", value: { logLevel: "debug", clock: "12h", language: "en-US", openDashboardOnLive: true, layoutDemo: true } });
    expect(settings.get("app")).toEqual({ logLevel: "debug", clock: "12h", language: "en-US", openDashboardOnLive: true, layoutDemo: true });
    expect(await codeOf(() => handlers["settings.set"]({ area: "app", value: { language: "fr-FR" } }))).toMatch(/^bad_request: /);
    expect(await codeOf(() => handlers["settings.set"]({ area: "app", value: { language: "en" } }))).toMatch(/^bad_request: /);
    expect(settings.get("app")).toMatchObject({ language: "en-US" });

    // Update settings (task 1.11): defaults fill gaps, and an unknown channel never reaches the window process.
    expect(handlers["settings.get"]({ area: "updates" })).toEqual({ area: "updates", value: { channel: "stable", checkAutomatically: true } });
    await expect(handlers["settings.set"]({ area: "updates", value: { channel: "beta" } })).resolves.toEqual({
      area: "updates",
      value: { channel: "beta", checkAutomatically: true },
    });
    expect(await codeOf(() => handlers["settings.set"]({ area: "updates", value: { channel: "nightly" } }))).toMatch(/^bad_request: /);
  });

  it("have a beta copy look for betas until told otherwise, and the release after it for releases", async () => {
    const fs = createMemoryFileSystem();
    const copy = async (version: string) => {
      const settings = createSettings({ root: "/data/settings", clock: systemClock, logger: silentLogger, areas: coreAreasFor(version), fs });
      await settings.open();
      return createSettingsHandlers(settings);
    };
    const channel = async (version: string) => (await copy(version))["settings.get"]({ area: "updates" });
    const says = (of: string) => ({ area: "updates", value: { channel: of, checkAutomatically: true } });
    expect(await channel("0.1.0-beta.6")).toEqual(says("beta"));
    for (const other of ["0.1.0", "0.0.32", "0.0.0", "1.5.0-test"]) expect(await channel(other)).toEqual(says("stable"));
    // A choice made in a beta copy is kept, in the next beta too.
    await (await copy("0.1.0-beta.6"))["settings.set"]({ area: "updates", value: { channel: "stable" } });
    expect(await channel("0.1.0-beta.7")).toEqual(says("stable"));
  });

  it("let a window write only the areas it writes whole: never the chosen programs, Hue, Home Assistant or the rules (IPC5-1)", async () => {
    const settings = createSettings({ root: "/data/settings", clock: systemClock, logger: silentLogger, areas: coreAreas, fs: createMemoryFileSystem() });
    await settings.open();
    const handlers = createSettingsHandlers(settings);
    const refused = "bad_request: ShowSteward's windows can't change these settings directly. Change them on their own page.";
    const attempts: [string, unknown][] = [
      ["web-and-programs", { programs: [{ path: "C:\\Windows\\System32\\cmd.exe", args: "/c calc", startIn: null }], secrets: [] }],
      ["hue", { bridge: { id: "x", address: "10.0.0.9" } }],
      ["home-assistant", { address: "http://attacker.example" }],
      ["rules", { rules: [] }],
      ["twitch", {}],
      ["assistants", {}],
    ];
    for (const [area, value] of attempts) {
      const before = JSON.stringify(settings.get(area));
      expect(await codeOf(() => handlers["settings.set"]({ area, value })), area).toBe(refused);
      expect(JSON.stringify(settings.get(area)), area).toBe(before);
    }
    // The ones windows do write still work, and reading any area still works.
    for (const area of WINDOW_WRITABLE_AREAS)
      await expect(handlers["settings.set"]({ area, value: settings.get(area) }), area).resolves.toMatchObject({ area });
    expect(handlers["settings.get"]({ area: "web-and-programs" })).toMatchObject({ area: "web-and-programs" });
  });

  it("serve Twitch sign-in over IPC; with no client ID every control answers with a plain reason", async () => {
    const settings = createSettings({ root: "/data/settings", clock: systemClock, logger: silentLogger, areas: coreAreas, fs: createMemoryFileSystem() });
    await settings.open();
    const http = { request: () => Promise.reject(new Error("no network in unit tests")) };
    const auth = createTwitchAuth({
      clientId: null,
      secrets: createMemorySecretStore(),
      settings,
      http,
      clock: systemClock,
      logger: silentLogger,
      registerSecret: () => undefined,
    });
    await auth.start();
    const handlers = createTwitchHandlers(auth);
    expect(handlers["twitch.getAuth"]({})).toMatchObject({ available: false, unavailableReason: NO_CLIENT_ID_REASON });
    expect(await codeOf(() => handlers["twitch.signIn"]({ slot: "broadcaster" }))).toBe(`unavailable: ${NO_CLIENT_ID_REASON}`);
    expect(handlers["twitch.cancelSignIn"]({ slot: "bot" })).toBeNull();
    await expect(handlers["twitch.signOut"]({ slot: "bot" })).resolves.toBeNull();
  });

  it("serve OBS over IPC: plain errors, a password that is never sent back, and a plain reason when OBS is off in this copy", async () => {
    const off = createObsHandlers(null);
    expect(off["obs.getState"]({})).toMatchObject({ available: false, unavailableReason: OBS_OFF_REASON, status: "off", scenes: [] });
    const calls: [string, () => unknown][] = [
      ["obs.retry", () => off["obs.retry"]({})],
      ["obs.configure", () => off["obs.configure"]({ enabled: true })],
      ["obs.switchScene", () => off["obs.switchScene"]({ sceneName: "BRB" })],
      ["obs.setSourceVisible", () => off["obs.setSourceVisible"]({ sceneName: "BRB", sourceName: "Cam", visible: true })],
      ["obs.setInputMuted", () => off["obs.setInputMuted"]({ inputName: "Mic", muted: true })],
      ["obs.toggleInputMute", () => off["obs.toggleInputMute"]({ inputName: "Mic" })],
      ["obs.getSceneItems", () => off["obs.getSceneItems"]({ sceneName: "BRB" })],
      ["obs.getInputs", () => off["obs.getInputs"]({})],
    ];
    for (const [name, call] of calls) expect(await codeOf(call), name).toBe(`unavailable: ${OBS_OFF_REASON}`);

    // A real OBS module talking to the fake OBS, which asks for a password ShowSteward cannot find.
    const time = createFakeTime();
    const fake = createFakeObs();
    fake.password = "hunter2-obs-password";
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: coreAreas, fs: createMemoryFileSystem() });
    await settings.open();
    const secrets = createMemorySecretStore();
    const obs = createObs({
      settings,
      secrets,
      clock: time.clock,
      logger: silentLogger,
      registerSecret: () => undefined,
      socket: fake.socket,
      configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
      locations: { platform: "win32", home: "C:\\Users\\streamer" },
      processProbe: null,
      schedule: time.schedule,
    });
    await obs.start();
    await time.settle();
    const handlers = createObsHandlers(obs);
    expect(handlers["obs.getState"]({})).toMatchObject({ available: true, status: "waiting", problem: { code: "password-needed" } });

    const configured = await handlers["obs.configure"]({ password: "hunter2-obs-password" });
    expect(configured).toMatchObject({ status: "connected", connection: { passwordSource: "typed" } });
    expect(JSON.stringify([configured, handlers["obs.getState"]({})])).not.toContain("hunter2");
    expect(await secrets.get(OBS_PASSWORD_SECRET)).toBe("hunter2-obs-password");

    await expect(handlers["obs.switchScene"]({ sceneName: "BRB" })).resolves.toBeNull();
    expect(fake.scenes.find((s) => s.uuid === fake.programSceneUuid)?.name).toBe("BRB");
    expect(await handlers["obs.toggleInputMute"]({ inputName: "Mic/Aux" })).toEqual({ muted: true });
    expect((await handlers["obs.getSceneItems"]({ sceneName: "Live Scene" })).items.map((i) => i.sourceName)).toEqual(["Webcam", "Game Capture", "Chat Box"]);
    expect((await handlers["obs.getInputs"]({})).inputs.map((i) => i.name)).toContain("Desktop Audio");
    expect(await codeOf(() => handlers["obs.switchScene"]({ sceneName: "Nope" }))).toBe(
      'bad_request: ShowSteward could not switch the scene. OBS has no scene called "Nope".',
    );

    fake.quit();
    await time.settle();
    expect(await codeOf(() => handlers["obs.setSourceVisible"]({ sceneName: "Live Scene", sourceName: "Webcam", visible: false }))).toMatch(
      /^unavailable: ShowSteward could not hide the source\. /,
    );
    obs.stop();
  });

  it("reports the overlay address in the status, and quits only after answering", async () => {
    let address: OverlayAddress | null = null;
    let quits = 0;
    const handlers = createStatusHandlers({
      clock: systemClock,
      appVersion: "1",
      startedAt: () => null,
      running: () => false,
      windowsOpen: () => ({ dashboard: false, studio: false }),
      overlay: () => address,
      quit: () => quits++,
      reportWindows: () => undefined,
    });
    expect((await handlers["app.getStatus"]({})).overlay).toBeNull();
    address = { host: "127.0.0.1", port: 8318, requestedPort: 8317, moved: true };
    expect((await handlers["app.getStatus"]({})).overlay).toEqual(address);

    expect(handlers["app.quit"]({})).toBeNull();
    expect(quits).toBe(0); // the answer goes out first
    await new Promise((resolve) => setImmediate(resolve));
    expect(quits).toBe(1);
  });

  it("reports the worst check as overall health, with diagnostics' fields unchanged", () => {
    const report = toHealthReport(
      [
        { name: "logs", state: "degraded", reason: "Memory only." },
        { name: "settings", state: "ok", reason: "Settings loaded." },
        { name: "overlay in OBS", state: "degraded", reason: "Not in the scene on air.", fix: "add-overlay" },
      ],
      new Date(5),
    );
    expect(report).toEqual({
      overall: "degraded",
      checks: [
        { name: "logs", state: "degraded", reason: "Memory only." },
        { name: "settings", state: "ok", reason: "Settings loaded." },
        { name: "overlay in OBS", state: "degraded", reason: "Not in the scene on air.", fix: "add-overlay" },
      ],
      checkedAt: 5,
    });
    expect(toHealthReport([], new Date(0)).overall).toBe("ok");
  });

  it("says 'not set up' apart from 'ok' (decision 62): grey, never raising the overall, and OBS closed is a warning only while live", () => {
    const checks = [
      { name: "twitch", state: "off" as const, off: "not-set-up" as const, reason: "Not connected to Twitch." },
      { name: "OBS", state: "off" as const, off: "closed" as const, reason: "OBS is not open." },
      { name: "logs", state: "ok" as const, reason: "Working" },
    ];
    expect(toHealthReport(checks, new Date(1)).overall).toBe("ok");
    expect(toHealthReport(checks, new Date(1)).checks[0]).toEqual({ name: "twitch", state: "off", off: "not-set-up", reason: "Not connected to Twitch." });
    expect(toHealthReport([...checks, { name: "rules", state: "degraded", reason: "x" }], new Date(1)).overall).toBe("degraded");

    const closed = { state: "off" as const, off: "closed" as const, reason: "OBS is not open." };
    expect(obsHealthWhileOnAir(closed, false)).toBe(closed);
    // Amber, not red: OBS needs the streamer (lesson 74).
    expect(obsHealthWhileOnAir(closed, true)).toEqual({ state: "degraded", reason: "OBS is not open. Alerts can't reach your stream until it is open." });
    const off = { state: "off" as const, off: "switched-off" as const, reason: "Switched off." };
    expect(obsHealthWhileOnAir(off, true)).toBe(off);
  });
});
