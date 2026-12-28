import { describe, expect, it } from "vitest";
import type { UpdateState } from "../bridge/api.js";
import { createUpdateController, LOOK_ON_OPEN_MS, LOOK_WHILE_RUNNING_MS, type UpdaterCheck, type UpdaterPort, type UpdatePrefs } from "./controller.js";
import { InstallerRefused } from "./installer-version.js";
import { decideFeed, isDeveloperIdSigned, isUsableFeedUrl, namesPublisher, updaterChannel, type FeedDecision, type FeedFacts } from "./policy.js";
import { stopCoreAndWait } from "./stop-core.js";

const installed: FeedFacts = { overrideUrl: undefined, builtInFeed: true, publisherNamed: true, packaged: true, platform: "win32", macSigned: false };
const source: FeedFacts = { ...installed, packaged: false, builtInFeed: false, publisherNamed: false };

describe("update feed", () => {
  it("uses the built-in feed, lets SHOWSTEWARD_UPDATE_URL replace it only when run from source, and is off without one", () => {
    expect(decideFeed(installed)).toEqual({ enabled: true, url: null, installs: true });
    expect(decideFeed({ ...installed, overrideUrl: "http://127.0.0.1:8123/feed" })).toEqual({ enabled: true, url: null, installs: true });
    expect(decideFeed({ ...installed, builtInFeed: false, overrideUrl: "http://127.0.0.1:8123/" })).toEqual({ enabled: false, reason: "no-feed" });
    expect(decideFeed(source)).toEqual({ enabled: false, reason: "development" });
    expect(decideFeed({ ...source, overrideUrl: "http://127.0.0.1:8123/feed" })).toEqual({ enabled: true, url: "http://127.0.0.1:8123/feed/", installs: true });
    expect(decideFeed({ ...source, overrideUrl: "https://example.com/?token=abc" })).toEqual({ enabled: false, reason: "bad-feed" });
  });

  it("installs nothing in a Windows copy whose settings name no publisher, as the updater then checks no signature", () => {
    expect(decideFeed({ ...installed, publisherNamed: false })).toEqual({ enabled: true, url: null, installs: false });
    const feed = "provider: generic\nurl: https://dl.showsteward.com\nupdaterCacheDirName: showsteward-updater\n";
    expect(namesPublisher(feed)).toBe(false);
    for (const none of [
      "publisherName:\n",
      "publisherName: []\n",
      "publisherName: ''\n",
      "publisherName: ~\n",
      "publisherName:\nurl: x\n",
      "# publisherName: X\n",
    ])
      expect(namesPublisher(feed + none), none).toBe(false);
    expect(namesPublisher(`${feed}publisherName:\n  - Cortex Mesh Limited\n`)).toBe(true);
    expect(namesPublisher(`publisherName: Cortex Mesh Limited\r\n${feed}`)).toBe(true);
  });

  it("reports an unsigned Mac build as unable to update, and accepts only a Developer ID signature", () => {
    const mac = { ...installed, platform: "darwin" as const };
    expect(decideFeed(mac)).toEqual({ enabled: false, reason: "unsigned-mac" });
    expect(decideFeed({ ...mac, overrideUrl: "http://127.0.0.1:1/" })).toEqual({ enabled: false, reason: "unsigned-mac" });
    expect(decideFeed({ ...mac, macSigned: true, publisherNamed: false })).toEqual({ enabled: true, url: null, installs: true });

    expect(isDeveloperIdSigned("Identifier=com.showsteward.app\nAuthority=Developer ID Application: Example Ltd (ABCDE12345)\nAuthority=Apple Root CA")).toBe(
      true,
    );
    expect(isDeveloperIdSigned("Identifier=com.showsteward.app\nSignature=adhoc\nTeamIdentifier=not set")).toBe(false);
    expect(isDeveloperIdSigned("ShowSteward.app: code object is not signed at all")).toBe(false);
  });

  it("never takes a feed address that carries a secret or leaves the computer unencrypted", () => {
    expect(isUsableFeedUrl("https://downloads.example.com/showsteward/")).toBe(true);
    for (const bad of [
      "http://example.com/feed/",
      "https://user:pass@example.com/",
      "https://example.com/feed?access_token=x",
      "file:///C:/feed/",
      "ftp://example.com/",
      "not a url",
    ]) {
      expect(isUsableFeedUrl(bad), bad).toBe(false);
    }
  });

  it("maps stable to the latest files and beta to the beta files with pre-releases", () => {
    expect(updaterChannel("stable")).toEqual({ channel: "latest", allowPrerelease: false });
    expect(updaterChannel("beta")).toEqual({ channel: "beta", allowPrerelease: true });
  });
});

