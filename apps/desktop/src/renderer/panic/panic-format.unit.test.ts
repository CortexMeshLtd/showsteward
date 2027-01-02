import { expect, it } from "vitest";
import { PANIC_STARTING_SETTINGS, type PanicSettings, type PanicStep } from "@showsteward/protocol";
import {
  addStep,
  createPanicSaves,
  goneText,
  liveWarning,
  moveStep,
  newStepId,
  putStepBack,
  removeStep,
  sceneChoice,
  sceneShown,
  switchStep,
} from "./panic-format.js";
import { createPlaces } from "../shell/put-back.js";

const start = PANIC_STARTING_SETTINGS;
const emotes: PanicStep = { id: "x-1", kind: "emotes-only", on: true };
const ids = (s: PanicSettings): string[] => s.steps.map((x) => x.id);
const off = (...kinds: string[]): PanicSettings => ({ ...start, steps: start.steps.map((s) => (kinds.includes(s.kind) ? { ...s, on: false } : s)) });

it("moves, adds and removes steps; doing one twice changes nothing more, and the six stay", () => {
  const move = moveStep("scene", 0);
  expect(ids(move(start))).toEqual(["scene", "stop-alerts", "hide-overlay", "music", "followers-only", "shield-mode"]);
  expect(move(move(start))).toEqual(move(start));
  const added = addStep(emotes)(start);
  expect(ids(added).at(-1)).toBe("x-1");
  expect(addStep(emotes)(added)).toBe(added);
  expect(newStepId(ids(added))).toBe("x-2");
  expect(ids(removeStep("x-1")(added))).toEqual(ids(start));
  expect(ids(removeStep("scene")(added))).toContain("scene");
});

it("puts a step taken off back beside the same steps when others moved", () => {
  const all: PanicSettings = { ...start, steps: [...start.steps, ...[1, 2, 3].map((n) => ({ ...emotes, id: `x-${n}` }))] };
  const moved = moveStep("scene", 8)(removeStep("x-1")(all));
  const back = ids(putStepBack(all.steps[6]!, ids(all))(moved));
  expect(back.slice(-4)).toEqual(["x-1", "x-2", "x-3", "scene"]);
  // A new step never takes the id of the last one taken off, or its Undo would find it there already.
  const places = createPlaces();
  places.order(ids(all));
  expect(newStepId(places.order(ids(removeStep("x-3")(all))))).toBe("x-4");
});

it("says nothing about a scene while OBS is closed", () => {
  // OBS is closed: nothing is said about a scene it can't look for.
  expect(sceneChoice("Break", null)).toEqual({ value: "Break", options: [{ value: "Break", label: "Break" }], problem: null });
});

it("keeps the chosen scene in the list when it has gone from OBS", () => {
  expect(sceneChoice("Break", ["Live"])).toMatchObject({ value: "Break", options: [{ value: "Live" }, { value: "Break", label: "Break (not in OBS)" }] });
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
