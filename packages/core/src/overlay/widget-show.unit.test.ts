/** "Show or hide a widget" (decision record 48), with the real overlay module and settings on fake time. */
import { overlayParts, remoteActionLit, type PlayerState, type PlayerWidget, type RemoteActionCall, type RemoteStateView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createCounterPlacer } from "../counters/index.js";
import type { ActionContext } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { overlayLayoutArea, type OverlaySettings } from "./area.js";
import { createEmoteWallAction } from "./emote-wall.js";
import { createOverlay } from "./overlay.js";
import { createRemoteRunner, type RemoteRunnerDeps, type RunnerOverlay } from "../remote-actions/index.js";
import { createWidgetShowAction, widgetShowProblem } from "./widget-show.js";

const widget = (id: string, type: string, visible = true, props: Record<string, unknown> = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  layer: 1,
  visible,
  props,
});
const SCENES = [
  { name: "Game", uuid: "u-game" },
  { name: "BRB", uuid: "u-brb" },
];
const SAVED: OverlaySettings = {
  canvas: { width: 1920, height: 1080 },
  layouts: [
    {
      id: "main",
      name: "Game",
      widgets: [
        widget("alerts", "animation-stage", true, { lane: "alerts" }),
        widget("text", "text-label", false, { text: "Socials" }),
        widget("wall", "emote-wall", true, { on: false }),
        widget("deaths", "counter", false, { counter: "deaths", label: "Deaths" }),
      ],
    },
    { id: "brb", name: "Breaks", widgets: [widget("text", "text-label", true, { text: "Back soon" })] },
  ],
  defaultLayout: "main",
  scenes: [{ name: "BRB", uuid: "u-brb", layout: "brb" }],
  perLayout: false,
};

