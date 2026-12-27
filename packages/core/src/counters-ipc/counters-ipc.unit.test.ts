/**
 * The counters.* methods with the real counters module and placement, over an in-memory overlay
 * layout: making a counter puts it on stream in a free place, "Where", "Line up" and "Number size"
 * move and size its widget, off hides it and Delete takes it away.
 */
import { describe, expect, it } from "vitest";
import { createCommandWords } from "../commands/index.js";
import { createCounterPlacer, createCounters, countersArea } from "../counters/index.js";
import type { Rule } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { memoryOverlay } from "../overlay-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createCountersHandlers } from "./counters-ipc.js";

function fakeOverlay() {
  const overlay = memoryOverlay([{ id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 5, visible: true, props: {} }]);
  return { ...overlay, widgets: () => overlay.widgets().filter((w) => w.type === "counter") };
}

async function setup(commands: string[] = []) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [countersArea], fs: createMemoryFileSystem() });
  await settings.open();
  const counters = createCounters({ settings, logger: silentLogger, clock: time.clock });
  const overlay = fakeOverlay();
  const rehearsal = { on: false, listeners: new Set<(active: boolean) => void>() };
  let sent = 0;
  const placer = createCounterPlacer(overlay, {
    rehearsal: { active: () => rehearsal.on, subscribe: (l) => (rehearsal.listeners.add(l), () => void rehearsal.listeners.delete(l)) },
    onPretend: () => void sent++,
  });
  const rehearse = (on: boolean): void => {
    rehearsal.on = on;
    for (const listener of rehearsal.listeners) listener(on);
  };
  /** What the overlay page is sent of the counters. */
  const onPage = () =>
    placer
      .withPretend(overlay.state())
      .layout.widgets.filter((w) => w.type === "counter")
      .map((w) => [w.props.counter, w.visible, w.props.position ?? null]);
  const words = createCommandWords({
    rules: () => [
      {
        id: "r",
        name: "Mine",
        enabled: true,
        kind: "custom",
        triggers: [{ event: "chat.command", command: { name: commands[0] ?? "none", aliases: commands.slice(1) } }],
      } as unknown as Rule,
    ],
    counters: () => counters.list(),
    builtins: () => [{ id: "clip", enabled: true, aliases: ["clipit"] }],
  });
  const h = createCountersHandlers({ counters, placer, prefix: () => "!", words, logger: silentLogger });
  return { time, counters, overlay, h, placer, rehearse, onPage, sent: () => sent };
}

