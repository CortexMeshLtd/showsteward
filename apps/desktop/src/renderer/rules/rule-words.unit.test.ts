import type { ActionNode, Trigger } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  actionMenu,
  checksLine,
  conditionTitle,
  lowerFirst,
  NO_LABELS,
  stepDetail,
  stepKinds,
  stepsLine,
  stepTitle,
  timerHelp,
  timerTitle,
  triggerDetail,
  triggersLine,
  triggerMenuGroups,
  triggerTitle,
  variablesFor,
  WEEK_DAYS,
  type RuleLabels,
} from "./rule-words.js";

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

  it('keeps a proper name\'s capital inside a sentence, so nothing says "hype Train"', () => {
    expect(lowerFirst("Hype Train started")).toBe("Hype Train started");
    expect(lowerFirst("Twitch goal starts")).toBe("Twitch goal starts");
    expect(lowerFirst("OBS scene changed")).toBe("OBS scene changed");
    expect(lowerFirst("ShowSteward starts")).toBe("ShowSteward starts");
    expect(lowerFirst("Someone follows")).toBe("someone follows");
    expect(lowerFirst("Twitchy viewer")).toBe("twitchy viewer");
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

  it("names up to three steps one by one, in the rule editor's words", () => {
    expect(stepsLine([], LABELS)).toEqual({ lead: "", text: "Does nothing yet" });
    expect(stepsLine([act("counter.add", { counter: "c-hypes", amount: 1 }), wait(2)], LABELS).text).toBe('Add 1 to "Hypes this stream", wait 2 seconds');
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

describe("timers at a time of day or once, and Twitch's own rewards and Power-ups (gap fixes 2026-12-22)", () => {
  const timer = (more: Partial<NonNullable<Trigger["timer"]>>): NonNullable<Trigger["timer"]> => ({
    intervalSeconds: 600,
    atStreamStart: false,
    startDelaySeconds: 0,
    ...more,
  });
  it("names when a timer runs, as S-17-timers draws it, and says when a one-off has passed", () => {
    const now = new Date(2027, 0, 4, 9, 0).getTime();
    expect(timerTitle(timer({}))).toBe("Every 10 minutes");
    expect(timerTitle(timer({ mode: "daily", time: "19:30", days: [0, 1, 2, 3, 4, 5, 6] }))).toBe("Every day at 19:30");
    expect(timerTitle(timer({ mode: "daily", time: "19:30", days: [1, 2, 3, 4, 5] }))).toBe("On weekdays at 19:30");
    expect(timerTitle(timer({ mode: "daily", time: "11:00", days: [0, 6] }))).toBe("At weekends at 11:00");
    expect(timerTitle(timer({ mode: "daily", time: "18:00", days: [1, 5] }))).toBe("On Monday and Friday at 18:00");
    expect(timerTitle(timer({ mode: "once", time: "20:00", date: "2027-01-31" }), now)).toBe("Once, on Sunday 31 January at 20:00");
    expect(timerHelp(timer({ mode: "once", time: "08:00", date: "2027-01-04" }), now)).toBe("That time has passed, so it won't run. Choose a later one.");
    expect(timerHelp(timer({}), now)).toBe("It runs whether or not you are live; add the check The stream is live to run it only then.");
    expect(WEEK_DAYS.map((d) => d.short)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("names Twitch's own rewards and Power-ups by Twitch's words, or any", () => {
    expect(triggerTitle({ event: "twitch.reward.builtin", builtin: "send_highlighted_message" }, NO_LABELS)).toBe('Someone uses "Highlight my message"');
    expect(triggerTitle({ event: "twitch.power_up", powerUp: "gigantify_an_emote" }, NO_LABELS)).toBe('Someone uses "Gigantify an emote"');
    expect(triggerTitle({ event: "twitch.power_up" }, NO_LABELS)).toBe("Someone uses a Power-up");
    expect(triggerDetail({ event: "twitch.reward.builtin" }, NO_LABELS)).toBe("Any of them");
  });
});
