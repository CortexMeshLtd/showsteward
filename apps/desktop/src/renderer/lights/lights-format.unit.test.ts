import { describe, expect, it } from "vitest";
import { HA_ACTION, HUE_ACTION, type HaState, type HueState, type Rule, type RuleView } from "@showsteward/protocol";
import { studioTitle } from "../studio/studio-routes.js";
import {
  bridgeLine,
  certificateWords,
  countdown,
  fingerprintLines,
  foundHeading,
  foundLine,
  groupsLine,
  haBanner,
  haCardLine,
  haLine,
  hostOf,
  hueBanner,
  hueCardLine,
  hueChip,
  isHaRoute,
  isHueRoute,
  namesLine,
  readAgainLine,
  signedInLine,
  triedWords,
  tryChoices,
  usedByWords,
  usesOf,
} from "./lights-format.js";

const DEC_22 = new Date(2026, 11, 22, 18, 0).getTime();
const NOW = new Date(2026, 11, 23, 9, 0).getTime();

const room = (name: string, lights: number) => ({ id: name, name, groupedLight: null, lights: Array.from({ length: lights }, (_, i) => `${name}-${i}`) });
const hue = (over: Partial<HueState> = {}): HueState => ({
  available: true,
  adult: true,
  effectsNoteSeen: true,
  bridge: { id: "b1", name: "Upstairs", address: "192.168.1.40", pairedAt: DEC_22 },
  health: "connected",
  finding: { phase: "idle", found: [], finderNextAt: null, problem: null },
  pairing: null,
  pairFailed: null,
  lists: {
    rooms: [room("Office", 4), room("Living room", 5), room("Hallway", 2)],
    zones: [room("Desk", 3)],
    lights: Array.from({ length: 11 }, (_, i) => ({ id: `l${i}`, name: `Light ${i}`, colour: true, whites: true, signals: [] })),
    scenes: [],
  },
  listsAt: NOW,
  ...over,
});
const ha = (over: Partial<HaState> = {}): HaState => ({
  available: true,
  address: "http://homeassistant.local:8123",
  name: "Home",
  version: "2026.12.1",
  auth: { kind: "signed-in", user: "Sam", madeAt: DEC_22 },
  certificate: null,
  health: "connected",
  finding: { phase: "idle", found: [] },
  signingIn: null,
  signInProblem: null,
  lists: {
    areas: [],
    lights: Array.from({ length: 14 }, (_, i) => ({ id: `light.l${i}`, name: `Light ${i}`, area: null, colour: true })),
    scenes: [],
    scripts: [
      { id: "script.a", name: "Start the show" },
      { id: "script.b", name: "Wind down" },
      { id: "script.c", name: "Doorbell chime" },
    ],
    actions: 212,
  },
  listsAt: NOW,
  ...over,
});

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

