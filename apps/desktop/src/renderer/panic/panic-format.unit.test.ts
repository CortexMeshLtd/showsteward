import { expect, it } from "vitest";
import { PANIC_STARTING_SETTINGS, type PanicSettings, type PanicState, type PanicStep, type PanicStepState } from "@showsteward/protocol";
import {
  addStep,
  createPanicSaves,
  goneText,
  liveWarning,
  moveStep,
  newStepId,
  panicStepOf,
  panicStepRoute,
  removeStep,
  sceneChoice,
  sceneShown,
  switchStep,
  triedText,
} from "./panic-format.js";

const start = PANIC_STARTING_SETTINGS;
const emotes: PanicStep = { id: "x-1", kind: "emotes-only", on: true };
const ids = (s: PanicSettings): string[] => s.steps.map((x) => x.id);
const off = (...kinds: string[]): PanicSettings => ({ ...start, steps: start.steps.map((s) => (kinds.includes(s.kind) ? { ...s, on: false } : s)) });

it("opens at a step another page asked for", () => {
  expect(panicStepOf(panicStepRoute("scene"))).toBe("scene");
  expect(panicStepOf("#panic-button")).toBeNull();
  expect(panicStepOf('#panic-button/"]')).toBeNull();
});

it("moves, adds and removes steps; doing one twice changes nothing more, and the six stay", () => {
  const move = moveStep("scene", 0);
  expect(ids(move(start))).toEqual(["scene", "stop-alerts", "hide-overlay", "music", "followers-only", "shield-mode"]);
  expect(move(move(start))).toEqual(move(start));
  const added = addStep(emotes, 2)(start);
  expect(ids(added).indexOf("x-1")).toBe(2);
  expect(addStep(emotes)(added)).toBe(added);
  expect(newStepId(added.steps)).toBe("x-2");
  expect(ids(removeStep("x-1")(added))).toEqual(ids(start));
  expect(ids(removeStep("scene")(added))).toContain("scene");
});

it("offers OBS's scenes, the one it would pick, and says when the chosen one has gone", () => {
  expect(sceneChoice(null, ["Live", "Be right back"])).toMatchObject({ value: "Be right back", problem: null });
  expect(sceneChoice(null, ["Live"])).toMatchObject({ value: "", problem: expect.stringContaining("Choose one") as string });
  const gone = sceneChoice("Break", ["Live"]);
  expect(gone.value).toBe("Break");
  expect(gone.options.at(-1)).toEqual({ value: "Break", label: "Break (not in OBS)" });
  expect(gone.problem).toContain('no scene called "Break"');
  // OBS is closed: nothing is said about a scene it can't look for.
  expect(sceneChoice("Break", null)).toEqual({ value: "Break", options: [{ value: "Break", label: "Break" }], problem: null });
});

it("says when a step's source or filter has gone", () => {
  const blur: PanicStep = { id: "x-1", kind: "filter", on: true, source: "Webcam", filter: "Blur" };
  expect(goneText(blur, ["Webcam"], ["Blur"])).toBeNull();
  expect(goneText(blur, ["Webcam"], [])).toContain('no filter called "Blur"');
  expect(goneText(blur, [], null)).toContain('no source called "Webcam"');
  expect(goneText(blur, null, null)).toBeNull();
});

it("asks while live with only what the steps that are on will do", () => {
  const scenes = ["Live", "Be right back"];
  expect(liveWarning(start, scenes)).toBe(
    `Your viewers will see "Be right back", and chat goes followers-only with shield mode on, until you press Undo on the dashboard.`,
  );
  expect(liveWarning(off("scene", "followers-only"), scenes)).toBe(
    "Your viewers won't see your overlay, and shield mode goes on, until you press Undo on the dashboard.",
  );
  expect(liveWarning(off("stop-alerts", "hide-overlay", "scene", "followers-only", "shield-mode"), scenes)).toMatch(/^The steps that are on run for real,/);
  expect(sceneShown(off("scene"), scenes)).toBeNull();
});

it("says how Try it went, with the steps stopped by the same thing together", () => {
  const step = (title: string, reason?: string): PanicStepState => ({
    id: "scene",
    kind: "scene",
    status: reason ? "failed" : "done",
    title,
    text: title,
    did: title,
    detail: null,
    putsBack: "",
    problem: reason ? { reason, fix: "try-again", feature: null } : null,
    undo: "none",
    undone: null,
    canPutBack: false,
  });
  const state = (phase: PanicState["phase"], steps: PanicStepState[]): PanicState => ({
    phase,
    since: 1,
    endedAt: null,
    from: "studio",
    steps,
    scene: null,
    dropHeld: false,
    held: null,
    heldCommands: 0,
    pressAgainUntil: null,
    settings: start,
  });
  expect(triedText(state("off", []))).toBeNull();
  expect(triedText(state("on", [step("A"), step("B")]))).toEqual({ text: "Panic is on. All 2 steps are done.", problems: [] });
  expect(triedText(state("on", [step("A"), step("Followers-only chat", "Twitch isn't connected."), step("Shield mode", "Twitch isn't connected.")]))).toEqual({
    text: "Panic is on. 1 of 3 steps done.",
    problems: ["Followers-only chat, Shield mode: Twitch isn't connected."],
  });
});

it("keeps two quick changes, and a refused one takes only itself back", async () => {
  let shown = start;
  let refuse = false;
  const sent: PanicSettings[] = [];
  const saves = createPanicSaves(
    (next) => {
      sent.push(next);
      return refuse ? Promise.reject(new Error("no")) : Promise.resolve(next);
    },
    (s) => void (shown = s),
  );
  saves.follow(start);
  const both = Promise.all([saves.change(switchStep("music", false)), saves.change(addStep(emotes))]);
  // On screen at once, before the Core has answered.
  expect(ids(shown)).toContain("x-1");
  expect(await both).toEqual([null, null]);
  expect(sent[1]!.steps.find((s) => s.id === "music")!.on).toBe(false);
  refuse = true;
  expect(await saves.change((s) => ({ ...s, shown: false }))).toEqual(expect.any(String));
  expect(shown).toEqual(sent[1]);
});