async function setup() {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [overlayLayoutArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  await settings.set(overlayLayoutArea, SAVED);
  const pages: PlayerState[] = [];
  /** What a sound does: what the page is told, the music, and how its turn ended. */
  const feed: string[] = [];
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: (name, state) => void (name === "overlay" && pages.push(state)),
    publishEvent: (event) => void feed.push(event.type),
    duck: () => void feed.push("duck"),
    restore: () => void feed.push("restore"),
    requestPlay: ({ lane }) =>
      Promise.resolve({
        ok: true,
        grant: {
          jobId: "j",
          lane,
          short: false,
          duck: true,
          together: true,
          bundle: null,
          signal: new AbortController().signal,
          release: (missed) => void feed.push(`released: ${missed ?? "played"}`),
        },
      }),
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  overlay.start();
  const action = createWidgetShowAction(overlay);
  const notes: string[] = [];
  const run = async (params: Record<string, unknown>, test = false) => {
    notes.length = 0;
    await action.run(action.parse(params), { signal: new AbortController().signal, test, note: (line: string) => void notes.push(line) } as ActionContext);
    return notes[0] ?? null;
  };
  /** A rule's "Play a sound on its own"; its note. */
  const play = async (): Promise<string | undefined> => {
    const said: string[] = [];
    const signal = new AbortController().signal;
    const ctx = {
      signal,
      runSignal: signal,
      test: false,
      rule: { id: "r", name: "Reward" },
      event: { type: "channel.reward" },
      variables: {},
      note: (n: string) => void said.push(n),
      sleepWith: () => Promise.resolve(true),
    };
    await overlay.soundAction.run(overlay.soundAction.parse({ sound: { source: "library", id: "soft-chime" } }), ctx as unknown as ActionContext);
    return said[0];
  };
  /** What the page was last sent, which must be what the overlay says it shows. */
  const onPage = (id: string): PlayerWidget | undefined => {
    const last = pages.at(-1)!;
    expect(last).toEqual(overlay.state());
    return last.layout.widgets.find((w) => w.id === id);
  };
  const saved = (layout: string, id: string) =>
    overlay
      .saved()
      .layouts.find((l) => l.id === layout)!
      .widgets.find((w) => w.id === id)!;
  return { time, overlay, action, run, play, feed, notes, pages, onPage, saved, scene: (i: number) => overlay.setScene(SCENES[i]!, SCENES) };
}

describe("a widget shown or hidden for good", () => {
  it("is saved, in every layout that has it or only in the one chosen", async () => {
    const { run, onPage, saved } = await setup();
    await run({ widget: "text", to: "on" });
    expect(onPage("text")?.visible).toBe(true);
    await run({ widget: "text", to: "off" });
    expect([saved("main", "text").visible, saved("brb", "text").visible]).toEqual([false, false]);
    await run({ widget: "text", layout: "brb", to: "on" });
    expect([saved("main", "text").visible, saved("brb", "text").visible]).toEqual([false, true]);
    expect(saved("brb", "text").props.text).toBe("Back soon");
  });

  it("goes the other way from the layout showing, the same way in all of them", async () => {
    const { run, saved, scene } = await setup();
    scene(1);
    await run({ widget: "text", to: "toggle" });
    expect([saved("main", "text").visible, saved("brb", "text").visible]).toEqual([false, false]);
    await run({ widget: "text", to: "toggle" });
    expect([saved("main", "text").visible, saved("brb", "text").visible]).toEqual([true, true]);
  });

  it("turns the emote wall on with it, which would otherwise draw nothing", async () => {
    const { run, saved } = await setup();
    await run({ widget: "wall", to: "toggle" });
    expect(saved("main", "wall")).toMatchObject({ visible: true, props: { on: true } });
  });

  it("says when there was nothing to do, and what is wrong when it has gone", async () => {
    const { run, action, pages } = await setup();
    const before = pages.length;
    expect(await run({ widget: "alerts", to: "on" })).toBe("It was already showing.");
    expect(pages.length).toBe(before);
    await expect(run({ widget: "gone", to: "on" })).rejects.toThrow("not in any layout any more");
    await expect(run({ widget: "alerts", layout: "brb", to: "on" })).rejects.toThrow("not in the Breaks layout any more");
    await expect(run({ widget: "alerts", layout: "old", to: "on" })).rejects.toThrow("has been deleted");
    expect(action.problem?.(action.parse({ widget: "gone" }))).toContain("Choose it again");
    expect(action.problem?.(action.parse({ widget: "text", layout: "brb" }))).toBeNull();
  });

  it("changes nothing in a test run", async () => {
    const { run, pages, saved, overlay } = await setup();
    const before = pages.length;
    expect(await run({ widget: "text", to: "on", forMs: 20_000 }, true)).toBe("Test run: would show it for 20 s");
    expect(await run({ widget: "*", to: "off" }, true)).toBe("Test run: would hide the overlay");
    expect(pages.length).toBe(before);
    expect(saved("main", "text").visible).toBe(false);
    expect(overlay.hidden()).toBe(false);
  });
});

describe("a widget shown or hidden for a while", () => {
  it("goes back by itself, and nothing is saved", async () => {
    const { run, onPage, saved, time } = await setup();
    await run({ widget: "text", to: "on", forMs: 20_000 });
    expect(onPage("text")?.visible).toBe(true);
    expect(saved("main", "text").visible).toBe(false);
    await time.advance(19_000);
    expect(onPage("text")?.visible).toBe(true);
    await time.advance(2_000);
    expect(onPage("text")?.visible).toBe(false);
  });

  it("starts its time again when asked again, and toggled it goes back early", async () => {
    const { run, onPage, time } = await setup();
    await run({ widget: "text", to: "on", forMs: 20_000 });
    await time.advance(15_000);
    await run({ widget: "text", to: "on", forMs: 20_000 });
    await time.advance(15_000);
    expect(onPage("text")?.visible).toBe(true);
    await run({ widget: "text", to: "toggle", forMs: 20_000 });
    expect(onPage("text")?.visible).toBe(false);
    await time.advance(60_000);
    expect(onPage("text")?.visible).toBe(false);
  });

  it("is over when it is shown or hidden for good, by this or by another way of doing it", async () => {
    const { run, onPage, time, overlay } = await setup();
    await run({ widget: "text", to: "on", forMs: 20_000 });
    await run({ widget: "text", to: "off" });
    expect(onPage("text")?.visible).toBe(false);
    await run({ widget: "text", to: "on", forMs: 20_000 });
    await run({ widget: "text", to: "on" });
    await time.advance(60_000);
    expect(onPage("text")?.visible).toBe(true);
    // The eye in Overlay layouts.
    await run({ widget: "text", to: "off", forMs: 20_000 });
    await overlay.updateWidget("text", { visible: false });
    await time.advance(60_000);
    expect(onPage("text")?.visible).toBe(false);
    // The counter's own "Show on stream", and the emote wall's own switch.
    await run({ widget: "deaths", to: "on", forMs: 20_000 });
    await createCounterPlacer(overlay).place("deaths", { show: false });
    expect(onPage("deaths")?.visible).toBe(false);
    await run({ widget: "wall", to: "on", forMs: 20_000 });
    expect(onPage("wall")?.props.on).toBe(true);
    const wall = createEmoteWallAction(overlay);
    await wall.run({ to: "off" }, { signal: new AbortController().signal, test: false, note: () => undefined } as unknown as ActionContext);
    expect(onPage("wall")?.props.on).toBe(false);
  });

  it("stays hidden across a change of scene, and alerts are skipped meanwhile", async () => {
    const { run, scene, onPage, overlay, time } = await setup();
    await run({ widget: "alerts", to: "off", forMs: 20_000 });
    expect(overlay.cannotShow("alerts")).toBe("Not shown: the Game layout has no alerts");
    scene(1);
    scene(0);
    expect(onPage("alerts")?.visible).toBe(false);
    await time.advance(21_000);
    expect(overlay.cannotShow("alerts")).toBeNull();
  });
});

describe("the whole overlay", () => {
  it("is hidden until it is shown, and says why an alert did not show", async () => {
    const { run, overlay, pages, scene } = await setup();
    await run({ widget: "*", to: "off" });
    expect(pages.at(-1)?.hidden).toBe(true);
    expect(overlay.cannotShow("alerts")).toBe("Not shown: the overlay was hidden");
    expect(overlay.notOnStream("effects")).toContain("Show it again in Overlay layouts");
    scene(1);
    expect(pages.at(-1)?.hidden).toBe(true);
    expect(await run({ widget: "*", to: "off" })).toBe("The overlay was already hidden.");
    await run({ widget: "*", to: "toggle" });
    expect(pages.at(-1)?.hidden).toBeUndefined();
    expect(overlay.cannotShow("effects")).not.toBe("Not shown: the overlay was hidden");
  });

  it("plays no sound while it is hidden: the music stays, and the play is listed as missed", async () => {
    const { run, overlay, play, feed } = await setup();
    expect(await play()).toBe('Played "Soft chime".');
    expect(feed.splice(0)).toEqual(["overlay.sound.play", "duck", "restore", "released: played"]);
    await run({ widget: "*", to: "off" });
    expect(await play()).toBe("Not played: the overlay was hidden");
    expect(feed.splice(0)).toEqual(["released: Not played: the overlay was hidden"]);
    expect(overlay.notOnStream("sounds")).toContain("nothing on it can be seen or heard");
    // A layout leaves out alerts, never sounds.
    await run({ widget: "*", to: "on" });
    expect(overlay.cannotShow("effects")).not.toBeNull();
    expect(overlay.cannotShow("sounds")).toBeNull();
  });

  it("says why a widget can't be seen: the overlay or the widget is hidden, or the layout hasn't got it", async () => {
    const { run, overlay, scene } = await setup();
    expect(overlay.cannotShow("emote-wall")).toBeNull();
    expect(overlay.notOnStream("now-playing")).toBe(
      "The Game layout is on stream now and doesn't have the now playing widget. Add it in Overlay layouts, then try again.",
    );
    const notes: string[] = [];
    const wall = createEmoteWallAction(overlay);
    const turnOn = async () => {
      await wall.run({ to: "on" }, { signal: new AbortController().signal, test: false, note: (n: string) => notes.push(n) } as unknown as ActionContext);
      return notes.splice(0);
    };
    expect(await turnOn()).toEqual([]);
    await overlay.updateWidget("wall", { visible: false });
    expect(await turnOn()).toEqual(["The emote wall is on. Not shown: the Game layout hides the emote wall."]);
    scene(1);
    expect(await turnOn()).toEqual(["The emote wall is on. Not shown: the Breaks layout doesn't have the emote wall."]);
    await run({ widget: "*", to: "off" });
    expect(await turnOn()).toEqual(["The emote wall is on. Not shown: the overlay was hidden."]);
  });

  it("hidden by the panic button is hidden in the same way, whatever rules do, until its Undo", async () => {
    const { run, overlay, pages } = await setup();
    const [before, asked] = [overlay.cannotShow("effects"), overlay.notOnStream("effects")];
    // The chat highlight takes a message off when it hears this.
    const heard: (boolean | undefined)[] = [];
    overlay.subscribe((state) => void heard.push(state.hidden));
    overlay.setPanicHidden(true);
    expect([pages.at(-1)?.hidden, heard]).toEqual([true, [true]]);
    expect([overlay.cannotShow("sounds"), overlay.cannotShow("now-playing")]).toEqual([
      "Not played: the overlay was hidden",
      "Not shown: the overlay was hidden",
    ]);
    expect(overlay.cannotShow("effects")).toBe("Not shown: the overlay was hidden");
    expect(overlay.notOnStream("effects")).toContain("Press Undo on the panic bar");
    expect(overlay.notOnStream("effects", true)).toBe(asked);
    await run({ widget: "*", to: "off" });
    await run({ widget: "*", to: "on" });
    expect([pages.at(-1)?.hidden, overlay.hiddenBy()]).toEqual([true, "panic"]);
    await run({ widget: "*", to: "off" });
    overlay.setPanicHidden(false);
    expect([pages.at(-1)?.hidden, overlay.hiddenBy()]).toEqual([true, "rule"]);
    await run({ widget: "*", to: "on" });
    expect(pages.at(-1)?.hidden).toBeUndefined();
    expect(overlay.cannotShow("effects")).toBe(before);
  });

  it("comes back after the time given, or sooner when it is shown", async () => {
    const { run, overlay, time } = await setup();
    await run({ widget: "*", to: "off", forMs: 90_000 });
    await time.advance(60_000);
    await run({ widget: "*", to: "off", forMs: 90_000 });
    await time.advance(60_000);
    expect(overlay.hidden()).toBe(true);
    await time.advance(31_000);
    expect(overlay.hidden()).toBe(false);
    await run({ widget: "*", to: "off", forMs: 90_000 });
    await run({ widget: "*", to: "on" });
    await time.advance(120_000);
    expect(overlay.hidden()).toBe(false);
    // Hidden for good while it was only hidden for a while: it stays.
    await run({ widget: "*", to: "off", forMs: 90_000 });
    await run({ widget: "*", to: "off" });
    await time.advance(120_000);
    expect(overlay.hidden()).toBe(true);
  });
});

it("refuses settings that make no sense", async () => {
  const { action } = await setup();
  for (const params of [{}, { widget: "" }, { widget: "a b" }, { widget: "a", to: "up" }, { widget: "a", forMs: 10 }, { widget: "a", forMs: 3_600_001 }])
    expect(() => action.parse(params), JSON.stringify(params)).toThrow();
  expect(action.parse({ widget: "*", layout: "main", to: "off" })).toEqual({ widget: "*", layout: null, to: "off", forMs: null });
});

describe("from a hotkey or a deck button (the action list's overlay actions)", () => {
  /** The real runner, with the real overlay as the Core wires it; nothing else is pressed. */
  async function deck() {
    const world = await setup();
    const { overlay } = world;
    const wired: RunnerOverlay = {
      problem: (widget, layout) => widgetShowProblem(overlay, { widget, layout }),
      turnWidget: (id, layout, to, forMs) => overlay.turnWidget(id, layout, to, forMs),
      turnWhole: (to, forMs) => overlay.turnWhole(to, forMs),
      hiddenBy: () => overlay.hiddenBy(),
      widgetName: (id) => overlayParts(overlay.saved().layouts).parts.find((p) => p.id === id)?.label ?? null,
    };
    const runner = createRemoteRunner({
      overlay: wired,
      clock: world.time.clock,
      logger: silentLogger,
      wait: () => new Promise<void>(() => undefined),
    } as unknown as RemoteRunnerDeps);
    /** The state feed's overlay part, as the Core sends it. */
    const feed = (): RemoteStateView => ({ overlay: { hiddenBy: overlay.hiddenBy(), ...overlay.shownNow() } }) as unknown as RemoteStateView;
    const press = (call: Omit<RemoteActionCall, "input"> & { input?: RemoteActionCall["input"] }) => runner.run({ input: {}, ...call }, "deck");
    return { ...world, runner, feed, press };
  }

  it("shows, hides or switches a widget as the rule step does, and its key lights from the feed", async () => {
    const { press, feed, saved, time } = await deck();
    const key = { target: "text" };
    // The layout on air (Game) decides: hidden there, so the key is dark and a press shows it everywhere.
    expect(remoteActionLit("overlay.widget", key, feed())).toBe(false);
    expect(await press({ action: "overlay.widget", input: key })).toEqual({ ok: true, done: "Text: Socials shown" });
    expect([saved("main", "text").visible, saved("brb", "text").visible]).toEqual([true, true]);
    expect(remoteActionLit("overlay.widget", key, feed())).toBe(true);
    // A late press says what the key showed: it can't turn it back.
    expect(await press({ action: "overlay.widget", input: key, on: true })).toEqual({ ok: true, done: "Text: Socials was already showing" });
    // Fixed to hide, only on Breaks, for 20 seconds: then it is back, and nothing was saved.
    const breaks = { target: "text", layout: "brb", show: false, value: 20 };
    expect(await press({ action: "overlay.widget", input: breaks, on: true })).toEqual({ ok: true, done: "Text: Socials hidden for 20 seconds" });
    expect(remoteActionLit("overlay.widget", breaks, feed())).toBe(false);
    expect(saved("brb", "text").visible).toBe(true);
    await time.advance(20_000);
    expect(remoteActionLit("overlay.widget", breaks, feed())).toBe(true);
  });

  it("refuses a widget or layout that has gone, in words for a button", async () => {
    const { press } = await deck();
    expect(await press({ action: "overlay.widget", input: { target: "gone" } })).toEqual({
      ok: false,
      reason: "What it shows or hides is not in your layouts any more. Choose it again.",
    });
    expect(await press({ action: "overlay.widget", input: { target: "text", layout: "old" } })).toEqual({
      ok: false,
      reason: "The layout it changes has been deleted. Choose another one.",
    });
  });

  it("hides the whole overlay, lit while it is hidden, and says when the panic button is what hides it", async () => {
    const { press, feed, overlay } = await deck();
    expect(remoteActionLit("overlay.whole", {}, feed())).toBe(false);
    expect(await press({ action: "overlay.whole", on: true })).toEqual({ ok: true, done: "Overlay hidden" });
    expect(overlay.hiddenBy()).toBe("rule");
    expect(remoteActionLit("overlay.whole", {}, feed())).toBe(true);
    expect(await press({ action: "overlay.whole", input: { show: false } })).toEqual({ ok: true, done: "The overlay is already hidden" });
    expect(await press({ action: "overlay.whole" })).toEqual({ ok: true, done: "Overlay showing" });
    overlay.setPanicHidden(true);
    expect(remoteActionLit("overlay.whole", {}, feed())).toBe(true);
    expect(await press({ action: "overlay.whole", input: { show: true } })).toEqual({
      ok: true,
      done: "The overlay shows again after the panic button's Undo",
    });
  });
});
