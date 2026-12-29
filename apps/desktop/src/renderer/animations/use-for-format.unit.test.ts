import { describe, expect, it } from "vitest";
import type { AnimationUsage, ChatCommandMessage, ThemeAlert } from "@showsteward/protocol";
import { changesOf, missingLine, rowLine, rowsFor } from "./use-for-format.js";

const alert = (key: string, own: string, pick: string | null, more: Partial<ThemeAlert> = {}): ThemeAlert =>
  ({
    key,
    alert: key.split("/")[0],
    variation: key.includes("/") ? Number(key.split("/")[1]) : null,
    label: key,
    own,
    pick,
    pickGone: false,
    ...more,
  }) as ThemeAlert;
const command = (id: string, animation: string | null, reply: string): ChatCommandMessage =>
  ({ id, name: id, animation, reply, editable: true }) as unknown as ChatCommandMessage;
const usage = {
  uses: [],
  known: true,
  fits: [
    { where: "alert", id: "raid", name: "Raid", uses: ["own-raid"], fit: { blank: [], notShown: ["amount"] } },
    { where: "reward", id: "hydrate", name: "Hydrate", uses: ["hype"], fit: null },
    { where: "rule", id: "other", name: "Not about this one", uses: ["hype"], fit: null },
  ],
} as AnimationUsage;
const rows = rowsFor("burst", {
  usage,
  alerts: [
    alert("raid", "own-raid", null),
    alert("cheer", "own-cheer", "burst"),
    alert("cheer/7", "own-big", "gone", { pickGone: true }),
    alert("follow", "burst", null),
  ],
  commands: [command("hype", "burst", ""), command("mods", null, "Mods are…")],
  rewards: { rewards: [{ id: "t1", title: "Posture check", cost: 1, madeHere: false, paused: false, enabled: true, rule: null }], unavailable: null },
});
const row = (key: string) => rows.find((r) => r.key === key)!;
const name = (id: string): string => `<${id}>`;

describe("Use this animation for", () => {
  it("lists what a theme's alerts, the commands and the rewards play now", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "alert:raid",
      "alert:cheer",
      "alert:cheer/7",
      "alert:follow",
      "command:hype",
      "command:mods",
      "rule:hydrate",
      "twitch:t1",
    ]);
    expect(row("alert:cheer/7")).toMatchObject({ now: ["own-big"], target: { id: "cheer", variation: 1 } });
    expect(row("twitch:t1").outside).toBe(true);
  });

  it("says what each box would change, and what viewers would miss", () => {
    expect(rowLine(row("alert:raid"), true, name)).toBe("Instead of <own-raid>");
    expect(missingLine(row("alert:raid"), true)).toBe("This animation doesn't show the amount.");
    expect(rowLine(row("alert:cheer"), false, name)).toBe("Goes back to <own-cheer>");
    expect(rowLine(row("command:mods"), false, name)).toBe("No animation. Replies in chat only");
  });

  it("leaves alone what can't be changed here: a theme's own, and a command with nothing else to do", () => {
    expect(row("alert:follow").locked).not.toBeNull();
    expect(row("command:hype").locked).not.toBeNull();
    expect(changesOf(rows, () => false).map((r) => r.key)).toEqual(["alert:cheer"]);
  });
});
