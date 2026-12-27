/** The music pages' channel: who may play, what a page may say, and the worst a false one can do. */
import { MUSIC_CLOSE, PROTOCOL_VERSION } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { PlaybackClient } from "../music/index.js";
import { PAGE_CLOSE } from "../overlay-server/index.js";
import { silentLogger } from "../ports/index.js";
import { createMusicChannel } from "./channel.js";

function setup() {
  let now = 1_000_000;
  const attached: { client: PlaybackClient; reports: unknown[]; here: boolean }[] = [];
  const timers: (() => void)[] = [];
  const web = { joined: [] as string[], said: [] as unknown[], left: 0 };
  const channel = createMusicChannel({
    player: {
      attachClient(client) {
        const entry = { client, reports: [] as unknown[], here: true };
        attached.push(entry);
        client.send({ type: "role", leader: true });
        return { report: (r) => void entry.reports.push(r), detach: () => void (entry.here = false) };
      },
    },
    listenKey: "right",
    clock: { now: () => new Date(now) },
    logger: silentLogger,
    schedule: (run) => {
      timers.push(run);
      return () => undefined;
    },
    onChange: () => undefined,
    joinWebSound: (kind, send) => {
      web.joined.push(kind);
      send({ kind: "live-end" });
      return { say: (message) => void web.said.push(message), leave: () => void web.left++ };
    },
  });
  const join = (obs: boolean) => {
    const sent: { kind: string; id?: string; command?: { type: string } }[] = [];
    let closed: number | null = null;
    const handle = channel.attach(
      {
        send: (text) => void sent.push(JSON.parse(text) as { kind: string }),
        bufferedAmount: 0,
        ping: () => undefined,
        close: (code) => void (closed = code),
        terminate: () => void (closed = 0),
      },
      { obs },
    );
    const say = (message: unknown): void => handle.message(typeof message === "string" ? message : JSON.stringify(message));
    const ready = (page: string, more: object = {}): void =>
      say({ kind: "ready", protocolVersion: PROTOCOL_VERSION, client: "stream", page: `the-page-called-${page}`, ...more });
    return { sent, say, ready, handle, closed: () => closed };
  };
  return { channel, attached, timers, web, join, pass: (ms: number) => void (now += ms) };
}

