import { describe, expect, it } from "vitest";
import type { Wheel } from "@showsteward/protocol";
import { createPlaces } from "../shell/put-back.js";
import {
  putChoiceBack,
  removeChoice,
  wheelByRef,
  wheelStepChoices,
  commandText,
  newChoiceId,
  newChoiceLabel,
  readPastedList,
  rewardText,
  sayProblem,
  waitingWhy,
  waitWords,
  wheelLine,
  wheelWordsSample,
} from "./wheels-format.js";

const choice = (id: string, label: string, shares = 1, off = false) => ({ id: `wc-${id}000000`, label, shares, off });
const forfeits: Wheel = {
  id: "wh-forfeits1",
  name: "Forfeits",
  on: true,
  choices: [
    choice("a", "Hardcore for an hour"),
    choice("b", "No armour"),
    choice("c", "Chat picks the biome"),
    choice("d", "Swap keys"),
    choice("e", "Nothing. Lucky!", 2),
  ],
  command: { on: true, word: "spin", who: "everyone", waitSeconds: 300 },
  reward: { on: false, id: "r1", title: "Spin the wheel", cost: 2000 },
  say: { on: true, text: "{user} spun the wheel: {result}!" },
  takeOff: false,
};

describe("changes", () => {
  it("puts a choice back between its neighbours, whatever else was taken off or put back since", () => {
    const places = createPlaces();
    const ids = forfeits.choices.map((c) => c.id);
    let wheel = forfeits;
    const off = (at: number): (() => void) => {
      const choice = forfeits.choices[at]!;
      const order = places.order(wheel.choices.map((c) => c.id));
      wheel = removeChoice(choice.id)(wheel);
      return () => void (wheel = putChoiceBack(choice, order)(wheel));
    };
    const second = off(1);
    const first = off(0);
    // The first one pressed first: counted from the top, the second would come back as the third.
    second();
    expect(wheel.choices.map((c) => c.id)).toEqual(ids.slice(1));
    first();
    first();
    expect(wheel.choices).toEqual(forfeits.choices);
    const full = { ...forfeits, choices: Array.from({ length: 50 }, (_, i) => choice(`z${i}`, `n${i}`)) };
    expect(putChoiceBack(forfeits.choices[0]!, ids)(full)).toBe(full);
  });
});

describe("the step Spin a wheel (WHEEL4-7)", () => {
  const wheels = [
    { id: "wh-forfeits1", name: "Forfeits" },
    { id: "wh-dares0001", name: "Dares" },
  ];
  it("keeps the wheel's id, shows its name, and shows an older step's name as that wheel", () => {
    expect(wheelStepChoices(wheels, "wh-dares0001")).toEqual({
      shown: "wh-dares0001",
      choices: [
        { value: "wh-forfeits1", label: "Forfeits" },
        { value: "wh-dares0001", label: "Dares" },
      ],
    });
    expect(wheelStepChoices(wheels, " forfeits ").shown).toBe("wh-forfeits1");
    expect(wheelStepChoices(wheels, "wh-gone00001").choices[0]).toEqual({ value: "wh-gone00001", label: "A deleted wheel" });
    expect(wheelStepChoices(wheels, "Bonus").choices[0]).toEqual({ value: "Bonus", label: "Bonus" });
    expect(wheelByRef(wheels, "DARES")?.id).toBe("wh-dares0001");
  });
});

describe("what the scenarios of Wheels don't show", () => {
  it("sums a wheel up: its choices, those taken off, and how it is spun", () => {
    const line = (patch: Partial<Wheel>) => wheelLine({ ...forfeits, ...patch });
    expect(
      [
        {},
        { command: { ...forfeits.command, on: false } },
        { reward: { ...forfeits.reward, on: true } },
        { choices: forfeits.choices.map((c, i) => ({ ...c, off: i === 0 })) },
      ].map(line),
    ).toEqual(["5 choices · !spin", "5 choices · only you", "5 choices · !spin, Spin the wheel", "5 choices, 1 taken off · !spin"]);
  });

  it("says who can spin and how often, and what chat would see", () => {
    expect(commandText({ ...forfeits.command, who: "vips", waitSeconds: 60 })).toBe("!spin · VIPs and mods, once a minute");
    expect([0, 3_600, 300].map(waitWords)).toEqual(["as often as they like", "once an hour", "once in 5 minutes"]);
    expect([rewardText(forfeits.reward), rewardText({ on: false, id: null, title: "", cost: 0 })]).toEqual([
      "Spin the wheel · 2,000 points",
      "Choose one of your channel's rewards",
    ]);
    expect(wheelWordsSample(forfeits.say.text, { ...forfeits, choices: [choice("x", "Gone", 1, true), ...forfeits.choices] })).toBe(
      "tin_can_tom spun the wheel: Hardcore for an hour!",
    );
    expect(sayProblem("  ")).toBe("Write what it says, or switch it off.");
  });

  it("gives a new choice the first free number and an id the Core keeps, and cleans up a pasted list", () => {
    expect(newChoiceLabel(forfeits)).toBe("Choice 6");
    expect(newChoiceLabel({ ...forfeits, choices: [choice("a", "Choice 2")] })).toBe("Choice 3");
    expect(newChoiceId()).toMatch(/^wc-[a-z0-9]{10}$/);
    expect(readPastedList("- Swap keys\n\n2. No armour\n• swap KEYS\n  Chat   picks  ", 2)).toEqual({ labels: ["Swap keys", "No armour"], left: 1 });
  });

  it("says why a spin waits", () => {
    const why = (heldBy: string | null, paused = false) => waitingWhy({ heldBy, held: heldBy !== null, paused } as never);
    expect([why("you"), why("panic"), why("after-panic"), why(null, true), why(null), waitingWhy(null)]).toEqual([
      "alerts are on hold",
      "the panic button is holding alerts",
      "the panic button is holding alerts",
      "alerts are paused",
      null,
      null,
    ]);
  });
});
