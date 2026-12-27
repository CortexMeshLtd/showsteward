import { describe, expect, it } from "vitest";
import type { Alert, AlertsList, AnimationUsage, ChatCommandMessage } from "@showsteward/protocol";
import {
  assignRoute,
  assignRouteOf,
  changesSummary,
  notShownBanner,
  OUTSIDE_REWARD,
  rowChip,
  rowLine,
  rowsFor,
  savedText,
  usageHref,
  type UseRow,
} from "./triggers-format.js";
import { alertsWord, setChanges } from "./use-whole-set.js";

const alert = (
  id: string,
  type: Alert["type"],
  name: string,
  animation: string,
  variations: { min: number; max: number | null; animation: string }[] = [],
): Alert => ({ id, type, name, animation, variations, editable: true, currency: type === "donation" ? "GBP" : null }) as unknown as Alert;
const command = (id: string, name: string, animation: string | null, reply: string): ChatCommandMessage =>
  ({ id, name, animation, reply, editable: true }) as unknown as ChatCommandMessage;

const NAMES: Record<string, string> = { confetti: "Confetti burst", "marquee-sub": "Marquee Lights: Sub", "gold-rain": "Gold rain", hype: "Hype" };
const nameOf = (id: string): string => NAMES[id] ?? id;

/** S-A11's own example: Follow already plays it, Subscription and Donation would switch, a reward has none yet. */
function example(): UseRow[] {
  const usage = {
    uses: [],
    fits: [
      { where: "alert", id: "a-follow", name: "Follow alert", uses: ["confetti"], fit: { blank: [], notShown: [] } },
      { where: "alert", id: "a-sub", name: "Subscription alert", uses: ["marquee-sub"], fit: { blank: [], notShown: [] } },
      { where: "alert", id: "a-don", name: "Ko-fi donation", uses: ["gold-rain"], fit: { blank: [], notShown: ["amount", "message"] } },
      { where: "reward", id: "r-cannon", name: "Confetti cannon", uses: [], fit: { blank: [], notShown: [] } },
    ],
  } as unknown as AnimationUsage;
  return rowsFor("confetti", {
    usage,
    alerts: [
      alert("a-follow", "follow", "Follow alert", "confetti"),
      alert("a-sub", "subscription", "Subscription alert", "marquee-sub"),
      alert("a-don", "donation", "Ko-fi donation", "gold-rain", [{ min: 20, max: null, animation: "gold-rain" }]),
    ],
    commands: [command("c-hype", "hype", "hype", "Hype!"), command("c-mods", "mods", null, "Mods are…")],
  });
}

describe("trigger assignment: rows and what they say", () => {
  it("lists alerts with their variations, then commands, then rewards, each with what it plays now", () => {
    const rows = example();
    expect(rows.map((r) => [r.key, r.section, r.title])).toEqual([
      ["alert:a-follow", "alerts", "Follow"],
      ["alert:a-sub", "alerts", "Subscription"],
      ["alert:a-don", "alerts", "Ko-fi donation"],
      ["alert:a-don:1", "alerts", "£20 or more"],
      ["command:c-hype", "commands", "!hype"],
      ["command:c-mods", "commands", "!mods"],
      ["rule:r-cannon", "rewards", "Confetti cannon"],
    ]);
    const [follow, sub, don, , hype, mods, cannon] = rows as [UseRow, UseRow, UseRow, UseRow, UseRow, UseRow, UseRow];
    expect([rowLine(follow, true, nameOf), rowChip(follow, true, nameOf)?.text]).toEqual(["Uses this animation now", "Already set"]);
    expect([rowLine(sub, true, nameOf), rowChip(sub, true, nameOf)?.text]).toEqual(["Now uses: Marquee Lights: Sub", "Replaces Marquee Lights: Sub"]);
    expect(rowLine(don, true, nameOf, ["amount", "message"])).toBe("Now uses: Gold rain, which shows the amount and message");
    expect(rowChip(don, true, nameOf)).toEqual({ tone: "warn", icon: "alert", text: "Amount and message would not be shown" });
    expect(rowLine(mods, false, nameOf)).toBe("No animation. Replies in chat only");
    expect([rowLine(cannon, true, nameOf), rowChip(cannon, true, nameOf)?.text]).toEqual(["No animation yet", "New"]);
    expect(rowChip(hype, false, nameOf)).toBeNull();
    // Unticking an alert that plays it takes it back to the one ShowSteward gave it.
    expect(rowChip({ ...sub, usesThis: true, now: ["confetti"], backTo: "marquee-sub" }, false, nameOf)?.text).toBe("Back to Marquee Lights: Sub");
  });

  it("words the footer, the warning and the saved message as the mock-up does", () => {
    const rows = example();
    const on = new Set(["alert:a-follow", "alert:a-sub", "alert:a-don", "rule:r-cannon"]);
    const ticked = (r: UseRow): boolean => on.has(r.key);
    const summary = changesSummary(rows, ticked, nameOf);
    expect(`${summary.lead} ${summary.text}`).toBe(
      "3 changes: Subscription and Ko-fi donation switch to this animation, and Confetti cannon gets its first one. Follow stays as it is.",
    );
    const banner = notShownBanner("Confetti burst", false, rows, ticked, nameOf);
    expect(banner?.title).toBe('"Confetti burst" has no text for the amount or the message');
    expect(banner?.text).toBe(
      "If you use it for Ko-fi donations, viewers will see the animation, but not £5.00 or the message. You can keep Gold rain there, or add the amount to a copy of this animation.",
    );
    expect(banner?.action).toBe("Add the amount");
    expect(savedText("Confetti burst", rows, ticked)).toBe("Saved. Confetti burst now plays for 4 things");
    expect(changesSummary(rows, (r) => r.usesThis, nameOf).lead).toBe("No changes yet.");
  });

  it("lists rewards made on Twitch too, once each, saying what ShowSteward cannot do with them", () => {
    const usage = {
      uses: [],
      fits: [
        { where: "reward", id: "rule-hydrate", name: "Hydrate", uses: ["hype"], fit: null },
        { where: "reward", id: "rule-game", name: "Choose the next game", uses: [], fit: null },
      ],
    } as unknown as AnimationUsage;
    const reward = (id: string, title: string, madeHere: boolean, rule: string | null) => ({
      id,
      title,
      cost: 100,
      madeHere,
      paused: false,
      enabled: true,
      rule,
    });
    const rows = rowsFor("confetti", {
      usage,
      alerts: [],
      commands: [],
      rewards: {
        rewards: [
          reward("t-hydrate", "Hydrate!", true, "rule-hydrate"),
          reward("t-game", "Choose the next game", false, "rule-game"),
          reward("t-posture", "Posture check", false, null),
        ],
        unavailable: null,
      },
    });
    expect(rows.map((r) => [r.key, r.title, r.target.kind, r.outside])).toEqual([
      ["rule:rule-hydrate", "Hydrate", "rule", null],
      ["rule:rule-game", "Choose the next game", "rule", OUTSIDE_REWARD],
      ["twitch:t-posture", "Posture check", "twitch-reward", OUTSIDE_REWARD],
    ]);
    const posture = rows[2] as UseRow;
    expect(posture.target).toEqual({ kind: "twitch-reward", id: "t-posture", title: "Posture check" });
    expect([rowLine(posture, true, nameOf), rowChip(posture, true, nameOf)?.text]).toEqual(["No animation yet", "New"]);
    expect(OUTSIDE_REWARD).toBe(
      "Made on Twitch or in another app. ShowSteward can play an animation when it is redeemed, but cannot change, pause or refund it.",
    );
  });
});