/** A fake updater and Core that record every step in one log, so the order can be checked. */
function setup(
  options: {
    feed?: FeedDecision;
    prefs?: Partial<UpdatePrefs>;
    check?: () => Promise<UpdaterCheck>;
    download?: (signal: AbortSignal | undefined) => Promise<void>;
    installFails?: boolean;
    stopFails?: boolean;
    settle?: () => Promise<boolean>;
  } = {},
) {
  const log: string[] = [];
  const states: UpdateState["kind"][] = [];
  const clock = { now: 1_000 };
  const updater: UpdaterPort = {
    configure: ({ url, channel }) => log.push(`configure ${url ?? "built-in"} ${channel}`),
    check: () => {
      log.push("check");
      return options.check ? options.check() : Promise.resolve({ available: true, version: "1.1.0" });
    },
    download: (onProgress, signal) => {
      log.push("download");
      onProgress(42.4);
      return options.download ? options.download(signal) : Promise.resolve();
    },
    install: (how) => {
      log.push(how?.restart === false ? "install, no restart" : "install");
      return options.installFails ? Promise.reject(new Error("installer missing")) : new Promise<void>(() => undefined);
    },
  };
  const controller = createUpdateController({
    feed: options.feed ?? { enabled: true, url: null, installs: true },
    updater,
    currentVersion: "1.0.0",
    prefs: { channel: "stable", checkAutomatically: true, ...options.prefs },
    now: () => clock.now,
    log: () => undefined,
    settle: options.settle ?? (() => Promise.resolve(true)),
    core: {
      stop: () => {
        log.push("stop core");
        return options.stopFails ? Promise.reject(new Error("still running")) : Promise.resolve();
      },
      start: () => {
        log.push("start core");
        return Promise.resolve();
      },
    },
  });
  controller.onChange(({ state }) => states.push(state.kind));
  return { controller, log, states, clock };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("update flow", () => {
  it("checks when a window opens, downloads what it finds, and waits for the user to install", async () => {
    const { controller, log, states } = setup();
    controller.look("window-opened");
    await settle();
    expect(states).toEqual(["checking", "downloading", "downloading", "ready"]);
    expect(controller.snapshot()).toEqual({ current: "1.0.0", channel: "stable", state: { kind: "ready", version: "1.1.0" }, live: false, deferred: false });
    expect(log).toEqual(["configure built-in latest", "check", "download"]); // nothing installed by itself

    const upToDate = setup({ check: () => Promise.resolve({ available: false, version: "1.0.0" }) });
    await upToDate.controller.check();
    expect(upToDate.controller.snapshot().state).toEqual({ kind: "up-to-date", checkedAt: 1_000 });
  });

  it("in an unsigned copy says a newer version is out, and downloads and installs nothing", async () => {
    const { controller, log } = setup({ feed: { enabled: true, url: null, installs: false } });
    controller.look("window-opened");
    await settle();
    expect(controller.snapshot()).toMatchObject({ state: { kind: "out", version: "1.1.0" }, tellsOnly: true });
    controller.later();
    await controller.install();
    await controller.resume();
    await expect(controller.installOnQuit()).resolves.toBe(false);
    expect(log).toEqual(["configure built-in latest", "check"]);
  });

  it("offers nothing when the file isn't the version promised, and says it was refused", async () => {
    const { controller, log } = setup({ download: () => Promise.reject(new InstallerRefused("promised 1.1.0 and sent 0.9.0")) });
    await controller.check();
    expect(controller.snapshot().state).toEqual({ kind: "error", during: "verify", at: 1_000 });
    await controller.install();
    expect(log).toEqual(["configure built-in latest", "check", "download"]);
  });

  it("does nothing when switched off, and checks by hand only when automatic checks are off", async () => {
    const off = setup({ feed: { enabled: false, reason: "unsigned-mac" } });
    off.controller.look("window-opened");
    await off.controller.check();
    expect(off.log).toEqual([]);
    expect(off.controller.snapshot().state).toEqual({ kind: "off", reason: "unsigned-mac" });

    const manual = setup({ prefs: { checkAutomatically: false } });
    manual.controller.look("window-opened");
    manual.controller.look("running");
    await settle();
    expect(manual.log).toEqual([]);
    await manual.controller.check();
    expect(manual.controller.snapshot().state.kind).toBe("ready");
  });

  it("looks again when a window opens some hours later, once a day while running, and sooner after a look that failed", async () => {
    let fails = false;
    const { controller, log, clock } = setup({
      check: () => (fails ? Promise.reject(new Error("offline")) : Promise.resolve({ available: false, version: "1.0.0" })),
    });
    const looks = async (when: "window-opened" | "running"): Promise<boolean> => {
      const before = log.length;
      controller.look(when);
      await settle();
      return log.length > before;
    };
    expect(await looks("window-opened")).toBe(true);
    expect(await looks("window-opened")).toBe(false); // the Studio, a moment later
    clock.now += LOOK_ON_OPEN_MS;
    expect(await looks("running")).toBe(false);
    fails = true;
    expect(await looks("window-opened")).toBe(true);
    expect(await looks("running")).toBe(false);
    expect(await looks("window-opened")).toBe(true);
    clock.now += LOOK_WHILE_RUNNING_MS;
    fails = false;
    expect(await looks("running")).toBe(true);
    expect(await looks("window-opened")).toBe(false);
  });

  it("checks the beta files after a switch to beta", async () => {
    const { controller, log } = setup({ check: () => Promise.resolve({ available: false, version: "1.0.0" }) });
    await controller.check();
    controller.setPrefs({ channel: "beta", checkAutomatically: true });
    await settle();
    expect(log.filter((line) => line.startsWith("configure"))).toEqual(["configure built-in latest", "configure built-in beta"]);
    expect(controller.snapshot().channel).toBe("beta");
  });

  it("stops the Core before installing, and starts it again if the install fails", async () => {
    const ok = setup();
    await ok.controller.check();
    void ok.controller.install();
    await settle();
    expect(ok.log.slice(-2)).toEqual(["stop core", "install"]);
    expect(ok.controller.installing).toBe(true);

    const failed = setup({ installFails: true });
    await failed.controller.check();
    await failed.controller.install();
    expect(failed.log.slice(-3)).toEqual(["stop core", "install", "start core"]);
    expect(failed.controller.snapshot().state).toEqual({ kind: "error", during: "install", at: 1_000 });

    // The Core would not stop in time: nothing is installed. It was told to go and still may, so it is started all the same.
    const stuck = setup({ stopFails: true });
    await stuck.controller.check();
    await stuck.controller.install();
    expect(stuck.log.slice(-2)).toEqual(["stop core", "start core"]);
    expect(stuck.controller.installing).toBe(false);
    expect(stuck.controller.snapshot().state.kind).toBe("error");
  });

  it("stops nothing while work is unsaved, nor when the streamer keeps editing or goes live over the question", async () => {
    let answer = (_ok: boolean): void => undefined;
    const { controller, log } = setup({ settle: () => new Promise((resolve) => (answer = resolve)) });
    await controller.check();
    const before = log.length;

    const kept = controller.install();
    answer(false);
    await kept;
    expect(controller.snapshot().state.kind).toBe("ready");

    const wentLive = controller.install();
    controller.setLive(true);
    answer(true);
    await wentLive;
    expect(controller.snapshot().state.kind).toBe("ready");
    expect(log.slice(before)).toEqual([]);

    controller.setLive(false);
    void controller.install();
    await settle();
    expect(log.slice(before)).toEqual([]);
    answer(true);
    await settle();
    expect(log.slice(before)).toEqual(["stop core", "install"]);
  });
});

describe("X-09: pausing, live and quitting", () => {
  it("pauses a download where it is and carries on from there", async () => {
    // The first download waits until it is stopped; the second finishes.
    let calls = 0;
    const { controller } = setup({
      download: (signal) =>
        ++calls === 1 ? new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(new Error("cancelled")))) : Promise.resolve(),
    });
    void controller.check();
    await settle();
    expect(controller.snapshot().state).toEqual({ kind: "downloading", version: "1.1.0", percent: 42 });
    controller.pause();
    await settle();
    expect(controller.snapshot().state).toEqual({ kind: "paused", version: "1.1.0", percent: 42 });
    await controller.check(); // busy while paused: no new check
    expect(controller.snapshot().state.kind).toBe("paused");
    await controller.resume();
    expect(controller.snapshot().state).toEqual({ kind: "ready", version: "1.1.0" });
  });

  it("never restarts to update while live, and installs on quitting only when that was chosen, without opening again", async () => {
    const { controller, log } = setup();
    await controller.check();
    controller.setLive(true);
    expect(controller.snapshot()).toMatchObject({ live: true, state: { kind: "ready" } });
    await controller.install();
    expect(log).not.toContain("stop core");
    expect(controller.snapshot().state.kind).toBe("ready");

    // Nothing chosen: quitting only quits.
    controller.setLive(false);
    expect(controller.waitingForQuit).toBe(false);
    await expect(controller.installOnQuit()).resolves.toBe(false);
    expect(log).not.toContain("stop core");

    controller.later();
    expect(controller.snapshot().deferred).toBe(true);
    expect(controller.waitingForQuit).toBe(true);
    controller.setLive(true);
    await expect(controller.installOnQuit()).resolves.toBe(false);
    controller.setLive(false);
    void controller.installOnQuit();
    await settle();
    expect(log.slice(-2)).toEqual(["stop core", "install, no restart"]);

    const nothing = setup({ check: () => Promise.resolve({ available: false, version: "1.0.0" }) });
    await nothing.controller.check();
    await expect(nothing.controller.installOnQuit()).resolves.toBe(false);
  });

  it("asks again after an install that failed: the choice was for that try", async () => {
    const { controller } = setup({ installFails: true });
    await controller.check();
    controller.later();
    await expect(controller.installOnQuit()).resolves.toBe(false);
    await controller.check();
    expect(controller.snapshot()).toMatchObject({ state: { kind: "ready" }, deferred: false });
  });
});

