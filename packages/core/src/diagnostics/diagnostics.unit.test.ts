import { createHealthRegistry } from "./health.js";
import { describe, expect, it } from "vitest";
import { createDiagnostics, type DiagnosticsDeps, type LogStorage } from "./index.js";

const clock = { now: () => new Date("2026-12-17T12:00:00.000Z") };

function memoryStorage(options: { failAppend?: boolean } = {}) {
  const lines: string[] = [];
  const bundles = new Map<string, string>();
  const storage: LogStorage = {
    location: "memory",
    append: (more) => (options.failAppend ? Promise.reject(new Error("EACCES: fake permission denied")) : (lines.push(...more), Promise.resolve())),
    readLines: () => Promise.resolve([...lines]),
    writeBundle: (name, content) => (bundles.set(name, content), Promise.resolve(`memory/${name}`)),
  };
  return { storage, lines, bundles };
}

function setup(extra: Partial<DiagnosticsDeps> = {}) {
  const mem = memoryStorage();
  const diagnostics = createDiagnostics({
    logDir: null,
    clock,
    app: { version: "0.0.0-test" },
    storage: mem.storage,
    systemInfo: () => ({ platform: "test" }),
    ...extra,
  });
  return { diagnostics, ...mem };
}

describe("logger", () => {
  it("writes one redacted JSON line per entry, with nested scopes, when flushed", async () => {
    const { diagnostics, lines } = setup();
    const log = diagnostics.logger.child("twitch").child("chat");
    log.info("Joined channel", { channel: "fake_streamer", token: "fake-token-value" });
    expect(lines).toHaveLength(0); // buffered, not written on the caller's turn

    await diagnostics.flush();
    expect(lines.map((l) => JSON.parse(l) as unknown)).toEqual([
      {
        time: "2026-12-17T12:00:00.000Z",
        level: "info",
        scope: "core.twitch.chat",
        message: "Joined channel",
        fields: { channel: "fake_streamer", token: "[redacted:secret]" },
      },
    ]);
  });

  it("drops entries below the minimum level until the level changes", async () => {
    const { diagnostics, lines } = setup({ minLevel: "warn" });
    diagnostics.logger.info("hidden");
    diagnostics.logger.warn("shown");
    diagnostics.setLevel("debug");
    diagnostics.logger.debug("now shown");
    await diagnostics.flush();
    expect(lines.map((l) => (JSON.parse(l) as { message: string }).message)).toEqual(["shown", "now shown"]);
  });

  it("keeps the newest entries in memory and tells subscribers", () => {
    const { diagnostics } = setup({ ringSize: 3 });
    const seen: string[] = [];
    const unsubscribe = diagnostics.subscribe((e) => seen.push(e.message));
    for (const n of [1, 2, 3, 4]) diagnostics.logger.info(`entry ${n}`);
    unsubscribe();
    diagnostics.logger.info("entry 5");

    expect(diagnostics.recent().map((e) => e.message)).toEqual(["entry 3", "entry 4", "entry 5"]);
    expect(diagnostics.recent(1).map((e) => e.message)).toEqual(["entry 5"]);
    expect(seen).toEqual(["entry 1", "entry 2", "entry 3", "entry 4"]);
  });
});

describe("health", () => {
  it("lists registered checks, replaces by name, survives a throwing check, passes on a fix only while not ok, and reports failed log writes", async () => {
    const mem = memoryStorage({ failAppend: true });
    const diagnostics = createDiagnostics({ logDir: null, clock, app: { version: "0.0.0-test" }, storage: mem.storage });
    diagnostics.registerHealth("obs", () => ({ state: "failed", reason: "Old reason" }));
    diagnostics.registerHealth("obs", () => ({ state: "degraded", reason: "OBS is reconnecting" }));
    const removeTwitch = diagnostics.registerHealth("twitch", () => ({ state: "ok" }));
    diagnostics.registerHealth("music", () => {
      throw new Error("boom");
    });
    removeTwitch();
    diagnostics.registerHealth("overlay in OBS", () => ({ state: "degraded", reason: "Not on air", fix: "add-overlay" }));
    diagnostics.registerHealth("overlay again", () => ({ state: "ok", fix: "add-overlay" }));

    expect(() => diagnostics.logger.error("written to a broken disk")).not.toThrow();
    await expect(diagnostics.flush()).resolves.toBeUndefined();

    expect(diagnostics.health()).toEqual([
      { name: "logs", state: "degraded", reason: expect.stringContaining("Can't write log files") as unknown },
      { name: "obs", state: "degraded", reason: "OBS is reconnecting" },
      { name: "music", state: "failed", reason: "The health check itself failed: boom" },
      { name: "overlay in OBS", state: "degraded", reason: "Not on air", fix: "add-overlay" },
      { name: "overlay again", state: "ok", reason: "Working" },
    ]);
    expect(diagnostics.recent().map((e) => e.message)).toContain("written to a broken disk");
  });
});

