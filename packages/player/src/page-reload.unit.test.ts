import { PROTOCOL_VERSION } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { buildReloadTarget, createPageReloader, PAGE_RELOAD } from "./page-reload.js";
import { createPlayer } from "./player.js";
import { fakeFrames, fakeSockets, fakeSurface, fakeTimers } from "./testing/fakes.js";

const PAGE = "http://127.0.0.1:8317/overlay/?view=alerts";

/** An overlay page built as `ownBuild`, connected through the feed, that reloads through `reloads`. */
function page(ownBuild: string | null, href = PAGE) {
  const timers = fakeTimers();
  const sockets = fakeSockets();
  const reloads: string[] = [];
  let busy = false;
  let reloader: ReturnType<typeof createPageReloader> | null = null;
  const player = createPlayer({
    timers,
    frames: fakeFrames(),
    surface: fakeSurface(),
    stage: { show: () => {} },
    feed: { url: "ws://127.0.0.1:8317/feed", overlay: "overlay", openSocket: sockets.open, onPageBuild: (build) => reloader?.serverBuild(build) },
  });
  reloader = createPageReloader({ ownBuild, href: () => href, reload: (to) => reloads.push(to), busy: () => busy, timers });
  /** The Core greets the page (on connect, and again on every reconnect). */
  const hello = (pageBuild?: string) => sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION, ...(pageBuild ? { pageBuild } : {}) });
  const reconnect = (pageBuild?: string) => {
    sockets.last().drop();
    timers.advance(500);
    hello(pageBuild);
  };
  return { timers, reloads, hello, reconnect, player, reloader, setBusy: (b: boolean) => (busy = b) };
}

describe("overlay page reloads itself when the Core serves a newer page build", () => {
  it("does nothing for the same build, no build from the Core, or a page without a build of its own", () => {
    const same = page("aaaa1111");
    same.hello("aaaa1111");
    same.reconnect("aaaa1111");
    // An older Core names no build.
    same.reconnect();
    const unbuilt = page(null);
    unbuilt.hello("bbbb2222");
    same.timers.advance(PAGE_RELOAD.maxWaitMs * 2);
    unbuilt.timers.advance(PAGE_RELOAD.maxWaitMs * 2);
    expect([...same.reloads, ...unbuilt.reloads]).toEqual([]);
    expect(same.reloader.waiting()).toBe(false);
  });

  it("reloads once for a new build, when nothing is on show; repeated hellos while it waits change nothing", () => {
    const p = page("aaaa1111");
    p.setBusy(true); // an alert is playing
    p.hello("bbbb2222");
    expect(p.reloads).toEqual([]);
    expect(p.reloader.waiting()).toBe(true);
    p.reconnect("bbbb2222");
    p.timers.advance(PAGE_RELOAD.checkEveryMs * 3);
    expect(p.reloads).toEqual([]);
    p.setBusy(false);
    p.timers.advance(PAGE_RELOAD.checkEveryMs);
    // To the same address, marked with the build, which also gets past a cached copy.
    expect(p.reloads).toEqual([`${PAGE}&build=bbbb2222`]);
    p.reconnect("bbbb2222");
    p.timers.advance(PAGE_RELOAD.maxWaitMs);
    expect(p.reloads).toHaveLength(1);

    // Idle from the start: at once. Busy for ever (a held lower third): at the cap, not never.
    const idle = page("aaaa1111");
    idle.hello("bbbb2222");
    expect(idle.reloads).toHaveLength(1);
    const held = page("aaaa1111");
    held.setBusy(true);
    held.hello("bbbb2222");
    const capAt = held.timers.now() + PAGE_RELOAD.maxWaitMs;
    held.timers.advance(PAGE_RELOAD.maxWaitMs / 2);
    held.reconnect("bbbb2222"); // the Core restarting again does not restart the wait
    held.timers.advance(capAt - 1 - held.timers.now());
    expect(held.reloads).toEqual([]);
    held.timers.advance(PAGE_RELOAD.checkEveryMs);
    expect(held.reloads).toHaveLength(1);
  });

  it("never loops: a page that already reloaded for a build stays put if it is still different, and a cancelled wait ends", () => {
    // After the reload the page is still old (something outside the page is stale): no second reload.
    const after = page("aaaa1111", `${PAGE}&build=bbbb2222`);
    after.hello("bbbb2222");
    after.reconnect("bbbb2222");
    after.timers.advance(PAGE_RELOAD.maxWaitMs * 2);
    expect(after.reloads).toEqual([]);
    // A later build is a new reason, once.
    after.reconnect("cccc3333");
    expect(after.reloads).toEqual([`${PAGE}&build=cccc3333`]);
    expect(buildReloadTarget(after.reloads[0]!, "cccc3333")).toBeNull();

    // The Core goes back to this page's own build while it waits: the wait is called off.
    const back = page("aaaa1111");
    back.setBusy(true);
    back.hello("bbbb2222");
    back.reconnect("aaaa1111");
    back.timers.advance(PAGE_RELOAD.maxWaitMs * 2);
    expect(back.reloads).toEqual([]);
  });
});
