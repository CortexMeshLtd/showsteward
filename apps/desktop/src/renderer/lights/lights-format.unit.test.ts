import { describe, expect, it } from "vitest";
import { HA_ACTION, HUE_ACTION, type HaState, type HueState, type Rule, type RuleView } from "@showsteward/protocol";
import { certificateWords, fingerprintLines, haBanner, haCardLine, haLine, hueBanner, hueCardLine, tryChoices, usesOf } from "./lights-format.js";

const hue = (health: HueState["health"]): HueState => ({ available: true, bridge: { address: "192.168.1.40" }, health }) as HueState;
const ha = (health: HaState["health"]): HaState =>
  ({ available: true, address: "http://homeassistant.local:8123", auth: { kind: "signed-in", user: "Sam", madeAt: 0 }, health }) as HaState;

const view = (rule: Partial<Rule> & Pick<Rule, "id" | "name" | "kind">, action: string, params: Record<string, unknown>): RuleView =>
  ({
    rule: {
      enabled: true,
      triggers: rule.kind === "command" ? [{ event: "chat.command", command: { name: "lights", aliases: [] } }] : [{ event: "twitch.raid" }],
      conditions: [],
      actions: {
        type: "sequence",
        stopOnError: false,
        steps: [
          { type: "action", action: "chat.send", params: {} },
          { type: "parallel", branches: [{ type: "action", action, params }] },
        ],
      },
      whileRunning: "queue",
      alsoPlayAlert: true,
      ...rule,
    },
    stats: null,
    problems: [],
  }) as unknown as RuleView;

describe("a certificate that only ended, or isn't good yet", () => {
  it("is never called another bridge", () => {
    for (const [health, title, card] of [
      ["certificate-ended", "Your Hue Bridge's certificate has ended", "Its certificate has ended: check this PC's date"],
      ["certificate-early", "Your Hue Bridge's certificate isn't good yet", "Its certificate isn't good yet: check this PC's date"],
    ] as const) {
      expect(hueBanner(hue(health))).toMatchObject({ title, text: expect.stringContaining("Check this PC's date and time.") as unknown, fix: "try-again" });
      expect(hueCardLine(hue(health), [])).toBe(card);
    }
  });

  it("is never said to have changed", () => {
    for (const [health, title, card] of [
      ["certificate-ended", "Home Assistant's certificate has ended", "Its certificate has ended: check this PC's date, or make a new one"],
      ["certificate-early", "Home Assistant's certificate isn't good yet", "Its certificate isn't good yet: check this PC's date"],
    ] as const) {
      expect(haBanner(ha(health))).toMatchObject({ title, fix: "try-again" });
      expect(haCardLine(ha(health), [])).toBe(card);
    }
  });
});

describe("Home Assistant's own certificate", () => {
  it("is said to be trusted only when one is, and is shown whole beside a warning when it changed", () => {
    const address = "https://homeassistant.local:8123";
    expect(haLine({ ...ha("connected"), address, version: "2026.12.1", certificate: null })).toBe(`${address} · version 2026.12.1`);
    const fingerprint = "2F:E1:BA:5B:EA:F3:72:63:BB:50:7E:54:73:91:86:52:2C:CA:7F:31:28:C1:9E:57:3F:43:9C:CA:27:88:9F:24";
    expect(fingerprintLines(fingerprint).join(":")).toBe(fingerprint);
    const changed = certificateWords({ fingerprint, name: "", validTo: null, changed: true }, address, 0);
    expect(changed.text).toContain("If you didn't, don't: something else may be answering at that address.");
    expect(changed.made).toBe("Made out to nobody by name");
  });
});

describe("Flash it", () => {
  it("offers the rooms, then the zones", () => {
    const lists = { rooms: [{ id: "r", name: "Office" }], zones: [{ id: "z", name: "Desk" }] } as HueState["lists"];
    expect(tryChoices(lists).map((c) => c.label)).toEqual(["Office", "Desk (zone)"]);
  });
});

describe("Used by", () => {
  it("finds each rule's first step for the app, however deep, with the command as chat types it", () => {
    const views = [
      view({ id: "r1", name: "Raid party lights", kind: "custom" }, HUE_ACTION, { target: { kind: "room", id: "r", name: "Office" } }),
      view({ id: "c 1", name: "Lights command", kind: "command" }, HUE_ACTION, {}),
      view({ id: "r2", name: "Fan for big cheers", kind: "custom" }, HA_ACTION, {}),
    ];
    expect(usesOf(views, HUE_ACTION)).toEqual([
      {
        id: "r1",
        title: "Raid party lights",
        command: false,
        line: "Office: pink at 80%, over 0.4 seconds · put back after 30 seconds",
        href: "#automation/rule/r1",
      },
      { id: "c 1", title: "!lights", command: true, line: "No lights chosen yet", href: "#commands/c%201" },
    ]);
  });
});
