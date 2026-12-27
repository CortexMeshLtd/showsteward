import { describe, expect, it } from "vitest";
import type { Wheel } from "@showsteward/protocol";
import { NO_LABELS, stepTitle } from "../rules/rule-words.js";
import {
  addChoices,
  chanceText,
  commandText,
  newChoiceId,
  newChoiceLabel,
  readCommandWord,
  readPastedList,
  readWheelsRoute,
  removeChoice,
  rewardText,
  sayProblem,
  sharesText,
  spinnable,
  waitingWhy,
  waitWords,
  wheelByRef,
  wheelLine,
  wheelStepChoices,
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

describe("the S-44 words", () => {
  it("gives each choice its share and chance, as the drawing does", () => {
    expect(sharesText(1)).toBe("1 share");
    expect(sharesText(2)).toBe("2 shares");
    expect(forfeits.choices.map((c) => chanceText(forfeits, c))).toEqual(["17%", "17%", "17%", "17%", "33%"]);
  });

  it("counts only the choices still on the wheel, and says Off for one taken off", () => {
    const wheel = { ...forfeits, choices: forfeits.choices.map((c, i) => (i === 4 ? { ...c, off: true } : c)) };
    expect(wheel.choices.map((c) => chanceText(wheel, c))).toEqual(["25%", "25%", "25%", "25%", "Off"]);
  });

  it("says who can spin it", () => {
    expect(commandText(forfeits.command)).toBe("!spin · everyone, once in 5 minutes");
    expect(commandText({ ...forfeits.command, who: "vips", waitSeconds: 60 })).toBe("!spin · VIPs and mods, once a minute");
    expect(waitWords(0)).toBe("as often as they like");
    expect(waitWords(3_600)).toBe("once an hour");
    expect(rewardText(forfeits.reward)).toBe("Spin the wheel · 2,000 points");
    expect(rewardText({ on: false, id: null, title: "", cost: 0 })).toBe("Choose one of your channel's rewards");
  });

  it("sums a wheel up in All your wheels", () => {
    expect(wheelLine(forfeits)).toBe("5 choices · !spin");
    expect(wheelLine({ ...forfeits, command: { ...forfeits.command, on: false } })).toBe("5 choices · only you");
    expect(wheelLine({ ...forfeits, reward: { ...forfeits.reward, on: true } })).toBe("5 choices · !spin, Spin the wheel");
  });

  it("shows what chat would see", () => {
    expect(wheelWordsSample(forfeits.say.text, forfeits)).toBe("tin_can_tom spun the wheel: Hardcore for an hour!");
  });
});

describe("what is typed", () => {
  it("reads a pasted list: one a line, without bullets, blanks or repeats, as many as fit", () => {
    expect(readPastedList("- Swap keys\n\n2. No armour\n• swap KEYS\n  Chat   picks  ", 50)).toEqual({
      labels: ["Swap keys", "No armour", "Chat picks"],
      left: 0,
    });
    expect(readPastedList("a\nb\nc", 2)).toEqual({ labels: ["a", "b"], left: 1 });
    expect(readPastedList("x".repeat(100), 1).labels[0]).toHaveLength(80);
  });

  it("reads a command word, and says what is wrong", () => {
    expect(readCommandWord(" !Spin ")).toEqual({ ok: true, word: "spin" });
    expect(readCommandWord("")).toEqual({ ok: false, why: "Write the command, such as spin." });
    expect(readCommandWord("spin it").ok).toBe(false);
  });

  it("refuses chat words Twitch would take as a command", () => {
    expect(sayProblem("{user} spun it")).toBeNull();
    expect(sayProblem("  ")).toBe("Write what it says, or switch it off.");
    expect(sayProblem("/me spins")).toContain("can't start with /");
  });

  it("reads the route", () => {
    expect(readWheelsRoute("#wheels")).toEqual({ wheel: null });
    expect(readWheelsRoute("#wheels/wh-forfeits1")).toEqual({ wheel: "wh-forfeits1" });
  });
});

describe("changes", () => {
  it("never leaves fewer than 2 choices, nor more than 50", () => {
    const two = { ...forfeits, choices: forfeits.choices.slice(0, 2) };
    expect(removeChoice(two.choices[0]!.id)(two).choices).toHaveLength(2);
    expect(removeChoice(forfeits.choices[0]!.id)(forfeits).choices).toHaveLength(4);
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `wc-${String(i).padStart(6, "0")}`, label: `n${i}`, shares: 1, off: false }));
    expect(addChoices(many)(forfeits).choices).toHaveLength(50);
  });

  it("names and numbers new choices so the Core keeps them", () => {
    expect(newChoiceLabel(forfeits)).toBe("Choice 6");
    expect(newChoiceId()).toMatch(/^wc-[a-z0-9]{10}$/);
  });

  it("lists the wheels switched on for the Run menu", () => {
    expect(
      spinnable({
        wheels: [
          { wheel: forfeits, rev: 1 },
          { wheel: { ...forfeits, id: "wh-other0001", name: "Off one", on: false }, rev: 1 },
        ],
      }),
    ).toEqual([{ id: "wh-forfeits1", name: "Forfeits" }]);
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

  it("is titled by the wheel's name, never its id", () => {
    const step = (wheel: string) => ({ type: "action" as const, action: "wheel.spin", params: { wheel } });
    const labels = { ...NO_LABELS, wheelName: (ref: string) => wheelByRef(wheels, ref)?.name };
    expect(stepTitle(step("wh-dares0001"), labels)).toBe('Spin "Dares"');
    expect(stepTitle(step("forfeits"), labels)).toBe('Spin "Forfeits"');
    expect(stepTitle(step("wh-gone00001"), labels)).toBe("Spin a wheel");
    expect(stepTitle(step("wh-dares0001"), NO_LABELS)).toBe("Spin a wheel");
  });
});

describe("why spins wait (WHEEL4-4)", () => {
  it("says when alerts are held, paused or held by the panic button, and nothing when they only wait their turn", () => {
    expect(waitingWhy({ heldBy: "you", held: true, paused: false })).toBe("alerts are on hold");
    expect(waitingWhy({ heldBy: null, held: false, paused: true })).toBe("alerts are paused");
    expect(waitingWhy({ heldBy: "panic", held: true, paused: false })).toBe("the panic button is holding alerts");
    expect(waitingWhy({ heldBy: "after-panic", held: true, paused: false })).toBe("the panic button is holding alerts");
    expect(waitingWhy({ heldBy: null, held: false, paused: false })).toBeNull();
    expect(waitingWhy(null)).toBeNull();
  });
});