describe("stopping the Core for an install", () => {
  /** How long it waits for a Core whose process has exited and whose endpoint has closed at these ticks. */
  const ticksUntilGone = async (pid: number | null, exited: number, closed: number): Promise<number> => {
    let tick = 0;
    const steps: string[] = [];
    await stopCoreAndWait({
      readPid: () => Promise.resolve(pid),
      requestQuit: () => {
        steps.push("quit");
        return Promise.reject(new Error("connection closed")); // the Core may drop the line as it goes
      },
      isAlive: () => tick < exited,
      isListening: () => Promise.resolve(tick < closed),
      sleep: () => {
        tick += 1;
        return Promise.resolve();
      },
    });
    expect(steps).toEqual(["quit"]);
    return tick;
  };

  it("asks it to quit and waits until its process has exited and its endpoint is closed", async () => {
    expect(await ticksUntilGone(4242, 3, 2)).toBe(3);
    expect(await ticksUntilGone(4242, 2, 3)).toBe(3);
  });

  it("goes by the endpoint alone when the Core's process isn't known", async () => {
    expect(await ticksUntilGone(null, 5, 2)).toBe(2);
  });

  it("gives up when the Core does not exit in time", async () => {
    let time = 0;
    const waiting = stopCoreAndWait({
      readPid: () => Promise.resolve(4242),
      requestQuit: () => Promise.resolve(null),
      isAlive: () => true,
      isListening: () => Promise.resolve(false),
      timeoutMs: 1_000,
      now: () => time,
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
    });
    await expect(waiting).rejects.toThrow(/did not stop in time/);
  });
});
