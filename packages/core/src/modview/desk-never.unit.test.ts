/**
 * Never for mods (S-55, S-22-mods; decision record 64), judged at each press: a deck button must be ticked for mods, its
 * action must not be OBS, an ad or the streamer's windows, and a command or rule is judged by every step it would run,
 * the rules it runs included, as they are now. Not knowing opens nothing (lesson 31). And the parts of a wheel a mod may
 * change: their change is laid over the streamer's wheel, which keeps its own parts and its choices' ids (lesson 98).
 */
import { deckButtonFor, type ActionNode, type DeckButton, type Wheel } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { deckPressNever, partNeverForMods, ruleNeverForMods, type RuleLookup, type ShowNow } from "./desk-never.js";
import { gamesChangeWords, modWheelOf, wheelChangeWords, wheelVersion, withModWheel } from "./desk-parts.js";

const step = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
const seq = (...steps: ActionNode[]): ActionNode => ({ type: "sequence", steps, stopOnError: false });

const RULES: Record<string, { name: string; actions: ActionNode }> = {
  hype: { name: "!hype", actions: seq(step("chat.send", { text: "Hype!" }), { type: "wait", ms: 500 }, step("counter.add", { counter: "c1" })) },
  lights: { name: "Lights", actions: seq(step("chat.send", { text: "x" }), { type: "parallel", branches: [step("home-assistant.run", {})] }) },
  scene: { name: "Scene", actions: step("obs.scene", { scene: "BRB" }) },
  calls: { name: "Calls lights", actions: step("rule.run", { rule: "lights" }) },
  loop: { name: "Loop", actions: step("rule.run", { rule: "loop" }) },
  gone: { name: "Gone", actions: step("rule.run", { rule: "deleted" }) },
  odd: { name: "Odd", actions: step("something.new", {}) },
  web: { name: "Web", actions: { type: "random", choices: [{ weight: 1, action: step("web.request", {}) }] } },
};
const rules: RuleLookup = (id) => (RULES[id] ? { id, ...RULES[id] } : null);
const forMods = (button: DeckButton): DeckButton => ({ ...button, forMods: true });

describe("never for mods", () => {
  it("follows every step and the rules a rule runs", () => {
    expect(ruleNeverForMods("hype", rules, null)).toBeNull();
    expect(ruleNeverForMods("lights", rules, null)).toBe('"Lights" uses Home Assistant, which is never for mods.');
    expect(ruleNeverForMods("scene", rules, null)).toBe('"Scene" uses OBS, which is never for mods.');
    expect(ruleNeverForMods("calls", rules, null)).toBe('"Lights" uses Home Assistant, which is never for mods.');
    expect(ruleNeverForMods("web", rules, null)).toBe('"Web" sends a web request, which is never for mods.');
    expect(ruleNeverForMods("gone", rules, null)).toBe("It runs a rule that has been deleted.");
    expect(ruleNeverForMods("odd", rules, null)).toBe(`"Odd" has a step ShowSteward can't check for mods, which is never for mods.`);
    // A rule that runs itself is followed once, and what it does is judged.
    expect(ruleNeverForMods("loop", rules, null)).toBeNull();
  });

  it("refuses a deck button not ticked, never for mods, held down, or running what is never for mods", () => {
    expect(deckPressNever(deckButtonFor("alerts.pause"), rules, null)).toBe("The streamer hasn't let mods press that button.");
    expect(deckPressNever(forMods(deckButtonFor("alerts.pause")), rules, null)).toBeNull();
    expect(deckPressNever(forMods(deckButtonFor("obs.scene", { target: "BRB" })), rules, null)).toBe("OBS is never for mods.");
    expect(deckPressNever(forMods(deckButtonFor("twitch.ad", { value: 90 })), rules, null)).toBe("Ads are never for mods.");
    expect(deckPressNever(forMods(deckButtonFor("twitch.snooze-ad")), rules, null)).toBe("Ads are never for mods.");
    expect(deckPressNever(forMods(deckButtonFor("music.lower")), rules, null)).toBe("A button that is held down can't be pressed from the mod view.");
    expect(deckPressNever(forMods(deckButtonFor("commands.run", { target: "hype" })), rules, null)).toBeNull();
    // The rule was changed after the button was ticked: judged as it is now.
    expect(deckPressNever(forMods(deckButtonFor("rules.run", { target: "calls" })), rules, null)).toBe(
      '"Lights" uses Home Assistant, which is never for mods.',
    );
    expect(deckPressNever(forMods(deckButtonFor("rules.run", { target: "deleted" })), rules, null)).toBe("It runs a rule that has been deleted.");
  });

  it("lets mods press every giveaway button, and run a rule that runs a giveaway (decision 68)", () => {
    for (const action of ["giveaways.close", "giveaways.draw", "giveaways.accept", "giveaways.redraw", "giveaways.pick", "giveaways.raffle"] as const)
      expect(deckPressNever(forMods(deckButtonFor(action)), rules, null), action).toBeNull();
    expect(deckPressNever(forMods(deckButtonFor("giveaways.run", { target: "gv-abc123" })), rules, null)).toBeNull();
    const giveawayRules: RuleLookup = (id) =>
      id === "gw"
        ? {
            id,
            name: "Giveaway time",
            actions: seq(step("giveaway.run", { giveaway: "gv-abc123" }), step("giveaway.close"), step("giveaway.draw"), step("raffle.start")),
          }
        : null;
    expect(ruleNeverForMods("gw", giveawayRules, null)).toBeNull();
  });
});