describe("S-53 and S-54's routes", () => {
  it("are under Integrations, with their own window titles", () => {
    expect([isHueRoute("#integrations/hue"), isHaRoute("#integrations/home-assistant"), isHueRoute("#integrations/discord")]).toEqual([true, true, false]);
    expect(studioTitle("#integrations/hue", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Integrations · Philips Hue lights");
    expect(studioTitle("#integrations/home-assistant", { alertLabel: () => undefined, commandName: () => undefined })).toBe(
      "Studio · Integrations · Home Assistant",
    );
  });
});

describe("S-53's words", () => {
  it("says where the bridge is and when it was paired", () => {
    expect(bridgeLine(hue().bridge!, NOW)).toBe("192.168.1.40 on your home network · paired on 22 December");
    expect(bridgeLine(hue().bridge!, new Date(2027, 1, 1).getTime())).toBe("192.168.1.40 on your home network · paired on 22 December 2026");
    expect([foundHeading(2), foundHeading(1)]).toEqual(["Found 2 bridges on your home network:", "Found 1 bridge on your home network:"]);
  });

  it("counts down the 30 seconds for the button", () => {
    expect(countdown(NOW + 24_000, NOW)).toEqual({ text: "0:24", label: "24 seconds left", left: 24 });
    expect(countdown(NOW + 500, NOW)).toEqual({ text: "0:01", label: "1 second left", left: 1 });
    expect(countdown(NOW - 5, NOW).text).toBe("0:00");
  });

  it("lists rooms and zones as drawn, the first saying what the number is", () => {
    expect(groupsLine(hue().lists!.rooms, "none")).toBe("Office (4 lights), Living room (5), Hallway (2)");
    expect(groupsLine(hue().lists!.zones, "none")).toBe("Desk (3 lights)");
    expect(groupsLine([room("A", 1), room("B", 1), room("C", 1), room("D", 1), room("E", 1), room("F", 1)], "none")).toBe(
      "A (1 light), B (1), C (1), D (1) and 2 more",
    );
    expect(groupsLine([], "None yet")).toBe("None yet");
  });

  it("offers rooms and then zones to flash, and says which breathed", () => {
    expect(tryChoices(hue().lists).map((c) => c.label)).toEqual(["Office", "Living room", "Hallway", "Desk (zone)"]);
    expect(triedWords("Office")).toBe("The office lights breathed once");
  });

  it("writes the card's line and chip, and what is wrong when the bridge isn't well", () => {
    const uses = usesOf(
      [view({ id: "r1", name: "Raid party lights", kind: "custom" }, HUE_ACTION, {}), view({ id: "c1", name: "x", kind: "command" }, HUE_ACTION, {})],
      HUE_ACTION,
    );
    expect(hueCardLine(hue(), uses)).toBe("“Upstairs” · 3 rooms, 11 lights · used by 2 rules and commands");
    expect(hueChip(hue())).toEqual({ tone: "good", icon: "check", text: "Connected" });
    expect(hueCardLine(hue({ health: "not-answering" }), uses)).toBe("Not answering at 192.168.1.40");
    expect(hueChip(hue({ health: "different" }))).toEqual({ tone: "warn", text: "Needs you" });
    expect(hueChip(hue({ bridge: null }))).toBeNull();
    expect(hueBanner(hue())).toBeNull();
    expect(hueBanner(hue({ health: "different" }))).toMatchObject({ title: "This isn't the bridge you paired", fix: "pair" });
    for (const [health, title, card] of [
      ["certificate-ended", "Your Hue Bridge's certificate has ended", "Its certificate has ended: check this PC's date"],
      ["certificate-early", "Your Hue Bridge's certificate isn't good yet", "Its certificate isn't good yet: check this PC's date"],
    ] as const) {
      expect(hueBanner(hue({ health }))).toMatchObject({ title, text: expect.stringContaining("Check this PC's date and time.") as unknown, fix: "try-again" });
      expect(hueCardLine(hue({ health }), uses)).toBe(card);
      expect(hueChip(hue({ health }))).toEqual({ tone: "warn", text: "Needs you" });
    }
  });
});

describe("S-54's words", () => {
  it("shortens the address, and says who signed in and since when", () => {
    expect(hostOf("http://homeassistant.local:8123")).toBe("homeassistant.local:8123");
    expect(hostOf("not an address")).toBe("not an address");
    expect(foundLine({ address: "https://homeassistant.local:8123", version: "2026.12.1" })).toBe("homeassistant.local:8123 · 2026.12.1");
    expect(foundLine({ address: "http://192.168.1.20:8123", version: "" })).toBe("http://192.168.1.20:8123 · not encrypted");
    expect(signedInLine(ha().auth!, NOW)).toBe("As Sam, since 22 December");
    expect(signedInLine({ ...ha().auth!, user: null }, NOW)).toBe("Since 22 December");
  });

  it("says everything read again, areas and actions too; without the area list, no areas", () => {
    const lists = {
      areas: Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, name: `Area ${i}`, lights: 0 })),
      lights: Array.from({ length: 14 }, (_, i) => ({ id: `light.l${i}`, name: `Light ${i}`, area: null, colour: true })),
      scenes: Array.from({ length: 5 }, (_, i) => ({ id: `scene.s${i}`, name: `Scene ${i}` })),
      scripts: Array.from({ length: 3 }, (_, i) => ({ id: `script.s${i}`, name: `Script ${i}` })),
      actions: 212,
    };
    expect(readAgainLine(lists)).toBe("Read again from Home Assistant: 6 areas, 14 lights, 5 scenes, 3 scripts, 212 actions");
    expect(readAgainLine({ ...lists, areas: null, scripts: lists.scripts.slice(0, 1) })).toBe(
      "Read again from Home Assistant: 14 lights, 5 scenes, 1 script, 212 actions",
    );
  });

  it("lists three names, or three and how many more", () => {
    expect(namesLine(["Office", "Living room", "Bedroom", "Hall", "Kitchen", "Loft"], "none")).toBe("Office, Living room, Bedroom and 3 more");
    expect(namesLine(["Start the show", "Wind down", "Doorbell chime"], "none")).toBe("Start the show, Wind down, Doorbell chime");
    expect(namesLine([], "None yet")).toBe("None yet");
  });

  it("writes the card's line", () => {
    const uses = usesOf([view({ id: "r1", name: "Fan for big cheers", kind: "custom" }, HA_ACTION, {})], HA_ACTION);
    expect(haCardLine(ha(), [...uses, ...uses, ...uses])).toBe("“Home” · 14 lights, 3 scripts · used by 3 rules");
    expect(haCardLine(ha({ health: "signed-out" }), uses)).toBe("Signed out: sign in again");
    expect(haCardLine(ha({ health: "missing-key" }), uses)).toBe("Signed out: sign in again");
    expect(haCardLine(ha({ health: "not-answering" }), uses)).toBe("Not answering at homeassistant.local:8123");
    expect(haCardLine(ha({ health: "different" }), uses)).toBe("Its certificate has changed: check it");
    expect(haCardLine(ha({ health: "certificate-ended" }), uses)).toBe("Its certificate has ended: check this PC's date, or make a new one");
    expect(haCardLine(ha({ health: "certificate-early" }), uses)).toBe("Its certificate isn't good yet: check this PC's date");
  });

  it("says a certificate that only ended has ended, and never that it changed", () => {
    expect(haBanner(ha({ health: "different" }))).toMatchObject({ title: "Home Assistant's certificate has changed", fix: "look" });
    expect(haBanner(ha({ health: "certificate-ended" }))).toMatchObject({ title: "Home Assistant's certificate has ended", fix: "try-again" });
    expect(haBanner(ha({ health: "certificate-early" }))).toMatchObject({ title: "Home Assistant's certificate isn't good yet", fix: "try-again" });
    expect(haBanner(ha({ health: "connected" }))).toBeNull();
  });

  it("says when a Home Assistant at home has its own certificate, trusted on this PC (HA5-1)", () => {
    const FP = "2F:E1:BA:5B:EA:F3:72:63:BB:50:7E:54:73:91:86:52:2C:CA:7F:31:28:C1:9E:57:3F:43:9C:CA:27:88:9F:24";
    expect(haLine(ha({ address: "https://homeassistant.local:8123", certificate: { fingerprint: FP } }))).toBe(
      "https://homeassistant.local:8123 · version 2026.12.1 · its own certificate, trusted on this PC",
    );
    expect(haLine(ha({ address: "https://homeassistant.local:8123" }))).toBe("https://homeassistant.local:8123 · version 2026.12.1");
    expect(fingerprintLines(FP)).toEqual(["2F:E1:BA:5B:EA:F3:72:63:BB:50:7E:54:73:91:86:52", "2C:CA:7F:31:28:C1:9E:57:3F:43:9C:CA:27:88:9F:24"]);
    const shown = { fingerprint: FP, name: "homeassistant.local", validTo: new Date(2126, 10, 29, 7, 40).getTime(), changed: false };
    expect(certificateWords(shown, "https://homeassistant.local:8123", NOW)).toEqual({
      title: "This PC doesn't trust this Home Assistant's certificate",
      text: "If homeassistant.local:8123 is your own Home Assistant at home, with a certificate you made for it, check this fingerprint against the one your browser shows for its certificate, then trust it. ShowSteward then trusts this one certificate at this address only, and refuses it if it ever changes.",
      made: "Made out to homeassistant.local · good until 29 November 2126",
    });
    const changed = certificateWords({ ...shown, name: "", validTo: null, changed: true }, "https://homeassistant.local:8123", NOW);
    expect(changed.title).toBe("Home Assistant's certificate has changed");
    expect(changed.text).toContain("If you didn't, don't: something else may be answering at that address.");
    expect(changed.made).toBe("Made out to nobody by name");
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

  it("says who uses it", () => {
    const rule = { id: "r", title: "R", command: false, line: "", href: "" };
    const command = { ...rule, command: true };
    expect([usedByWords([]), usedByWords([rule]), usedByWords([command, command]), usedByWords([rule, command])]).toEqual([
      "not used yet",
      "used by 1 rule",
      "used by 2 commands",
      "used by 2 rules and commands",
    ]);
  });
});
