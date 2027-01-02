import { describe, expect, it } from "vitest";
import { showSchema, type ActionNode, type Show } from "@showsteward/protocol";
import {
  addPart,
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
  it("leave everything alone when what they move has gone, and add at the end after one that has", () => {
    expect(names(movePart("pt-000009", null)(show()))).toBe("P1 P2 P3");
    expect(names(movePart("pt-000001", "pt-000009")(show()))).toBe("P1 P2 P3");
    expect(names(addPart({ ...newPart([]), name: "New" }, "pt-000009")(show()))).toBe("P1 P2 P3 New");
  });
  it("copy a part with new ids, so the show is still one the Core takes", () => {
    const s = show();
    const next = addPart(copyPart(s.parts[0]!, s.parts), s.parts[0]!.id)(s);
    expect(next.parts.map((p) => p.name)).toEqual(["P1", "P1 2", "P2", "P3"]);
    expect(showSchema.safeParse(next).success).toBe(true);
  });
  it("keep a copy within the longest name", () => {
    expect(copyName("x".repeat(60), []).length).toBe(60);
  });
});

describe("title and category", () => {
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
  it("is not a category alone", () => {
    expect(thingGap(titleThing({ title: "", category: "Minecraft" }))).toBeNull();
  });

  it("is a title Twitch would refuse, unless words are still to be filled in", () => {
    const long = "a".repeat(170);
    const why = "Twitch takes titles of up to 140 characters. This one has 170.";
    expect(thingGap({ type: "parallel", branches: [act("twitch.set-title", { title: long })] })).toBe(why);
    expect(thingGap(titleThing({ title: `${"a".repeat(140)}  `, category: "" }))).toBeNull();
    expect(thingGap(titleThing({ title: `${long} {counter.deaths}`, category: "" }))).toBeNull();
  });
});
