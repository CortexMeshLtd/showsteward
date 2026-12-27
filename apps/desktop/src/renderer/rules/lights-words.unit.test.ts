import { describe, expect, it } from "vitest";
import { HA_ACTION, HUE_ACTION, type ActionNode, type HaAction, type HueLists } from "@showsteward/protocol";
import { findActions, firstHaTarget, firstHueTarget, hueFlashesFor, hueLightsOf } from "./lights-fields.js";
import { haPlainWords, haStepLine, hueParams, huePlainWords, hueStepLine, lightsActionGap, lightsMenuItems, lightsNewParams } from "./lights-words.js";

const office = { kind: "room", id: "r1", name: "Office" } as const;
const step = (action: string, params: Record<string, unknown>): Extract<ActionNode, { type: "action" }> => ({ type: "action", action, params });

describe("decision 63's steps, folded and in plain words", () => {
  it("folds a Hue step as drawn in S-17-lights", () => {
    expect(hueStepLine({ target: office })).toBe("Office: pink at 80%, over 0.4 seconds · put back after 30 seconds");
    expect(
      hueStepLine({
        target: { kind: "zone", id: "z1", name: "Desk" },
        do: "scene",
        scene: { id: "s1", name: "Party" },
        putBack: { on: true, after: 1, unit: "minutes" },
      }),
    ).toBe("Desk: the Party scene · put back after 1 minute");
    expect(hueStepLine({ target: office, do: "flash", flash: { how: "blink-colour", colours: ["#ff5ca8"], seconds: 10 } })).toBe(
      "Office: blink pink for 10 seconds",
    );
    expect(hueStepLine({ target: office, do: "flash", flash: { how: "swap", colours: ["#ff5ca8", "#3d7bff"], seconds: 5 } })).toBe(
      "Office: swap pink and blue for 5 seconds",
    );
    expect(hueStepLine({ target: office, do: "off", fadeSeconds: 1, putBack: { on: false, after: 5, unit: "minutes" } })).toBe(
      "Office: turn off, over 1 second",
    );
    expect(hueStepLine({ target: office, colour: "#12ab34", fadeSeconds: 0, putBack: { on: false, after: 1, unit: "seconds" } })).toBe(
      "Office: #12AB34 at 80%, at once",
    );
    expect(hueStepLine({})).toBe("No lights chosen yet");
  });

  it("says a Hue step in plain words", () => {
    expect(huePlainWords({ target: office })).toBe("make the office lights pink at 80% and put them back after 30 seconds");
    expect(huePlainWords({ target: office, do: "flash" })).toBe("blink the office lights pink");
    expect(huePlainWords({ target: office, do: "flash", flash: { how: "breathe", colours: ["#ff5ca8"], seconds: 1 } })).toBe(
      "make the office lights breathe once",
    );
  });

  it("folds a Home Assistant step as drawn in S-17-ha", () => {
    expect(
      haStepLine({
        what: "action",
        action: { id: "fan.turn_on", name: "Fan: Turn on" },
        targets: [{ id: "fan.desk_fan", name: "Desk fan" }],
        data: { percentage: 60 },
        putBack: { on: true, after: 2, unit: "minutes" },
      }),
    ).toBe("Desk fan: Fan: Turn on, 60% · put back after 2 minutes");
    expect(
      haStepLine({
        what: "action",
        action: { id: "light.turn_on", name: "Light: Turn on" },
        data: { brightness_pct: 50 },
        putBack: { on: true, after: 2, unit: "minutes" },
      }),
    ).toBe("Light: Turn on, 50%");
    expect(haStepLine({ what: "scene", scene: { id: "scene.party", name: "Party" }, fadeSeconds: 2 })).toBe("Turn on the scene “Party” · over 2 seconds");
    expect(haStepLine({ what: "script", script: { id: "script.start", name: "Start the show" } })).toBe("The script Start the show");
    expect(haStepLine({ what: "lights", target: { kind: "area", id: "office", name: "Office" }, do: "flash" })).toBe("Office: a short flash");
    expect(haStepLine({ what: "action" })).toBe("No action chosen yet");
  });

  it("says a Home Assistant step in plain words, with put back only where it can be", () => {
    expect(
      haPlainWords({
        what: "action",
        action: { id: "fan.turn_on", name: "Fan: Turn on" },
        targets: [{ id: "fan.desk_fan", name: "Desk fan" }],
        putBack: { on: true, after: 2, unit: "minutes" },
      }),
    ).toBe("run the Home Assistant action “Fan: Turn on” and put it back after 2 minutes");
    expect(haPlainWords({ what: "scene", scene: { id: "scene.party", name: "Party" }, putBack: { on: true, after: 2, unit: "minutes" } })).toBe(
      "turn on the Home Assistant scene “Party”",
    );
  });

  it("reads what it can of a damaged step and takes the rest from the defaults", () => {
    expect(hueParams({ target: office, brightness: 900 })).toMatchObject({ target: office, brightness: 80, do: "colour" });
  });
});

