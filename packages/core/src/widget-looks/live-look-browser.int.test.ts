/**
 * HTML of the streamer's own for what was never theirs to change before decision 96, in a real Chromium with the checker
 * switched off: the image, the wheel, the emote wall, a sound's video, a name tag and a replay. Each draws from the copy of
 * its built-in HTML that a streamer starts with; pictures come in as bytes; and the frame a video goes in, which the overlay
 * page may reach into, runs nothing and asks for nothing but the media library, whatever its HTML holds.
 */
import { SOUNDS_FEED_EVENTS, REPLAY_FEED_EVENTS, WHEEL_TIMES, type LookType, type SoundsPlayPayload } from "@showsteward/protocol";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { until } from "../ports/testing.js";
import { builtInLook } from "./built-in.js";
import { chatServer, clip, HASH, png, type ChatPage, type ChatServer } from "./testing/chat-page.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";

let server: ChatServer;
let c: ChatPage;
const CLIP = "replay-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11";
const VIDEO = "a1b2c3d4e5f6a7b8";

beforeAll(async () => {
  server = await chatServer();
  await server.keep("logo.png", png(40), "image/png");
  const video = await clip(server.browser);
  for (const id of [CLIP, VIDEO]) await server.keep(id, video, "video/webm");
}, 120_000);
afterAll(() => server?.stop());
beforeEach(async () => {
  await c?.page.context().close();
  server.pictures.clear();
  c = await server.open();
});

/** Another page, whose clock the test may stop. */
const withClock = async (): Promise<void> => {
  await c.page.context().close();
  c = await server.open({ clock: true });
};

const LOOK = { look: "mine", hash: HASH, at: 1, turn: 0 };
const WHOLE = { x: 0, y: 0, width: 1920, height: 1080 };
const give = (type: LookType, more = ""): void => {
  const { html, css } = builtInLook(type);
  server.give("mine", html + more, css, type);
};
const inLook = <T>(code: string): Promise<T> => c.frame("mine").evaluate<T>(code);
/** In the closed frame of a kind with a video in it, which has no scripts of its own to ask: read by the page that draws it. */
const inClosed = <T>(code: string): Promise<T> =>
  c.page.evaluate<T>(`(() => { const doc = document.querySelector("iframe.ss-look").contentDocument; return ${code}; })()`);
/** What a look's page asked for, not counting its own script. */
const ofFrames = () => c.asked.filter((r) => r.from.includes("/look/")).map((r) => new URL(r.url).pathname);
const stage = (props: Record<string, unknown>, live: Record<string, unknown> = {}) => ({
  id: "stage",
  type: "animation-stage",
  ...WHOLE,
  props,
  live,
  lookFrame: undefined,
});
const soundsBox = { id: "sounds", type: "sounds", x: 100, y: 100, width: 480, height: 302, props: {}, lookFrame: LOOK };
const sound: SoundsPlayPayload = {
  ...{ id: "v1", asset: VIDEO, kind: "video", startMs: 0, durationMs: 60_000, volume: 0, alert: null, name: "#bonk", by: "tin_can_tom", test: false },
};

