import { describe, expect, it } from "vitest";
import { showSchema, type ActionNode, type Show } from "@showsteward/protocol";
import {
  addPart,
  afterFor,
  copyName,
  copyPart,
  movePart,
  moveThing,
  newPart,
  putThing,
  readTitleThing,
  removePart,
  setPart,
  thingGap,
  titleThing,
} from "./show-things.js";

const act = (action: string, params: Record<string, unknown>): ActionNode => ({ type: "action", action, params });
const thing = (n: number) => ({ id: `th-00000${n}`, action: act("chat.send", { text: String(n) }) });
const show = (): Show => ({
  id: "sh-000001",
  name: "Normal stream",
  goLive: false,
  endStream: false,
  parts: [1, 2, 3].map((n) => ({ id: `pt-00000${n}`, name: `P${n}`, things: n === 1 ? [thing(1), thing(2), thing(3)] : [], minutes: null, movesOn: false })),
});
const names = (s: Show): string => s.parts.map((p) => p.name).join(" ");
const things = (s: Show): string => s.parts[0]!.things.map((t) => t.id.slice(-1)).join("");

describe("changes to a show", () => {
  it("change nothing more when made twice", () => {
    const added = newPart(show().parts);
    for (const change of [
      addPart(added, "pt-000001"),
      removePart("pt-000002"),
      movePart("pt-000003", null),
      setPart("pt-000001", { name: "Hello" }),
      putThing("pt-000001", thing(9), "th-000001"),
      moveThing("pt-000001", "th-000003", "th-000001"),
    ])
      expect(change(change(show()))).toEqual(change(show()));
  });
  it("move by id, and leave everything alone when what they move has gone", () => {
    expect(names(movePart("pt-000003", null)(show()))).toBe("P3 P1 P2");
    expect(names(movePart("pt-000001", "pt-000002")(show()))).toBe("P2 P1 P3");
    expect(names(movePart("pt-000009", null)(show()))).toBe("P1 P2 P3");
    expect(names(movePart("pt-000001", "pt-000009")(show()))).toBe("P1 P2 P3");
    expect(things(moveThing("pt-000001", "th-000001", "th-000003")(show()))).toBe("231");
  });
  it("work out what something lands after from the place it was dropped", () => {
    const ids = ["a", "b", "c"];
    expect([0, 1, 2].map((to) => afterFor(ids, "a", to))).toEqual([null, "b", "c"]);
    expect([0, 1, 2].map((to) => afterFor(ids, "c", to))).toEqual([null, "a", "b"]);
  });
  it("add after a part that has gone at the end", () => {
    expect(names(addPart({ ...newPart([]), name: "New" }, "pt-000009")(show()))).toBe("P1 P2 P3 New");
    expect(names(addPart({ ...newPart([]), name: "New" }, null)(show()))).toBe("New P1 P2 P3");
  });
  it("copy a part with new ids, so the show is still one the Core takes", () => {
    const s = show();
    const next = addPart(copyPart(s.parts[0]!, s.parts), s.parts[0]!.id)(s);
    expect(next.parts.map((p) => p.name)).toEqual(["P1", "P1 2", "P2", "P3"]);
    expect(showSchema.safeParse(next).success).toBe(true);
  });
  it("number copies, within the longest name", () => {
    expect(copyName("Chat", ["Chat"])).toBe("Chat 2");
    expect(copyName("Chat 2", ["Chat", "Chat 2"])).toBe("Chat 3");
    expect(copyName("x".repeat(60), []).length).toBe(60);
  });
});

describe("title and category", () => {
  it("keeps only what is filled in, and reads back the same", () => {
    expect(titleThing({ title: "Nether", category: "" })).toEqual(act("twitch.set-title", { title: "Nether" }));
    for (const both of [
      { title: "Nether", category: "Minecraft" },
      { title: "", category: "Minecraft" },
      { title: "", category: "" },
    ])
      expect(readTitleThing(titleThing(both))).toEqual(both);
  });
  it("is not read into anything else a rule can do", () => {
    expect(readTitleThing(act("chat.send", { text: "x" }))).toBeNull();
    expect(readTitleThing({ type: "sequence", stopOnError: false, steps: [] })).toBeNull();
    expect(
      readTitleThing({ type: "sequence", stopOnError: false, steps: [act("twitch.set-title", { title: "a" }), act("twitch.set-title", { title: "b" })] }),
    ).toBeNull();
    expect(
      readTitleThing({ type: "sequence", stopOnError: false, steps: [act("twitch.set-title", { title: "a" }), act("chat.send", { text: "b" })] }),
    ).toBeNull();
  });
});

describe("what isn't finished", () => {
  it("says what is missing, also inside a group", () => {
    expect(thingGap(act("chat.send", { text: "" }))).toBe("Type the message to send.");
    expect(thingGap(act("obs.switch-scene", { scene: "" }))).toBe("Choose the OBS scene to switch to.");
    expect(thingGap(act("music.play", { playlist: "", when: "now" }))).toBe("Choose a playlist.");
    expect(thingGap(titleThing({ title: " ", category: "" }))).toBe("Type a title or a category, or take this out.");
    expect(thingGap({ type: "parallel", branches: [act("chat.send", { text: "Hi" }), act("chat.send", { text: "" })] })).toBe("Type the message to send.");
  });
  it("is a title Twitch would refuse, unless words are still to be filled in", () => {
    const long = "a".repeat(170);
    const why = "Twitch takes titles of up to 140 characters. This one has 170.";
    expect(thingGap(titleThing({ title: long, category: "Minecraft" }))).toBe(why);
    expect(thingGap({ type: "parallel", branches: [act("twitch.set-title", { title: long })] })).toBe(why);
    expect(thingGap(titleThing({ title: `${"a".repeat(140)}  `, category: "" }))).toBeNull();
    expect(thingGap(titleThing({ title: `${long} {counter.deaths}`, category: "" }))).toBeNull();
  });
  it("is nothing for a finished thing", () => {
    expect(thingGap(act("chat.send", { text: "Hi" }))).toBeNull();
    expect(thingGap(act("music.control", { do: "pause" }))).toBeNull();
    expect(thingGap({ type: "wait", ms: 5_000 })).toBeNull();
    expect(thingGap(titleThing({ title: "", category: "Minecraft" }))).toBeNull();
  });
});
