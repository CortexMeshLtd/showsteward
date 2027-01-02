/** Whose media sessions are read, and what anyone sees of them (S-M10). The tray helper is faked. */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import type { AreaRef, Settings } from "../settings/index.js";
import type { TrayMediaRequest, TrayMediaSession } from "../tray/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createOtherApps, FIRST_LOOK_MS, LOOK_MS, SHOWSTEWARD_APP_ID, type OtherAppsDeps } from "./index.js";

const session = (app: string, title: string, playing = true): TrayMediaSession => ({
  id: `${app}#1`,
  app,
  name: app.replace(".exe", ""),
  playing,
  title,
  artist: "Band",
});

/** Settings in memory, for the one area this uses. */
function memory(): Settings {
  let value: unknown;
  const listeners = new Set<(v: unknown) => void>();
  return {
    get: (area: AreaRef<unknown>) => value ?? (area as { defaults: unknown }).defaults,
    set: (_area: AreaRef<unknown>, next: unknown) => {
      value = next;
      for (const listener of listeners) listener(next);
      return Promise.resolve();
    },
    subscribe: (_area: AreaRef<unknown>, listener: (v: unknown) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  } as unknown as Settings;
}

function setup(extra: Partial<OtherAppsDeps> = {}) {
  const time = createFakeTime();
  const asked: TrayMediaRequest[] = [];
  const keys: string[] = [];
  let say: (sessions: readonly TrayMediaSession[] | null) => void = () => {};
  let running = true;
  let ran = (): void => {};
  const apps = createOtherApps({
    settings: memory(),
    tray: {
      setMedia: (request) => void asked.push(request),
      mediaDo: (action, id) => void keys.push(`${action} ${id}`),
      onMedia: (listener) => {
        say = listener;
        return () => {};
      },
      running: () => running,
      onRunning: (listener) => void (ran = listener),
    },
    platform: "win32",
    schedule: time.schedule,
    logger: silentLogger,
    ...extra,
  });
  const stop = apps.start();
  const helper = (is: boolean): void => {
    running = is;
    ran();
  };
  return { time, apps, asked, keys, stop, helper, say: (...s: TrayMediaSession[]) => say(s), none: () => say(null) };
}
const spotify = { id: "Spotify.exe", name: "Spotify" };

describe("what another app is playing (S-M10)", () => {
  it("reads nothing while it is off, and only the followed apps while it is on", async () => {
    const h = setup();
    expect(h.asked).toEqual([]);
    await h.apps.set({ follow: [spotify] });
    expect(h.asked).toEqual([]);
    await h.apps.set({ on: true });
    expect(h.asked).toEqual([{ apps: ["Spotify.exe"], nameOthers: false }]);
    h.say(session("chrome.exe", "A private video"), session("Spotify.exe", "Elsewhere"));
    expect(h.apps.state()).toMatchObject({ available: true, found: [], now: { app: "Spotify", title: "Elsewhere", artist: "Band", playing: true } });
    expect(JSON.stringify(h.apps.state())).not.toContain("private");
    await h.apps.set({ on: false });
    expect(h.asked.at(-1)).toBeNull();
    // One already on its way when it was turned off.
    h.say(session("Spotify.exe", "Elsewhere"));
    expect(h.apps.state().now).toBeNull();
  });

  it("names the apps playing for Add an app, for half a minute, never ShowSteward itself or OBS", async () => {
    const h = setup();
    const looking = h.apps.look();
    expect(h.asked).toEqual([{ apps: [], nameOthers: true }]);
    h.say(session("chrome.exe", ""), session("vlc.exe", "", false), session(SHOWSTEWARD_APP_ID, ""), session("obs64.exe", ""));
    expect((await looking).found).toEqual([{ id: "chrome.exe", name: "chrome" }]);
    await h.time.advance(LOOK_MS);
    expect(h.asked.at(-1)).toBeNull();
    expect(h.apps.state().found).toEqual([]);

    // Nothing answers: it does not wait for ever.
    const again = h.apps.look();
    await h.time.advance(FIRST_LOOK_MS);
    expect((await again).found).toEqual([]);
    // Followed by hand or by an old file, ShowSteward's own still can't be.
    expect((await h.apps.set({ follow: [{ id: SHOWSTEWARD_APP_ID, name: "Me" }, spotify, spotify] })).follow).toEqual([spotify]);
  });

  it("asks nothing of a helper away from Windows, and says so where Windows doesn't offer it", async () => {
    const linux = setup({ platform: "linux" });
    await linux.apps.set({ on: true, follow: [spotify] });
    expect(linux.asked).toEqual([]);
    expect(setup({ platform: "darwin" }).apps.sessions.unavailable()).toBe("mac");
    const h = setup();
    h.none();
    expect(h.apps.state()).toMatchObject({ available: false, why: expect.stringContaining("Restart your computer") as string });
  });

  it("says why it can't on a Mac and on Linux", () => {
    expect(setup({ platform: "darwin" }).apps.state().why).toContain("macOS has no public way");
    expect(setup({ platform: "linux" }).apps.state().why).toContain("On Linux, ShowSteward doesn't ask");
  });

  it("says so while the tray icon isn't running, and carries on when it is back", async () => {
    const h = setup();
    const told: (string | null)[] = [];
    h.apps.subscribe(({ why }) => void told.push(why));
    await h.apps.set({ on: true, follow: [spotify] });
    h.helper(false);
    const why = "ShowSteward's tray icon reads this, and it isn't running. Quit ShowSteward and open it again.";
    expect(h.apps.state()).toMatchObject({ available: false, why, now: null });
    expect(h.apps.sessions.unavailable()).toBe("helper");
    h.helper(true);
    expect(h.apps.state()).toMatchObject({ available: true, why: null });
    expect(told.slice(-2)).toEqual([why, null]);
    // The tray asks a new helper itself (tray.ts).
    expect(h.asked).toEqual([{ apps: ["Spotify.exe"], nameOthers: false }]);
  });

  it("gives a part of ShowSteward its own sessions and sends keys to those alone", () => {
    const h = setup();
    const seen: string[][] = [];
    const stop = h.apps.sessions.watch({ apps: [SHOWSTEWARD_APP_ID] }, (s) => seen.push(s.map((x) => x.title)));
    expect(h.asked).toEqual([{ apps: [SHOWSTEWARD_APP_ID], nameOthers: false }]);
    h.say(session(SHOWSTEWARD_APP_ID, "Web track"), session("Spotify.exe", "Elsewhere"));
    h.say(session(SHOWSTEWARD_APP_ID, "Web track"), session("Spotify.exe", "Another"));
    expect(seen).toEqual([["Web track"]]);
    expect(h.apps.state().now).toBeNull(); // watched is not shown
    expect(h.apps.sessions.control(`${SHOWSTEWARD_APP_ID}#1`, "next")).toBe(true);
    expect(h.apps.sessions.control("Spotify.exe#1", "pause")).toBe(false);
    expect(h.keys).toEqual([`next ${SHOWSTEWARD_APP_ID}#1`]);
    stop();
    expect(h.asked.at(-1)).toBeNull();
    expect(h.apps.sessions.control(`${SHOWSTEWARD_APP_ID}#1`, "next")).toBe(false);
  });

  it("learns which program a followed app is, keeps it while the app is closed, and gives the mixer nothing while it is off (decision 84)", async () => {
    const h = setup();
    await h.apps.set({ on: true, follow: [spotify] });
    expect(h.apps.programs()).toEqual([]);
    h.say({ ...session("Spotify.exe", "Elsewhere"), exe: "spotify.exe" });
    expect(h.apps.programs()).toEqual([{ exe: "spotify.exe", name: "Spotify" }]);
    h.say();
    // The page sends its list back as it had it before that was known.
    await h.apps.set({ follow: [spotify, { id: "Music!App", name: "Music" }] });
    expect(h.apps.programs()).toEqual([{ exe: "spotify.exe", name: "Spotify" }]);
    // What isn't a program's name is left out, and the app is still followed.
    h.say({ ...session("Music!App", "Song"), exe: "C:\\Music.exe" });
    expect(h.apps.state().follow.map((app) => app.exe)).toEqual(["spotify.exe", undefined]);
    await h.apps.set({ on: false });
    expect(h.apps.programs()).toEqual([]);
  });

  it("tells a new watcher what is already known only after it can stop, so a watcher that watches again does not go round (MUS2-7)", async () => {
    const h = setup();
    void h.apps.look();
    h.say(session(SHOWSTEWARD_APP_ID, "Web track"));
    let heard = 0;
    let stop: (() => void) | null = null;
    // As the web player does: it watches whenever it is told something and is not watching yet.
    const changed = (): void => {
      stop ??= h.apps.sessions.watch({ apps: [SHOWSTEWARD_APP_ID] }, () => {
        heard++;
        changed();
      });
    };
    changed();
    expect(heard).toBe(0);
    await Promise.resolve();
    expect(heard).toBe(1);
    h.say(session(SHOWSTEWARD_APP_ID, "The next one"));
    expect(heard).toBe(2);

    // Stopped before it was told: it is not told.
    h.apps.sessions.watch({ apps: [SHOWSTEWARD_APP_ID] }, () => heard++)();
    await Promise.resolve();
    expect(heard).toBe(2);
  });
});
