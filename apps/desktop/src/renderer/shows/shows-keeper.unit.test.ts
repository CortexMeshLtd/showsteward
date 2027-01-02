import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionNode, Show, ShowEntry, ShowsResult } from "@showsteward/protocol";
import { addPart, movePart, newPart, removePart, setPart, setShow } from "./show-things.js";
import { createShowKeeper, createShowPlaces, type ShowKeeper } from "./shows-keeper.js";

const message = (text: string): ActionNode => ({ type: "action", action: "chat.send", params: { text } });
const thing = (n: number, text = String(n)) => ({ id: `th-00000${n}`, action: message(text) });
const P1 = "pt-000001";
const start = (): Show => ({
  id: "sh-000001",
  name: "Normal stream",
  goLive: false,
  endStream: false,
  parts: [1, 2].map((n) => ({ id: `pt-00000${n}`, name: `P${n}`, things: n === 1 ? [thing(1), thing(2)] : [], minutes: null, movesOn: false })),
});

/** The Core's side: refuses an older revision, as `shows.save` does. */
function fakeCore() {
  let entry: ShowEntry = { show: start(), rev: 1, missingScenes: [] };
  const core = {
    sends: 0,
    away: false,
    refuse: null as string | null,
    /** A show the Core doesn't take, whatever else has changed in it. */
    refuses: (_show: Show): boolean => false,
    /** Set to hold answers back; call it to let one through. */
    hold: false,
    letGo: [] as (() => void)[],
    get entry() {
      return entry;
    },
    elsewhere(change: (show: Show) => Show) {
      entry = { ...entry, show: change(entry.show), rev: entry.rev + 1 };
    },
    restart(rev: number) {
      entry = { ...entry, rev };
    },
    async send(rev: number, show: Show): Promise<ShowsResult> {
      core.sends++;
      if (core.away) throw Object.assign(new Error("away"), { code: "unavailable" });
      const changedElsewhere = rev !== entry.rev;
      const ok = !changedElsewhere && core.refuse === null && !core.refuses(show);
      if (ok) entry = { ...entry, show, rev: entry.rev + 1 };
      const state = { shows: [entry], picked: null, starting: false, goingLive: false, running: null, asking: null };
      if (core.hold) await new Promise<void>((resolve) => core.letGo.push(resolve));
      return ok ? { ok: true, state, id: show.id } : { ok: false, state, reason: core.refuse ?? "It was changed in another window.", changedElsewhere };
    },
  };
  return core;
}

const texts = (show: Show): string[] => show.parts[0]!.things.map((t) => (t.action.type === "action" ? String(t.action.params.text) : "?"));