describe("the music channel", () => {
  it("makes a page a player's client once it has said who it is, and passes its reports on", () => {
    const { attached, join, channel } = setup();
    const page = join(true);
    expect(page.sent).toEqual([{ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: null }]);
    page.ready("one");
    expect(attached[0]!.client).toMatchObject({ id: "obs-music", kind: "stream" });
    expect(page.sent.at(-2)).toEqual({ kind: "command", command: { type: "role", leader: true } });
    page.say({ kind: "report", report: { type: "ended", seq: 4 } });
    expect(attached[0]!.reports).toEqual([{ type: "ended", seq: 4 }]);
    page.handle.closed();
    expect([attached[0]!.here, channel.connected("stream")]).toEqual([false, false]);
  });

  it("gives a page with a place the web player's sound, passes on what it says about it, and takes it out when it goes", () => {
    const { web, join } = setup();
    const page = join(true);
    expect(web.joined).toEqual([]);
    page.ready("one");
    expect(web.joined).toEqual(["stream"]);
    expect(page.sent.at(-1)).toEqual({ kind: "live-end" });
    const state = { kind: "live-state", key: "0f8fad5b-d9cb-469f-a165-70867728950e", state: "connected" };
    page.say(state);
    expect(web.said).toEqual([state]);
    page.handle.closed();
    expect(web.left).toBe(1);
  });

  it("tells the page playing in OBS where its sound goes, at once and at each change, and no other page (decision 81)", () => {
    const { channel, join } = setup();
    const link = { url: "ws://127.0.0.1:1/sound/in/music?key=k" };
    const mixer = (page: ReturnType<typeof join>) => page.sent.splice(0).filter((m) => m.kind === "mixer");
    channel.mixer(null);
    const listen = join(false);
    listen.ready("listen", { client: "listen", key: "right" });
    const page = join(true);
    page.ready("one");
    // Said even when there is none: a page back after a crash may still have the last one.
    expect(mixer(page)).toEqual([{ kind: "mixer", link: null }]);
    channel.mixer(link);
    channel.mixer({ ...link });
    expect(mixer(page)).toEqual([{ kind: "mixer", link }]);
    const newer = join(true);
    newer.ready("two");
    expect(mixer(newer)).toEqual([{ kind: "mixer", link }]);
    channel.mixer(null);
    expect([mixer(newer), mixer(page), mixer(listen)]).toEqual([[{ kind: "mixer", link: null }], [], []]);
    newer.handle.closed();
    channel.mixer(link);
    const browser = join(false);
    browser.ready("three");
    expect(browser.closed()).toBeNull();
    expect(mixer(browser)).toEqual([]);
  });

  it("closes a page that says anything else, too much or too often, and nothing it said is passed on", () => {
    const { attached, join } = setup();
    const before = join(true);
    before.say({ kind: "report", report: { type: "ended", seq: 1 } });
    expect(before.closed()).toBe(PAGE_CLOSE.violation);
    for (const bad of [
      "not json",
      "x".repeat(3000),
      { kind: "command", command: { type: "pause" } },
      { kind: "report", report: { type: "ended", seq: 1, file: "C:\\secret" } },
      { kind: "output", name: "Speakers", fallback: false },
    ]) {
      const page = join(true);
      page.ready(`number-${JSON.stringify(bad).length}`);
      expect(page.closed()).toBeNull();
      page.say(bad);
      expect(page.closed(), JSON.stringify(bad).slice(0, 60)).toBe(PAGE_CLOSE.violation);
    }
    expect(attached.flatMap((a) => a.reports)).toEqual([]);
    const flood = join(true);
    flood.ready("flood");
    for (let i = 0; i < 60; i++) flood.say({ kind: "report", report: { type: "position", seq: 1, positionSec: i } });
    expect(flood.closed()).toBe(PAGE_CLOSE.violation);
  });

  it("gives the Listen player's place only to the page with this run's key", () => {
    const { attached, join, channel } = setup();
    const without = join(false);
    without.ready("a", { client: "listen" });
    const wrong = join(false);
    wrong.ready("b", { client: "listen", key: "wrong" });
    expect([without.closed(), wrong.closed(), attached.length]).toEqual([PAGE_CLOSE.violation, PAGE_CLOSE.violation, 0]);
    const own = join(false);
    channel.setOutput({ id: "x", name: "Headphones" });
    own.ready("c", { client: "listen", key: "right" });
    expect(own.sent.at(-1)).toEqual({ kind: "output", device: { id: "x", name: "Headphones" } });
    own.say({ kind: "output", name: "Headphones", fallback: false });
    expect(channel.output()).toEqual({ name: "Headphones", fallback: false });
  });

  it("never has two pages playing: OBS's is not pushed out by a browser, a newer one in OBS takes over, and the old one waits its turn", () => {
    const { attached, join } = setup();
    const first = join(true);
    first.ready("first");
    const browser = join(false);
    browser.ready("browser");
    expect([browser.closed(), first.closed()]).toEqual([MUSIC_CLOSE.taken, null]);
    const second = join(true);
    second.ready("second");
    expect([first.closed(), second.closed()]).toEqual([MUSIC_CLOSE.replaced, null]);
    const waiting = join(true);
    waiting.ready("first", { standBy: true });
    expect(waiting.closed()).toBe(MUSIC_CLOSE.taken);
    // The same page back after a break takes its own place, whether or not its old connection is known to be gone.
    const back = join(true);
    back.ready("second", { standBy: true });
    expect(back.closed()).toBeNull();
    expect(attached.filter((a) => a.here)).toHaveLength(1);
  });

  it("drops a page that never says who it is or stops answering, and a tone ends when its page goes", async () => {
    const { channel, join, pass } = setup();
    const silent = join(true);
    pass(11_000);
    channel.sweep();
    expect(silent.closed()).toBe(PAGE_CLOSE.violation);
    const page = join(true);
    page.ready("one");
    const tone = channel.tone("stream", 500);
    const asked = page.sent.at(-1)!;
    expect(asked.kind).toBe("tone");
    page.say({ kind: "tone", id: asked.id, ok: true });
    expect(await tone).toBe("played");
    const lost = channel.tone("stream", 500);
    channel.sweep();
    channel.sweep(); // no answer to the first
    expect(page.closed()).toBe(0);
    expect([await lost, await channel.tone("stream", 500)]).toEqual(["failed", "away"]);
  });
});
