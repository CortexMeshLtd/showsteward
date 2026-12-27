import type { ActionNode } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { insertStep, moveStep, removeStep } from "./rule-form.js";
import {
  chanceWords,
  copiedStep,
  copyStep,
  everyStep,
  findStep,
  listExists,
  matches,
  menuKind,
  pasteable,
  readRecent,
  variableChip,
  withRecent,
} from "./step-tools.js";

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
  it("lists outer steps and the steps inside groups, with the paths StepList uses", () => {
    const paths = everyStep(tree()).map((s) => s.path.join("."));
    expect(paths).toEqual(["steps.0", "steps.1", "steps.1.branches.0.steps.0", "steps.1.branches.1", "steps.2", "steps.3", "steps.3.choices.0.action"]);
  });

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

describe("the copied step", () => {
  it("keeps its own copy, and every paste is a new step", () => {
    const step = say("copied");
    copyStep(step, "Send a chat message");
    (step as { params: Record<string, unknown> }).params.message = "changed later";
    const held = copiedStep();
    expect(held?.title).toBe("Send a chat message");
    const one = pasteable(held!);
    const two = pasteable(held!);
    expect(one).toEqual(say("copied"));
    expect(one).not.toBe(two);
  });
});

describe("the add menus' search (UX-120)", () => {
  it("keeps an entry whose words or whose heading hold what was typed, in any case", () => {
    expect(matches("count", "Add to a counter", "Counters")).toBe(true);
    expect(matches("COUNT", "Start a countdown", "Counters")).toBe(true);
    expect(matches("count", "Switch scene", "OBS")).toBe(false);
    expect(matches("obs", "Switch scene", "OBS")).toBe(true);
    expect(matches("  ", "Anything", null)).toBe(true);
  });

  it("names the kind of menu from its id", () => {
    expect(menuKind("action-l:")).toBe("action");
    expect(menuKind("action-l:steps.1.branches.0")).toBe("action");
    expect(menuKind("check-s:steps.2~case0")).toBe("check");
    expect(menuKind("trigger")).toBe("trigger");
  });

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
    expect(chanceWords(1, [2, 1])).toBe("1 in 3");
    expect(chanceWords(0, [0, 1])).toBe("never");
    expect(chanceWords(5, [5, 0])).toBe("always");
    expect(chanceWords(1000, [1000, 500])).toBe("1,000 in 1,500");
  });
});

describe("the Insert chips", () => {
  it("says what each variable is filled in with, and something for one it does not know", () => {
    expect(variableChip("amount")).toEqual({ token: "{amount}", help: "How much, with its currency sign" });
    expect(variableChip("greeting").help).toBe("Filled in when it runs");
  });
});