describe("counters for the windows", () => {
  it("put new counters on stream in free places, and move, line up, size and hide them", async () => {
    const { h, overlay } = await setup();
    const deaths = await h["counters.create"]({ name: "Deaths", value: 12 });
    const creeper = await h["counters.create"]({ name: "Creeper surprises", value: 7 });
    const boss = await h["counters.create"]({ name: "Boss attempts", value: 23, onStream: false });
    expect([deaths.onStream, creeper.onStream, boss.onStream]).toEqual([
      { position: "top-right", align: "center", fontSize: 96 },
      { position: "right", align: "center", fontSize: 96 },
      null,
    ]);
    // The box sits in from the top-right corner, and its card hugs that corner.
    expect(overlay.widgets()[0]).toMatchObject({
      id: "counter-deaths",
      x: 1920 - 538 - 24,
      y: 24,
      width: 538,
      height: 226,
      layer: 6,
      props: { counter: "deaths", align: "right", valign: "top", textAlign: "center", fontSize: 96 },
    });

    const moved = await h["counters.place"]({ id: "deaths", show: true, position: "bottom-left", align: "left", fontSize: 120 });
    expect(moved.onStream).toEqual({ position: "bottom-left", align: "left", fontSize: 120 });
    expect(overlay.widgets()[0]).toMatchObject({ x: 24, y: 1080 - 252 - 24, width: 648, height: 252, props: { align: "left", valign: "bottom" } });

    // Moved somewhere else (the overlay editor): "custom", and a new size keeps its corner.
    await overlay.updateWidget("counter-deaths", { x: 700, y: 300 });
    expect((await h["counters.list"]({})).counters[0]?.onStream?.position).toBe("custom");
    await h["counters.place"]({ id: "deaths", show: true, fontSize: 60 });
    expect(overlay.widgets()[0]).toMatchObject({ x: 700, y: 300, props: { fontSize: 60 } });

    expect((await h["counters.place"]({ id: "creeper_surprises", show: false })).onStream).toBeNull();
    // Hidden, not removed: it keeps its place and size for when it comes back.
    expect(overlay.widgets().map((w) => [w.id, w.visible])).toEqual([
      ["counter-deaths", true],
      ["counter-creeper_surprises", false],
    ]);
    // One never shown finds the first free place; the hidden one comes back where it was.
    expect((await h["counters.place"]({ id: "boss_attempts", show: true })).onStream?.position).toBe("top-right");
    expect((await h["counters.place"]({ id: "creeper_surprises", show: true })).onStream?.position).toBe("right");
  });

  it("shown or hidden by a rehearsal are so only until it ends, and the layout never changes (D-47)", async () => {
    const { h, overlay, placer, rehearse, onPage, sent } = await setup();
    await h["counters.create"]({ name: "Deaths" });
    await h["counters.create"]({ name: "Boss", onStream: false });
    const before = structuredClone(overlay.widgets());
    placer.pretend("deaths", false); // no rehearsal runs
    expect([sent(), placer.onStreamNow("deaths")]).toEqual([0, true]);

    rehearse(true);
    placer.pretend("deaths", false);
    placer.pretend("boss", true);
    expect([placer.onStreamNow("deaths"), placer.onStreamNow("boss")]).toEqual([false, true]);
    expect(onPage().map((w) => w.slice(0, 2))).toEqual([
      ["deaths", false],
      ["boss", true],
    ]);
    expect(overlay.widgets()).toEqual(before);
    // The streamer's own press meanwhile stays.
    await h["counters.place"]({ id: "deaths", show: false });
    const told = sent();
    rehearse(false);
    expect(sent()).toBe(told + 1);
    expect(onPage().map((w) => w.slice(0, 2))).toEqual([["deaths", false]]);
    expect(placer.onStreamNow("boss")).toBe(false);
  });

  it("change counts as the window, delete with the widget, and keep commands apart from Commands", async () => {
    const { h, overlay } = await setup(["lurk", "deaths"]);
    const made = await h["counters.create"]({ name: "Deaths" });
    expect(made.chat).toMatchObject({ enabled: false, command: "deaths" }); // !deaths is a command already: not answering twice
    await expect(h["counters.update"]({ id: "deaths", changes: { chat: { enabled: true, command: "lurk" } } })).rejects.toThrow(
      new IpcMethodError("bad_request", "!lurk is already a command in Commands. Choose another command for this counter."),
    );
    // A built-in's words are taken too.
    await expect(h["counters.update"]({ id: "deaths", changes: { chat: { enabled: true, command: "clipit" } } })).rejects.toThrow(
      new IpcMethodError("bad_request", "!clipit is already a built-in command of ShowSteward's. Choose another command for this counter."),
    );
    expect((await h["counters.list"]({})).counters[0]?.chat).toMatchObject({ enabled: false, command: "deaths" }); // put back
    expect((await h["counters.update"]({ id: "deaths", changes: { chat: { enabled: true, command: "died" }, startAt: 0 } })).chat.command).toBe("died");

    expect((await h["counters.change"]({ id: "deaths", op: "add", amount: 5 })).last).toMatchObject({ kind: "add", delta: 5, by: null, via: "window" });
    expect((await h["counters.change"]({ id: "deaths", op: "subtract" })).value).toBe(4);
    expect((await h["counters.change"]({ id: "deaths", op: "set", value: 30 })).value).toBe(30);
    expect((await h["counters.change"]({ id: "deaths", op: "reset" })).value).toBe(0);

    await h["counters.remove"]({ id: "deaths" });
    expect(overlay.widgets()).toEqual([]);
    expect((await h["counters.list"]({})).counters).toEqual([]);
    await expect(h["counters.change"]({ id: "deaths", op: "add" })).rejects.toThrow("That counter has been deleted.");
    await expect(h["counters.create"]({ name: "x".repeat(41) })).rejects.toBeInstanceOf(IpcMethodError);
  });
});
