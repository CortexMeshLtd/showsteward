import type { ActionNode, Show } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { RuleInput } from "../engine/index.js";
import { firstPart, fixedWords, stepsOf, type RuleOf } from "./first-part.js";
import { showsArea } from "./index.js";
import { act, FRIDAY, part, scene, setup, thing } from "./shows.harness.js";

const title = (words: string): ActionNode => act("twitch.set-title", { title: words });
const runs = (rule: string): ActionNode => act("rule.run", { rule });
const steps = (...list: ActionNode[]): ActionNode => ({ type: "sequence", steps: list, stopOnError: false });
const first = (list: ActionNode[], rules: Record<string, ReturnType<RuleOf>> = {}) =>
  firstPart(
    {
      parts: [
        part(
          1,
          "Starting soon",
          list.map((action, i) => thing(i + 1, action)),
        ),
        part(2, "Chat", [thing(9, title("Later"))]),
      ],
    },
    (id) => rules[id],
  )!;

describe("what a show's first part does", () => {
  it("reads the title, category and first scene, whichever way they are set", () => {
    const { scene: to, titles, categories } = first([scene("Starting Soon"), title(" A "), act("twitch.set-category", { category: "Chess" }), scene("Live")]);
    expect([to, titles, categories]).toEqual(["Starting Soon", ["A"], ["Chess"]]);
    expect(first([act("twitch.set-title", { title: "A", category: "Chess" })]).categories).toEqual(["Chess"]);
    // The last one stands.
    expect(first([title("A"), title("B")]).titles).toEqual(["B"]);
    expect(first([act("chat.send", { text: "Hi" })])).toMatchObject({ name: "Starting soon", scene: null, titles: null, categories: null });
    // Scenes are called what they are called in OBS; one from a variable isn't known yet.
    expect(first([scene("Soon ")]).scene).toBe("Soon ");
    expect(first([scene("{counter.scene}")]).scene).toBeNull();
  });

  it("counts only on what happens whichever way it goes", () => {
    const random = (...list: ActionNode[]): ActionNode => ({ type: "random", choices: list.map((action) => ({ weight: 1, action })) });
    expect(first([random(title("A"), title("B"))]).titles).toEqual(["A", "B"]);
    expect(first([random(title("A"), act("chat.send"))]).titles).toBeNull();
    expect(first([title("C"), random(title("A"), act("chat.send"))]).titles).toEqual(["C"]);
    const when = (otherwise: ActionNode | null): ActionNode => ({ type: "first", cases: [{ when: [], action: title("A") }], otherwise });
    expect(first([when(null)]).titles).toBeNull();
    expect(first([when(title("B"))]).titles).toEqual(["A", "B"]);
  });

  it("follows a rule it runs, but not one that is off or has conditions, nor for ever", () => {
    const rule = { actions: steps(scene("Soon"), title("From the rule")), enabled: true, conditions: [] };
    const inner = { actions: runs("rule"), enabled: true, conditions: [] };
    expect(first([title("A"), runs("inner")], { rule, inner })).toMatchObject({ scene: "Soon", titles: ["From the rule"] });
    expect(first([runs("rule")], { rule: { ...rule, enabled: false } })).toMatchObject({ scene: null, titles: null });
    expect(first([runs("rule")], { rule: { ...rule, conditions: [{ kind: "live", when: "live" }] } }).titles).toBeNull();
    expect(first([runs("gone")]).titles).toBeNull();
    expect(first([runs("a"), title("A")], { a: { actions: runs("b") }, b: { actions: runs("a") } }).titles).toEqual(["A"]);
  });

  it("words are fixed when they are all the same and known now", () => {
    expect(fixedWords(["A", "A"])).toBe("A");
    expect([fixedWords(null), fixedWords(["A", "B"]), fixedWords(["Day {counter.days}"])]).toEqual([null, null, null]);
  });

  it("every step of a show, with those of the rules it runs", () => {
    const show: Pick<Show, "parts"> = { parts: [part(1, "One", [thing(1, runs("r"))]), part(2, "Two", [thing(2, scene("Live"))])] };
    expect(stepsOf(show, () => ({ actions: scene("Soon") })).map((s) => s.params.scene)).toEqual(["Soon", "Live"]);
    expect(stepsOf(null, () => undefined)).toEqual([]);
  });
});

it("the Go live question names the title and category the first part sets, by itself or by a rule it runs, when they are known", async () => {
  const { shows, store, settings, time, now, ask } = await setup();
  const rule = { name: "Names", kind: "custom", triggers: [{ event: "manual.fired" }], conditions: [], actions: title("Building the nether hub") };
  const { id } = await store.add(rule as unknown as RuleInput);
  const asked = async (...list: ActionNode[]) => {
    const show: Show = {
      ...FRIDAY,
      goLive: true,
      parts: [
        part(
          1,
          "Starting soon",
          list.map((action, i) => thing(i + 1, action)),
        ),
      ],
    };
    await settings.set(showsArea, { shows: [show], picked: show.id });
    shows.startShow("dashboard");
    await time.settle();
    const { asking } = now();
    await ask("no");
    return asking;
  };
  expect(await asked(runs(id), act("twitch.set-category", { category: "Minecraft" }))).toMatchObject({
    kind: "go-live",
    title: "Building the nether hub",
    category: "Minecraft",
    scene: null,
  });
  expect(await asked(title("Day {counter.days}"))).toMatchObject({ kind: "go-live", title: null, category: null });
});
