import type { ActionNode } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlaces, placeBack } from "../shell/put-back.js";
import { insertStep, moveStep, removeStep, replaceStep, stepsAt } from "./rule-form.js";
import { chanceWords, createStepNames, findStep, listExists, readRecent, withRecent } from "./step-tools.js";

const say = (message: string): ActionNode => ({ type: "action", action: "chat.send", params: { message } });
const tree = (): ActionNode => ({
  type: "sequence",
  stopOnError: false,
  steps: [
    say("one"),
    { type: "parallel", branches: [{ type: "sequence", stopOnError: false, steps: [say("left")] }, say("right")] },
    { type: "wait", ms: 1000 },
    {
      type: "random",
      choices: [
        { weight: 2, action: say("a") },
        { weight: 1, action: { type: "sequence", stopOnError: false, steps: [] } },
      ],
    },
  ],
});

describe("every step's place (one step open at a time)", () => {
  it("finds the open step again after a step above it was removed, moved or added", () => {
    const before = tree();
    const open = (before.type === "sequence" && before.steps[3]) as ActionNode;
    expect(findStep(removeStep(before, [], 0), open)?.join(".")).toBe("steps.2");
    expect(findStep(moveStep(before, [], 3, 0), open)?.join(".")).toBe("steps.0");
    expect(findStep(insertStep(before, [], 0, say("new")), open)?.join(".")).toBe("steps.4");
    expect(findStep(removeStep(before, [], 3), open)).toBeNull();
  });

  it("finds a step in a branch that was one step on its own after a step is added beside it", () => {
    const before = tree();
    const right = (before.type === "sequence" && before.steps[1]?.type === "parallel" && before.steps[1].branches[1]) as ActionNode;
    const after = insertStep(before, ["steps", 1, "branches", 1], 1, say("next"));
    expect(findStep(after, right)?.join(".")).toBe("steps.1.branches.1.steps.0");
  });

  it("says whether a branch's list is still there, for Undo", () => {
    const t = tree();
    expect(listExists(t, [])).toBe(true);
    expect(listExists(t, ["steps", 1, "branches", 0])).toBe(true);
    expect(listExists(removeStep(t, [], 1), ["steps", 3, "choices", 1, "action"])).toBe(false);
  });
});

describe("Undo for steps, which have no ids", () => {
  const list = (...words: string[]): ActionNode => ({ type: "sequence", stopOnError: false, steps: words.map(say) });
  const words = (t: ActionNode): unknown[] => stepsAt(t, []).map((s) => (s.type === "action" ? s.params?.message : s.type));
  /** An editor of one list, as the step list does it: what is drawn is followed, and a step goes back by its name. */
  const editor = (first: ActionNode) => {
    const names = createStepNames();
    const places = createPlaces();
    let tree = first;
    const draw = (next: ActionNode): void => {
      tree = next;
      names.follow(stepsAt(tree, []));
    };
    draw(first);
    return {
      words: () => words(tree),
      change: (to: (t: ActionNode) => ActionNode) => draw(to(tree)),
      remove(index: number): () => void {
        const ids = names.follow(stepsAt(tree, []));
        const [node, id, order] = [stepsAt(tree, [])[index]!, ids[index]!, places.order(ids)];
        draw(removeStep(tree, [], index));
        return () => draw(insertStep(tree, [], placeBack(names.follow(stepsAt(tree, [])), id, order), node));
      },
    };
  };

  it("puts each back in its place, whichever goes back first", () => {
    for (const out of [
      [0, 0],
      [1, 0],
      [2, 1],
      [2, 2],
    ])
      for (const back of [0, 1]) {
        const e = editor(list("a", "b", "c", "d"));
        const undo = out.map((index) => e.remove(index));
        undo[back]!();
        undo[1 - back]!();
        expect(e.words(), `${out.join()} back ${back}`).toEqual(["a", "b", "c", "d"]);
      }
  });

  it("knows the steps round it again after they were changed, moved, added to or read again", () => {
    const e = editor(list("a", "b", "c", "d"));
    const [a, b] = [e.remove(0), e.remove(0)];
    e.change((t) => replaceStep(t, [], 0, say("C")));
    e.change((t) => insertStep(t, [], 2, say("e")));
    a();
    e.change((t) => structuredClone(t));
    b();
    expect(e.words()).toEqual(["a", "b", "C", "d", "e"]);
    const d = e.remove(3);
    // C, which came before it, is at the top now, and what was after C before is still after that.
    e.change((t) => moveStep(t, [], 2, 0));
    d();
    expect(e.words()).toEqual(["C", "d", "a", "b", "e"]);
  });
});

describe("the add menus' search (UX-120)", () => {
  it("puts the latest choice first, once, and keeps five", () => {
    expect(withRecent(["a", "b", "c", "d", "e"], "c")).toEqual(["c", "a", "b", "d", "e"]);
    expect(withRecent(["a", "b", "c", "d", "e"], "f")).toEqual(["f", "a", "b", "c", "d"]);
  });

  it("reads anything unreadable as nothing used yet", () => {
    expect(readRecent(null)).toEqual({});
    expect(readRecent("not json")).toEqual({});
    expect(readRecent("[1,2]")).toEqual({});
    expect(readRecent(JSON.stringify({ action: ["Switch scene", 3], check: "x" }))).toEqual({ action: ["Switch scene"] });
  });
});

describe("a chance's meaning", () => {
  it("says how often a choice is picked against the others", () => {
    expect(chanceWords(2, [2, 1])).toBe("2 in 3");
    expect(chanceWords(0, [0, 1])).toBe("never");
    expect(chanceWords(5, [5, 0])).toBe("always");
  });
});