describe("the streamer's own HTML for pictures, wheels, emotes and videos, in a real browser", () => {
  it("shows the image widget's own picture as bytes, with nothing asked for by the frame", async () => {
    give("image");
    c.show({ id: "logo", type: "image", width: 480, height: 320, props: { asset: "logo.png", label: "The town" }, lookFrame: LOOK });
    await c.until("shown", "mine");
    const picture = () => inLook("[...document.images].map((i) => [i.className, i.naturalWidth, new URL(i.src).protocol])");
    await until(async () => expect(await picture()).toEqual([["ss-picture", 40, "blob:"]]));
    expect(await inLook("document.body.textContent")).toContain("The town");
    expect(ofFrames()).toEqual(["/overlay/look.js"]);
  });

  it("turns the wheel on every frame and lands it with the choice under the pointer", async () => {
    give("wheel");
    const choices = ["Nether trip", "Hydrate", "Hard mode"].map((label) => ({ label, shares: 1 }));
    const spin = { id: "s", wheel: "What next", choices, landed: 2, spot: 0.5, turns: 5, by: null, test: false };
    const show = (live: Record<string, unknown>) => c.show({ id: "wheel", type: "wheel", ...WHOLE, props: {}, live, lookFrame: LOOK });
    await withClock();
    show({});
    await c.until("shown", "mine");
    show({ spin: { ...spin, startedAt: await c.hold() } });
    await c.pass(WHEEL_TIMES.inMs + 100);
    const turn = () => inLook<number>('Number(document.documentElement.style.getPropertyValue("--turn"))');
    const first = await turn();
    // A sixtieth of a second and a bit.
    await c.pass(20);
    expect(await turn()).toBeGreaterThan(first);
    expect(await inLook<string>("document.body.className")).toMatch(/spinning/);
    await c.pass(WHEEL_TIMES.spinMs - 200);
    expect(await inLook<string>("document.body.className")).toMatch(/spinning/);
    await c.pass(200);
    expect(await inLook<string>("document.body.className")).toMatch(/landed/);
    // 300 degrees from the top is the middle of the third of three.
    expect((360 - ((await turn()) % 360)) % 360).toBeCloseTo(300, 0);
    expect(await inLook("document.body.innerText")).toContain("Hard mode");
    // Its slice and its words.
    expect(await inLook("document.querySelectorAll('.won').length")).toBe(2);
  });
  it("tells the built-in wheel's turn to what turns and to nothing on it, so many choices cost no more on every frame", async () => {
    const choices = Array.from({ length: 50 }, (_, i) => ({ label: `Choice ${i}`, shares: 1 }));
    const spin = { id: "s", wheel: "What next", choices, landed: 2, spot: 0.5, turns: 5, by: null, test: false };
    await withClock();
    const startedAt = (await c.hold()) - WHEEL_TIMES.inMs - 500;
    c.show({ id: "wheel", type: "wheel", ...WHOLE, props: {}, live: { spin: { ...spin, startedAt } }, lookFrame: undefined });
    const read = <T>(code: string): Promise<T> =>
      c.page.evaluate<T>(`(() => {
        const wheel = document.querySelector('[data-type="wheel"] .ss-drawn')?.shadowRoot.querySelector(".wheel");
        const turn = (el) => getComputedStyle(el).getPropertyValue("--turn");
        return wheel && ${code};
      })()`);
    const turn = () => read<number | null>("Number(turn(wheel))");
    await c.sees(async () => expect(await turn()).toBeGreaterThan(0));
    const first = (await turn())!;
    await c.pass(20);
    expect(await turn()).toBeGreaterThan(first);
    expect(await read("getComputedStyle(wheel).transform")).toMatch(/^matrix/);
    expect(await read("[wheel.children.length, [...wheel.children].filter((el) => turn(el) !== '').length]")).toEqual([100, 0]);
  });

  it("floats each emote once with its picture as bytes, and writes one that can't be had as its name", async () => {
    give("emote-wall");
    server.pictures.set("e.25", png(56));
    await withClock();
    c.show({ id: "wall", type: "emote-wall", ...WHOLE, props: { combo: false, speed: "slow" }, lookFrame: LOOK });
    const says = (id: string, emote: string, text: string) =>
      c.emit("overlay.chat.message", { id, userId: id, name: id, badges: [], action: false, fragments: [{ emote, text }] });
    await c.until("shown", "mine");
    // None of them is up and away before it has been looked at.
    await c.hold();
    says("1", "25", "Kappa");
    says("2", "99", "GoneNow");
    await until(async () =>
      expect(await inLook("[...document.querySelectorAll('.emote > *')].map((e) => [e.localName, e.className, e.textContent])")).toEqual([
        ["img", "ss-picture", ""],
        ["span", "ss-picture ss-tile", "GoneNow"],
      ]),
    );
    // One that is on its way isn't drawn again when another comes.
    await inLook("(document.querySelector('.emote').mine = true)");
    says("3", "25", "Kappa");
    await c.sees(async () => expect(await inLook("document.querySelectorAll('.emote').length")).toBe(3), 1_000);
    expect(await inLook("document.querySelector('.emote').mine")).toBe(true);
    expect(ofFrames()).toEqual(["/overlay/look.js"]);
  });

  it("names who set an animation off, as words", async () => {
    give("name-tag");
    c.show([stage({ lane: "effects", tagSample: { id: "a", kind: "command", name: "<b>tom</b>", what: "!hype" } }, { tagLook: LOOK })]);
    await until(async () => expect(await c.page.locator("iframe.ss-look.is-shown").count()).toBe(1));
    await until(async () => expect(await inLook("document.body.innerText")).toMatch(/<b>tom<\/b>\s+used\s+!hype/i));
  });

  it("plays a sound's one video where the HTML says, in a frame that may run nothing", async () => {
    give("sounds");
    await withClock();
    c.show([stage({ lane: "alerts", plays: "sounds" }), soundsBox]);
    await c.until("shown", "mine");
    await c.hold();
    c.emit(SOUNDS_FEED_EVENTS.play, { ...sound, durationMs: 1_200 });
    const video = () => inClosed<unknown>("[...doc.querySelectorAll('video')].map((v) => [v.className, v.currentTime > 0, v.paused])");
    await until(async () => expect(await video()).toEqual([["ss-video", true, false]]));
    expect(await inClosed("doc.defaultView.frameElement.getAttribute('sandbox')")).toBe("allow-same-origin");
    expect(await inClosed("doc.body.innerText")).toMatch(/#bonk/);
    // One element: the theme's own HTML under it hasn't another.
    expect(await c.page.evaluate("[...document.querySelectorAll('.ss-drawn')].flatMap((d) => [...d.shadowRoot.querySelectorAll('video')]).length")).toBe(0);
    await c.sees(async () => expect(await video()).toEqual([]), 2_000);
  });

  it("plays a replay in it the same way, over the whole stream", async () => {
    give("replay");
    c.show([stage({ lane: "effects" }, { replayLook: LOOK })]);
    // It is ready before there is one to show.
    await until(async () =>
      expect(await c.page.evaluate("document.querySelector('iframe.ss-look')?.contentDocument?.body?.childElementCount ?? 0")).not.toBe(0),
    );
    c.emit(REPLAY_FEED_EVENTS.play, { id: "r", asset: CLIP, durationMs: 60_000, sound: false, test: false });
    await until(async () =>
      expect(await inClosed("[...doc.querySelectorAll('video')].map((v) => [v.className, v.currentTime > 0, v.muted])")).toEqual([["ss-video", true, true]]),
    );
    await until(async () => expect(await inClosed<string>("doc.body.className")).toMatch(/on-show/));
    c.emit(REPLAY_FEED_EVENTS.stop, { id: "r" });
    await until(async () => expect(await inClosed("doc.querySelectorAll('video').length")).toBe(0));
  });

  it("holds each hostile look round a video: nothing in it runs, and nothing is asked of anybody", async () => {
    for (const [i, { html = "", css = "" }] of HOSTILE_LOOKS.entries()) server.give(`h${i}`, `<div>{video}</div>${html}`, css, "sounds");
    const ids = [...HOSTILE_LOOKS.keys()];
    const ran = () =>
      c.page.evaluate<boolean[]>(`["__ran" in window, ...[...document.querySelectorAll("iframe.ss-look")].map((f) => "__ran" in f.contentWindow)]`);
    for (let i = 0; i < ids.length; i += 8) {
      const some = ids.slice(i, i + 8);
      c.show([
        stage({ lane: "alerts", plays: "sounds" }),
        ...some.map((n) => ({ ...soundsBox, id: `sounds-${n}`, props: { sample: { name: "#a", by: "b" } }, lookFrame: { ...LOOK, look: `h${n}` } })),
      ]);
      for (const n of some) await c.until("shown", `h${n}`);
      expect(await ran(), some.map((n) => HOSTILE_LOOKS[n]!.name).join()).not.toContain(true);
    }
    // The overlay's own page asks for itself, the looks and the previews' picture, and nothing asks for more.
    const away = c.asked.map((r) => r.url).filter((url) => !url.startsWith(`http://127.0.0.1:${c.port}/`));
    expect(away).toEqual([]);
  }, 60_000);
});