describe("support bundle (acceptance: logs and settings with every secret removed)", () => {
  // Obviously fake values, planted in logs, older log lines and settings.
  const planted = {
    twitchAccess: "fakeaccess0token1for2tests3xyz",
    twitchRefresh: "fakerefresh9token8for7tests6qq",
    clientSecret: "fake-client-secret-value",
    obsPassword: "fake obs pw",
    overlayKey: "FakeOverlayKey123",
    kofiToken: "0f0f0f0f-aaaa-bbbb-cccc-000000000001",
    email: "fake.supporter@example.com",
    street: "1 Fake Street",
    phone: "+44 0000 000000",
    postcode: "ZZ99 9ZZ",
    discordId: "100000000000000001",
    windowsUser: "fakewinuser",
  };

  it("contains app info, health, settings and logs, and none of the planted secrets or personal data", async () => {
    const { diagnostics, lines } = setup();
    const p = planted;
    // What the twitch and obs modules do when they load their secrets:
    diagnostics.registerSecret(p.twitchAccess);
    diagnostics.registerSecret(p.obsPassword);

    // A line an older build wrote without redaction, read back from the log files.
    lines.push(
      JSON.stringify({
        time: "2026-12-16T09:00:00.000Z",
        level: "info",
        scope: "old",
        message: `retry client_secret=${p.clientSecret}`,
        fields: { email: p.email },
      }),
    );

    const log = diagnostics.logger;
    log.child("twitch").info(`Chat connected with oauth:${p.twitchAccess}`);
    log.child("twitch").warn(`Token refresh failed: {"refresh_token":"${p.twitchRefresh}"}`);
    log.child("obs").error("OBS sign-in failed", { err: new Error(`rejected password ${p.obsPassword}`) });
    log.child("kofi").info("Donation received", {
      data: {
        verification_token: p.kofiToken,
        from_name: "Fake Donor",
        email: p.email,
        shipping: { full_name: "Fake Person", street_address: p.street, postal_code: p.postcode, telephone: p.phone },
        discord_userid: p.discordId,
      },
    });
    log.child("overlay").info(`Overlay at http://127.0.0.1:4800/overlay?token=${p.overlayKey}`);
    log.info(`Settings folder C:\\Users\\${p.windowsUser}\\AppData\\Roaming\\ShowSteward`);

    const settingsSnapshot = {
      twitch: { login: "fake_streamer", accessToken: p.twitchAccess, refresh_token: p.twitchRefresh, clientSecret: p.clientSecret },
      obs: { url: "ws://127.0.0.1:4455", password: p.obsPassword },
      overlay: { url: "http://127.0.0.1:4800/pages/player.html" },
      kofi: { verificationToken: p.kofiToken },
      music: { folder: `C:\\Users\\${p.windowsUser}\\Music` },
      scenes: { intermission: "Be Right Back" },
    };

    const bundle = await diagnostics.createSupportBundle({ settingsSnapshot, extra: { lastDonor: { email: p.email } } });

    for (const [name, value] of Object.entries(planted)) {
      expect(bundle.content, `planted ${name} leaked`).not.toContain(value);
    }

    const parsed = JSON.parse(bundle.content) as {
      manifest: { contents: { section: string }[]; logSource: string };
      app: { name: string; version: string };
      settings: typeof settingsSnapshot;
      logs: { scope: string }[];
      health: unknown[];
    };
    expect(parsed.manifest.contents.map((c) => c.section)).toEqual(["app", "system", "health", "settings", "logs", "window-logs", "extra"]);
    expect(parsed.manifest.logSource).toBe("files");
    expect(parsed.app).toMatchObject({ name: "ShowSteward", version: "0.0.0-test" });
    expect(parsed.logs.map((e) => e.scope)).toEqual(["old", "core.twitch", "core.twitch", "core.obs", "core.kofi", "core.overlay", "core"]);
    // Redaction leaves the useful parts alone.
    expect(parsed.settings.twitch.login).toBe("fake_streamer");
    expect(parsed.settings.scenes.intermission).toBe("Be Right Back");
    expect(parsed.settings.music.folder).toBe("C:\\Users\\<user>\\Music");
    expect(bundle.path).toBe(`memory/${bundle.fileName}`);
    expect(bundle.fileName).toBe("showsteward-support-20261217-120000.json");
  });
});

describe("health checks that are off (decision 62, UX-097)", () => {
  it("say why, default to not set up, and never carry a Fix", () => {
    const registry = createHealthRegistry((t) => t);
    registry.register("twitch", () => ({ state: "off" }));
    registry.register("OBS", () => ({ state: "off", off: "closed", reason: "OBS is not open.", fix: "add-overlay" }));
    registry.register("logs", () => ({ state: "ok" }));
    expect(registry.list()).toEqual([
      { name: "twitch", state: "off", off: "not-set-up", reason: "Not set up" },
      { name: "OBS", state: "off", off: "closed", reason: "OBS is not open." },
      { name: "logs", state: "ok", reason: "Working" },
    ]);
  });
});