describe("Add a step's Lights and other apps", () => {
  const both = new Set([HUE_ACTION, HA_ACTION]);
  it("greys each app with its reason until it is connected, and marks both New", () => {
    expect(lightsMenuItems(both, { hue: "Connect your Hue Bridge first, in Integrations.", ha: null })).toEqual([
      { action: HUE_ACTION, label: "Philips Hue lights", isNew: true, unavailable: "Connect your Hue Bridge first, in Integrations." },
      { action: HA_ACTION, label: "Home Assistant", isNew: true },
    ]);
    expect(lightsMenuItems(new Set([HA_ACTION]), { hue: null, ha: null }).map((i) => i.label)).toEqual(["Home Assistant"]);
  });

  it("starts a new step on the first room, or area, and says what is missing", () => {
    expect(lightsNewParams(HUE_ACTION, { hueTarget: office })).toMatchObject({ target: office, do: "colour", fadeSeconds: 0.4 });
    expect(lightsNewParams(HA_ACTION, {})).toMatchObject({ what: "lights", target: null });
    expect(lightsNewParams("chat.send", {})).toBeUndefined();
    expect(lightsActionGap(step(HUE_ACTION, {}))).toBe("Choose the lights.");
    expect(lightsActionGap(step(HUE_ACTION, { target: { kind: "light", id: "l1", name: "Lamp" }, do: "scene" }))).toBe("A Hue scene is for a room or a zone.");
    expect(lightsActionGap(step(HA_ACTION, { what: "script" }))).toBe("Choose the script.");
    expect(lightsActionGap(step(HA_ACTION, { what: "lights", target: { kind: "area", id: "a", name: "A" } }))).toBeNull();
  });
});

describe("the steps' choices", () => {
  const lists: HueLists = {
    rooms: [{ id: "r1", name: "Office", groupedLight: "g1", lights: ["l1", "l2"] }],
    zones: [{ id: "z1", name: "Desk", groupedLight: "g2", lights: ["l2"] }],
    lights: [
      { id: "l1", name: "Lamp", colour: true, whites: true, signals: ["on_off", "on_off_color", "alternating"] },
      { id: "l2", name: "Strip", colour: false, whites: true, signals: ["on_off"] },
    ],
    scenes: [],
  };

  it("offers only the flashes every chosen light can do", () => {
    expect(hueFlashesFor(hueLightsOf(lists, office))).toEqual(["blink", "breathe"]);
    expect(hueFlashesFor(hueLightsOf(lists, { kind: "light", id: "l1", name: "Lamp" }))).toEqual(["blink", "blink-colour", "swap", "breathe"]);
    expect(hueFlashesFor([])).toEqual(["blink", "blink-colour", "swap", "breathe"]);
  });

  it("starts on the first room, else zone, else light; and the first area, else light", () => {
    expect(firstHueTarget(lists)).toEqual({ kind: "room", id: "r1", name: "Office" });
    expect(firstHueTarget({ ...lists, rooms: [] })).toEqual({ kind: "zone", id: "z1", name: "Desk" });
    expect(firstHueTarget(null)).toBeNull();
    expect(firstHaTarget({ areas: null, lights: [{ id: "light.lamp", name: "Lamp", area: null, colour: true }], scenes: [], scripts: [], actions: 0 })).toEqual(
      {
        kind: "light",
        id: "light.lamp",
        name: "Lamp",
      },
    );
  });

  it("finds an action by its name or its Home Assistant name", () => {
    const action = (id: string, name: string): HaAction => ({ id, name, description: "", target: true, fields: [] });
    const all = [action("fan.turn_on", "Fan: Turn on"), action("fan.set_percentage", "Fan: Set speed"), action("light.turn_on", "Light: Turn on")];
    expect(findActions(all, "fan turn").map((a) => a.id)).toEqual(["fan.turn_on"]);
    expect(findActions(all, "set_percentage").map((a) => a.id)).toEqual(["fan.set_percentage"]);
    expect(findActions(all, "")).toHaveLength(3);
  });
});