describe("the show's keeper", () => {
  let core: ReturnType<typeof fakeCore>;
  let keeper: ShowKeeper;
  const changed = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    core = fakeCore();
    keeper = createShowKeeper(core.entry, { send: (rev, show) => core.send(rev, show), changed });
  });
  afterEach(() => {
    keeper.stop();
    vi.useRealTimers();
  });

  it("has one save on its way at a time, and sends what came meanwhile after it", async () => {
    core.hold = true;
    keeper.change(setShow({ goLive: true }));
    keeper.change(setShow({ endStream: true }));
    keeper.change(setShow({ name: "Charity" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(core.sends).toBe(1);
    core.hold = false;
    core.letGo[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(core.sends).toBe(2);
    expect(core.entry.show).toMatchObject({ name: "Charity", goLive: true, endStream: true });
  });

  it("makes its change again on a newer show, so two windows never undo each other", async () => {
    core.elsewhere(setPart("pt-000002", { name: "From the other window" }));
    keeper.change(setPart(P1, { name: "From here" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(core.entry.show.parts.map((p) => p.name)).toEqual(["From here", "From the other window"]);
    expect(keeper.problem()).toBeNull();
  });

  it("tries again by itself when one save gets no answer", async () => {
    core.away = true;
    keeper.change(setShow({ goLive: true }));
    await vi.advanceTimersByTimeAsync(0);
    core.away = false;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(core.entry.show.goLive).toBe(true);
  });

  it("tries a part while something in another isn't finished", async () => {
    keeper.put(P1, thing(3, ""), "th-000001");
    expect(await keeper.settle(P1)).toBe("Type the message to send.");
    expect(await keeper.settle("pt-000002")).toBe(true);
  });

  it("puts parts and things taken out back in their places, whichever goes back first", async () => {
    const names = (): string => core.entry.show.parts.map((p) => p.name).join(" ");
    core.elsewhere((show) => ({ ...show, parts: [...show.parts, { ...newPart([], "pt-000003"), name: "P3" }, { ...newPart([], "pt-000004"), name: "P4" }] }));
    keeper.follow(core.entry);
    for (const out of [
      ["pt-000001", "pt-000002"],
      ["pt-000002", "pt-000001"],
      ["pt-000003", "pt-000002"],
      ["pt-000003", "pt-000004"],
    ])
      for (const back of [0, 1]) {
        const undo = out.map((id) => keeper.removePart(id)!);
        await vi.advanceTimersByTimeAsync(0);
        expect(core.entry.show.parts).toHaveLength(2);
        undo[back]!();
        undo[1 - back]!();
        undo[back]!();
        await vi.advanceTimersByTimeAsync(0);
        expect(names()).toBe("P1 P2 P3 P4");
      }

    for (const n of [3, 4]) keeper.put(P1, thing(n), `th-00000${n - 1}`);
    for (const out of [
      [1, 2],
      [2, 1],
      [3, 2],
      [2, 3, 4],
    ])
      for (const back of [out, [...out].reverse()]) {
        const undo = new Map(out.map((n) => [n, keeper.remove(P1, `th-00000${n}`)]));
        for (const n of back) undo.get(n)!();
        expect(texts(keeper.now())).toEqual(["1", "2", "3", "4"]);
        await vi.advanceTimersByTimeAsync(0);
        expect(texts(core.entry.show)).toEqual(["1", "2", "3", "4"]);
      }
  });

  it("puts them back in their places when the page was left between two deletions", async () => {
    const places = createShowPlaces();
    const visit = (): ShowKeeper => createShowKeeper(core.entry, { send: (rev, show) => core.send(rev, show), changed, places });
    core.elsewhere((show) => ({ ...show, parts: [...show.parts, { ...newPart([], "pt-000003"), name: "P3" }] }));
    const first = visit();
    const undoPart = first.removePart("pt-000002")!;
    const undoThing = first.remove(P1, "th-000001");
    await first.settle();
    first.stop();
    const second = visit();
    const undoNextPart = second.removePart("pt-000003")!;
    const undoNextThing = second.remove(P1, "th-000002");
    await second.settle();
    for (const undo of [undoPart, undoNextPart, undoThing, undoNextThing]) {
      undo();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(core.entry.show.parts.map((p) => p.name)).toEqual(["P1", "P2", "P3"]);
    expect(texts(core.entry.show)).toEqual(["1", "2"]);
    first.stop();
    second.stop();
  });

  it("puts one back beside the same things when others moved, and beside one that isn't finished", async () => {
    keeper.put(P1, thing(3), "th-000002");
    keeper.put(P1, thing(9, ""), "th-000002");
    expect(texts(keeper.now())).toEqual(["1", "2", "", "3"]);
    const two = keeper.remove(P1, "th-000002");
    keeper.move(P1, "th-000003", null);
    two();
    expect(texts(keeper.now())).toEqual(["3", "1", "2", ""]);
    // The one that isn't finished goes back too, and changed since, it isn't undone by a second press.
    const nine = keeper.remove(P1, "th-000009");
    expect(texts(keeper.now())).toEqual(["3", "1", "2"]);
    nine();
    expect(texts(keeper.now())).toEqual(["3", "1", "2", ""]);
    keeper.put(P1, thing(9, "Hello"), null);
    nine();
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(core.entry.show)).toEqual(["3", "1", "2", "Hello"]);
  });

  it("follows a Core that started again and counts from the beginning", () => {
    keeper.follow({ ...core.entry, show: { ...start(), name: "Older" }, rev: 0 });
    expect(keeper.now().name).toBe("Normal stream");
    keeper.connected(false);
    keeper.connected(true);
    keeper.follow({ ...core.entry, show: { ...start(), name: "After the restart" }, rev: 0 });
    expect(keeper.now().name).toBe("After the restart");
  });

  it("keeps the order on screen when an unfinished thing is moved, or one is moved past it", async () => {
    keeper.put(P1, thing(3, ""), "th-000002");
    keeper.move(P1, "th-000003", null);
    expect(texts(keeper.now())).toEqual(["", "1", "2"]);
    keeper.move(P1, "th-000001", "th-000002");
    expect(texts(keeper.now())).toEqual(["", "2", "1"]);
    keeper.move(P1, "th-000002", null);
    expect(texts(keeper.now())).toEqual(["2", "", "1"]);
    keeper.put(P1, thing(3, "x"), null);
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(core.entry.show)).toEqual(["2", "x", "1"]);
  });

  it("shows a message emptied to be typed again as empty, while the Core still has the old one", async () => {
    keeper.put(P1, thing(1, ""), null, true);
    await vi.advanceTimersByTimeAsync(600);
    expect(texts(keeper.now())).toEqual(["", "2"]);
    expect(texts(core.entry.show)).toEqual(["1", "2"]);
    keeper.remove(P1, "th-000001");
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(core.entry.show)).toEqual(["2"]);
    expect(keeper.dirty()).toBe(false);
  });

  it("keeps each move as it was made, when the same part is moved again before the first is saved", async () => {
    const ids = ["pt-000001", "pt-000002", "pt-000003", "pt-000004"];
    const order = (show: Show): string[] => show.parts.map((p) => p.id.slice(-1));
    const move = (id: string, after: string | null): void => keeper.change(movePart(id, after), { key: `place:${id}` });
    core.elsewhere((show) => ({ ...show, parts: ids.map((id) => ({ ...newPart([], id), name: id })) }));
    keeper.follow(core.entry);
    keeper.connected(false);
    move("pt-000001", "pt-000003");
    move("pt-000002", "pt-000001");
    move("pt-000001", "pt-000002");
    expect(order(keeper.now())).toEqual(["3", "2", "1", "4"]);
    keeper.connected(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(order(core.entry.show)).toEqual(["3", "2", "1", "4"]);
  });

  it("saves what was made before a refused change, and what was made after it once that is undone", async () => {
    core.refuses = (show) => show.parts.length < 2;
    keeper.connected(false);
    keeper.change(setShow({ name: "Before" }), { key: "name" });
    keeper.change(removePart(P1));
    keeper.change(setShow({ goLive: true }), { key: "goLive" });
    keeper.change(setShow({ endStream: true }), { key: "endStream" });
    keeper.connected(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(keeper.problem()).not.toBeNull();
    expect(core.entry.show).toMatchObject({ name: "Before", goLive: false });
    keeper.undo();
    expect(keeper.now().parts).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(core.entry.show).toMatchObject({ name: "Before", goLive: true, endStream: true });
    expect(keeper.problem()).toBeNull();
    expect(keeper.dirty()).toBe(false);
  });

  it("lets go of what was being written in a part that was deleted", async () => {
    keeper.put(P1, thing(3, ""), null);
    keeper.change(removePart(P1));
    await vi.advanceTimersByTimeAsync(0);
    expect(keeper.dirty()).toBe(false);
  });

  it("gives a copy or an Undo the part without what isn't finished", () => {
    keeper.put(P1, thing(3, ""), null);
    expect(keeper.saved().parts[0]!.things).toHaveLength(2);
    expect(keeper.now().parts[0]!.things).toHaveLength(3);
  });

  it("makes a change that was saved but never answered only once", async () => {
    const added = newPart([]);
    core.hold = true;
    keeper.change(addPart(added, null));
    await vi.advanceTimersByTimeAsync(0);
    // The Core's news comes before its answer.
    keeper.follow(core.entry);
    expect(keeper.now().parts.filter((p) => p.id === added.id)).toHaveLength(1);
    core.hold = false;
    core.letGo[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(core.sends).toBe(1);
    expect(core.entry.show.parts).toHaveLength(3);
  });
});
