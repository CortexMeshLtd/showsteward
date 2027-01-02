import type { ActionNode, Trigger } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  actionMenu,
  checksLine,
  conditionTitle,
  NO_LABELS,
  stepDetail,
  stepKinds,
  stepsLine,
  stepTitle,
  triggersLine,
  triggerMenuGroups,
  triggerTitle,
  variablesFor,
  type RuleLabels,
  plainWords,
  timerHelp,
  timerTitle,
} from "./rule-words.js";
import { newDraft } from "./rule-form.js";

const act = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
const wait = (seconds: number): ActionNode => ({ type: "wait", ms: seconds * 1000 });
const trigger = (event: string): Trigger => ({ event });

const COUNTERS = [{ id: "c-hypes", name: "Hypes this stream" }];
const LABELS: RuleLabels = {
  ...NO_LABELS,
  animationName: (id) => (id === "a-confetti" ? "Confetti burst" : undefined),
  counterName: (ref) => (COUNTERS.find((c) => c.id === ref) ?? COUNTERS.find((c) => c.name.toLowerCase() === ref.toLowerCase()))?.name,
};

describe("one vocabulary for rules, commands and read-outs (UX-060)", () => {
  it("says so for a step ShowSteward doesn't have, as the old text alert's (decision 72)", () => {
    const gone = act("overlay.alert", { kind: "follow", title: "{user}" });
    expect([stepTitle(gone, LABELS), stepDetail(gone, LABELS)]).toEqual(["overlay.alert", "Not in this copy of ShowSteward"]);
  });

  it("reads a role check with the streamer's own roles as S-17-roles does (decision record 63)", () => {
    const names: Record<string, string> = { r1: "Friend", r2: "Artist" };
    const role = (anyOf: ("subscriber" | "moderator")[], ownRoles: string[]) => ({
      kind: "role" as const,
      anyOf,
      minTier: null,
      ifFollowerUnknown: "deny" as const,
      ownRoles,
    });
    const title = (anyOf: ("subscriber" | "moderator")[], ownRoles: string[]): string => conditionTitle(role(anyOf, ownRoles), undefined, (id) => names[id]);
    expect(title(["subscriber"], ["r1"])).toBe("The viewer is a sub, or has Friend");
    expect(title([], ["r1"])).toBe("The viewer has Friend");
    expect(title(["moderator"], ["r1", "r2"])).toBe("The viewer is a mod, or has Friend or Artist");
    expect(conditionTitle(role([], ["r1"]))).toBe("The viewer has one of your roles");
  });

  it('names the first triggers, drops a repeated "Someone" and counts the rest', () => {
    const four = ["twitch.raid", "twitch.cheer", "twitch.gift.batch", "twitch.follow"].map(trigger);
    expect(triggersLine(four, NO_LABELS)).toBe("Someone raids you, cheers, gifts several subs, 1 more");
    expect(triggersLine([trigger("stream.started"), trigger("twitch.hype_train.begin")], NO_LABELS)).toBe("The stream goes live, a Hype Train starts");
    expect(triggersLine([], NO_LABELS)).toBe("No trigger yet");
  });

  it("says the first check and how many more", () => {
    expect(checksLine([])).toBe("");
    expect(checksLine([{ kind: "live", when: "live" }])).toBe("if live");
    expect(
      checksLine([
        { kind: "live", when: "offline" },
        { kind: "live", when: "live" },
      ]),
    ).toBe("if offline, 1 more check");
  });

  it("counts more steps, waits left out, and sums them up by kind", () => {
    const steps = [
      act("overlay.animation", { animation: "a-confetti" }),
      wait(1),
      act("sound.play", { sound: { source: "library", id: "airhorn" } }),
      act("chat.send", { message: "Hype!" }),
      act("chat.send", { message: "More hype!" }),
      act("obs.switch-scene", { scene: "Hype" }),
    ];
    expect(stepsLine(steps, LABELS)).toEqual({
      lead: "5 steps:",
      text: '5 steps: "Confetti burst", a sound, 2 chat messages, an OBS scene',
    });
    expect(stepKinds([act("overlay.animation", { animation: "x" }), act("overlay.animation", { animation: "y" })], LABELS)).toEqual(["2 animations"]);
  });
});

describe("a counter step names its counter (UX-119)", () => {
  it("looks the counter's name up from the id or the name the step holds", () => {
    expect(stepTitle(act("counter.add", { counter: "c-hypes", amount: 1 }), LABELS)).toBe('Add 1 to "Hypes this stream"');
    expect(stepTitle(act("counter.add", { counter: "hypes THIS stream", amount: 1 }), LABELS)).toBe('Add 1 to "Hypes this stream"');
    expect(stepTitle(act("counter.reset", { counter: "c-gone" }), LABELS)).toBe('Reset "c-gone"');
    expect(stepTitle(act("counter.add", { amount: 1 }), NO_LABELS)).toBe("Add 1 to a counter");
  });
});