describe("trigger assignment: routes, links and whole sets", () => {
  it("reads its route and links each use to where it is changed", () => {
    expect(assignRoute("my anim")).toBe("#animations/my%20anim/use");
    expect(assignRouteOf("#animations/my%20anim/use")).toBe("my anim");
    expect(assignRouteOf("#animations/my-anim")).toBeNull();
    expect(assignRouteOf("#animations/my-anim/timeline")).toBeNull();
    expect(usageHref({ where: "alert", id: "a1" })).toBe("#alerts/a1");
    expect(usageHref({ where: "command", id: "c1" })).toBe("#commands/c1");
    expect(usageHref({ where: "reward", id: "r1" })).toBe("#automation");
  });

  it("says which alerts a whole set would change before replacing anything", () => {
    const alerts = [
      { id: "a1", type: "follow", name: "Follow alert", editable: true, animation: { id: "marquee-follow", name: "Marquee Lights: Follow" } },
      { id: "a2", type: "cheer", name: "Cheer alert", editable: true, animation: { id: "fireworks", name: "Fireworks" } },
      { id: "a3", type: "raid", name: "Raid alert", editable: false, animation: { id: "fireworks", name: "Fireworks" } },
    ] as unknown as AlertsList["alerts"];
    const members = [
      { id: "marquee-follow", forAlert: "follow" },
      { id: "marquee-cheer", forAlert: "cheer" },
      { id: "marquee-raid", forAlert: "raid" },
    ] as const;
    expect(setChanges(alerts, members)).toEqual({ changes: [{ title: "Cheer", from: "Fireworks" }], covered: 2 });
    // Decision record 38's five borrow: Sub upgrade the Subscriber one, Watch streak the Milestone.
    const more = [
      { id: "a4", type: "sub-upgrade", name: "Sub upgrade", editable: true, animation: { id: "marquee-subscriber", name: "Marquee Lights: Subscriber" } },
      { id: "a5", type: "watch-streak", name: "Watch streak", editable: true, animation: { id: "fireworks", name: "Fireworks" } },
    ] as unknown as AlertsList["alerts"];
    const withMilestone = [...members, { id: "marquee-subscriber", forAlert: "subscription" }, { id: "marquee-milestone", forAlert: null }] as const;
    expect(setChanges(more, withMilestone).covered).toBe(2);
    expect(setChanges(more, withMilestone).changes).toHaveLength(1);
    expect(setChanges(more, members).covered).toBe(0);
    // Decision record 60's big wins take the set's Big win, never its Milestone (both are made for no alert).
    const wins = [
      { id: "a6", type: "slots-jackpot", name: "Slots jackpot", editable: true, animation: { id: "marquee-milestone", name: "Marquee Lights: Milestone" } },
      { id: "a7", type: "big-heist", name: "Big heist", editable: true, animation: { id: "marquee-big-win", name: "Marquee Lights: Big win" } },
    ] as unknown as AlertsList["alerts"];
    const withBigWin = [...withMilestone, { id: "marquee-big-win", forAlert: null }] as const;
    expect(setChanges(wins, withBigWin)).toEqual({ changes: [{ title: "Slots jackpot", from: "Marquee Lights: Milestone" }], covered: 2 });
    expect(setChanges(wins, withMilestone).covered).toBe(0);
    // An own set's members say which slot they fill.
    const own = [
      { id: "my-mile", forAlert: null, slot: "milestone" },
      { id: "my-win", forAlert: null, slot: "big-win" },
    ] as const;
    expect(setChanges(wins, own).changes.map((c) => c.from)).toEqual(["Marquee Lights: Milestone", "Marquee Lights: Big win"]);
    expect([alertsWord(6), alertsWord(1), alertsWord(3)]).toEqual(["all six alerts", "one alert", "three alerts"]);
  });
});