describe("moving the running order (decision 71)", () => {
  const part = (n: number, name: string, action: ActionNode) => ({ id: `pt-00000${n}`, name, things: [{ id: `th-00000${n}`, action }] });
  const PARTS = [
    part(1, "Hello", step("program.run")),
    part(2, "Building", step("obs.switch-scene", { scene: "Game" })),
    part(3, "Break", seq(step("obs.set-muted"), step("rule.run", { rule: "music" }))),
    part(4, "Lights out", step("rule.run", { rule: "lights" })),
    part(5, "Call home", step("web.request")),
  ];
  const at = (index: number): ShowNow => ({ parts: PARTS, at: index });
  const with_: RuleLookup = (id) =>
    id === "music"
      ? { id, name: "Music", actions: step("obs.switch-scene", { scene: "BRB" }) }
      : id === "on"
        ? { id, name: "Onwards", actions: seq(step("chat.send"), step("show.next")) }
        : id === "slow"
          ? { id, name: "Slowly", actions: seq({ type: "wait", ms: 500 }, step("show.next")) }
          : id === "go"
            ? { id, name: "Go", actions: step("show.start") }
            : rules(id);

  it("lets a part change scenes, itself or by a rule, and nothing that reaches the streamer's PC, home or network", () => {
    expect(PARTS.map((p) => partNeverForMods(p, with_))).toEqual([
      'The part "Hello" can only be started by the streamer: it runs a program on the streamer\'s computer, which is never for mods.',
      null,
      null,
      'The part "Lights out" can only be started by the streamer: "Lights" uses Home Assistant, which is never for mods.',
      'The part "Call home" can only be started by the streamer: it sends a web request, which is never for mods.',
    ]);
  });

  it("judges a deck button by the part it would start, as the show is now", () => {
    const press = (action: Parameters<typeof deckButtonFor>[0], show: ShowNow | null) => deckPressNever(forMods(deckButtonFor(action)), with_, show);
    expect(press("shows.next", at(1))).toBeNull();
    expect(press("shows.next", at(2))).toContain('The part "Lights out"');
    expect(press("shows.back", at(1))).toContain('The part "Hello"');
    expect(press("shows.back", at(2))).toBeNull();
    expect(press("shows.start-end", at(-1))).toContain('The part "Hello"');
    expect(press("shows.start-end", at(1))).toBeNull();
    expect(press("shows.next", null)).toBeNull();
  });

  it("judges a rule that moves the show by the part it moves to, and by every part when it waits first", () => {
    expect(ruleNeverForMods("on", with_, at(1))).toBeNull();
    expect(ruleNeverForMods("on", with_, at(3))).toContain('The part "Call home"');
    expect(ruleNeverForMods("slow", with_, at(1))).toContain('The part "Hello"');
    expect(ruleNeverForMods("go", with_, at(-1))).toContain('The part "Hello"');
  });
});

describe("a mod's wheel", () => {
  const wheel: Wheel = {
    id: "wh-aaaaaaaaaaaa",
    name: "Punishments",
    on: true,
    choices: [
      { id: "wc-000000000001", label: "Talk like a pirate", shares: 1, off: true },
      { id: "wc-000000000002", label: "No armour", shares: 2, off: false },
    ],
    command: { on: true, word: "spin", who: "everyone", waitSeconds: 300 },
    reward: { on: false, id: null, title: "", cost: 0 },
    say: { on: true, text: "{user} spun the wheel: {result}!" },
    takeOff: true,
  };

  it("keeps the streamer's parts and each kept choice's id, and words the change", () => {
    const seen = modWheelOf(wheel);
    const next = withModWheel(wheel, { ...seen, choices: [...seen.choices.slice(1), { text: "Speak only in rhymes", share: 1 }] });
    expect(next.command).toEqual(wheel.command);
    expect(next.say).toEqual(wheel.say);
    expect(next.choices[0]).toEqual(wheel.choices[1]);
    expect(next.choices[1]).toMatchObject({ label: "Speak only in rhymes", shares: 1, off: false });
    expect(next.choices[1]!.id).toMatch(/^wc-[0-9a-f]{12}$/);
    expect(wheelChangeWords(wheel, next)).toBe('added "Speak only in rhymes", took out "Talk like a pirate"');
  });

  it("has a version only what mods see changes", () => {
    expect(wheelVersion({ ...wheel, command: { ...wheel.command, word: "spinny" } })).toBe(wheelVersion(wheel));
    expect(wheelVersion({ ...wheel, name: "Forfeits" })).not.toBe(wheelVersion(wheel));
  });

  it("words a games change as D-50 does", () => {
    const before = {
      slots: {
        on: true,
        bets: { min: 10, max: 100 },
        waitSeconds: 30,
        jackpot: { oneIn: 100, pays: 20 },
        three: { oneIn: 20, pays: 5 },
        two: { oneIn: 4, pays: 2 },
      },
      heist: { on: true, bets: { min: 10, max: 5000 }, gatherSeconds: 60, waitMinutes: 10, chances: { small: 5, medium: 5, large: 6 }, pays: 2 },
      duel: { on: false, bets: { min: 10, max: 5000 }, waitSeconds: 120, acceptSeconds: 60 },
    };
    expect(gamesChangeWords(before, { ...before, heist: { ...before.heist, chances: { ...before.heist.chances, small: 3 } } })).toBe(
      "Heist: crews of 1 to 4 get away 3 in 10, was half",
    );
    expect(gamesChangeWords(before, { ...before, duel: { ...before.duel, on: true } })).toBe("switched on Duel");
  });
});