describe("giveaways and the Coins raffle (decision 68)", () => {
  const labels: RuleLabels = { ...NO_LABELS, giveawayName: (id) => (id === "gv-elden01" ? "Elden Ring key" : undefined) };

  it("words the six triggers, in their own group of the menu, with the giveaway's words", () => {
    expect(triggerTitle(trigger("giveaway.opened"), NO_LABELS)).toBe("A giveaway opens");
    expect(triggerTitle(trigger("giveaway.drawn"), NO_LABELS)).toBe("A giveaway winner is drawn");
    const events = ["giveaway.opened", "giveaway.entered", "giveaway.closed", "giveaway.drawn", "giveaway.accepted", "giveaway.cancelled", "chat.message"].map(
      (type) => ({ type }),
    );
    const group = triggerMenuGroups(events).find((g) => g.heading === "Giveaways");
    expect(group?.events).toHaveLength(6);
    expect(variablesFor([trigger("giveaway.entered")])).toEqual(expect.arrayContaining(["user", "giveaway", "prize", "count"]));
    expect(variablesFor([trigger("giveaway.drawn")])).toEqual(expect.arrayContaining(["giveaway", "prize", "place"]));
  });

  it("words the four steps, naming the giveaway and the raffle's pot", () => {
    expect(stepTitle(act("giveaway.run", { giveaway: "gv-elden01" }), labels)).toBe('Run the giveaway "Elden Ring key"');
    expect(stepTitle(act("giveaway.run", { giveaway: "gv-gone00001" }), labels)).toBe("Run a giveaway");
    expect(stepDetail(act("giveaway.run", { giveaway: "gv-gone00001" }), labels)).toBe("The giveaway it runs has been deleted");
    expect(stepTitle(act("giveaway.close"), labels)).toBe("Close giveaway entries");
    expect(stepTitle(act("giveaway.draw"), labels)).toBe("Draw a giveaway winner");
    expect(stepTitle(act("raffle.start", { pot: 5000 }), labels)).toBe("Start a Coins raffle for 5,000");
    expect(stepDetail(act("raffle.start", { pot: 5000, seconds: 30 }), labels)).toBe("Open for 30 seconds");
    expect(stepDetail(act("raffle.start"), labels)).toBe("With the raffle's own pot");
    const menu = actionMenu(new Set(["giveaway.run", "giveaway.close", "giveaway.draw", "raffle.start", "wheel.spin"]), false);
    expect(menu.find((g) => g.heading === "Giveaways")?.items.map((i) => i.label)).toEqual([
      "Run a giveaway",
      "Close giveaway entries",
      "Draw a giveaway winner",
      "Start a Coins raffle",
    ]);
  });
});

describe("what the scenarios of Rules don't show", () => {
  it("says a time in hours, minutes and seconds, on which days, and when a one-off has passed", () => {
    expect([1, 45, 60, 90, 3600, 5400, 7325].map((intervalSeconds) => timerTitle({ intervalSeconds, atStreamStart: false, startDelaySeconds: 0 }))).toEqual(
      ["1 second", "45 seconds", "1 minute", "1 minute 30 seconds", "1 hour", "1 hour 30 minutes", "2 hours 2 minutes 5 seconds"].map((t) => `Every ${t}`),
    );
    const daily = (days: number[]) => timerTitle({ intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "daily", time: "08:00", days });
    expect([[1, 2, 3, 4, 5], [6, 0], [5, 1, 3], [2]].map(daily)).toEqual([
      "On weekdays at 08:00",
      "At weekends at 08:00",
      "On Monday, Wednesday and Friday at 08:00",
      "On Tuesday at 08:00",
    ]);
    const once = { intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "once" as const, time: "08:00", date: "2027-01-04" };
    const at = (hour: number) => timerHelp(once, new Date(2027, 0, 4, hour).getTime());
    expect([at(9), at(7)].map((t) => t.startsWith("That time has passed"))).toEqual([true, false]);
  });

  it("names Twitch's own rewards and Power-ups by Twitch's words", () => {
    expect(triggerTitle({ event: "twitch.reward.builtin", builtin: "send_highlighted_message" }, NO_LABELS)).toBe('Someone uses "Highlight my message"');
    expect(triggerTitle({ event: "twitch.power_up", powerUp: "gigantify_an_emote" }, NO_LABELS)).toBe('Someone uses "Gigantify an emote"');
  });

  it("says the whole rule in one sentence, and its steps in the list", () => {
    const steps = (n: number) => Array.from({ length: n }, (_, i) => act("counter.add", { counter: "c-hypes", amount: i + 1 }));
    const said = (n: number) =>
      plainWords({ ...newDraft(), triggers: [trigger("twitch.raid")], actions: { type: "sequence", stopOnError: false, steps: steps(n) } } as never, LABELS);
    const add = (n: number) => `add ${n} to "Hypes this stream"`;
    expect([0, 2, 6].map(said)).toEqual([
      "In plain words: when someone raids you, do nothing yet.",
      `In plain words: when someone raids you, ${add(1)} and ${add(2)}.`,
      `In plain words: when someone raids you, ${add(1)}, ${add(2)}, ${add(3)} and ${add(4)} and 2 more.`,
    ]);
    expect(stepsLine([], LABELS)).toEqual({ lead: "", text: "Does nothing yet" });
    expect(stepsLine([act("counter.add", { counter: "c-hypes", amount: 1 }), wait(2)], LABELS).text).toBe('Add 1 to "Hypes this stream", wait 2 seconds');
  });
});
