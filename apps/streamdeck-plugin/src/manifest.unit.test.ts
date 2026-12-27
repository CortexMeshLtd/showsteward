/**
 * The plugin's manifest (manifest.ts) against Elgato's own manifest schema (the JSON schema in
 * @elgato/schemas, which the SDK depends on), and against the action list; and the inspector's view
 * of a button (inspector-view.ts).
 */
import { MIXER_CHANNEL_ICONS, REMOTE_ACTIONS, remoteAction, remoteActionsFor, type RemoteChoices } from "@showsteward/protocol";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isGlyph } from "./glyphs.js";
import { inspectorView } from "./inspector-view.js";
import { actionInput, readKeySettings } from "./settings.js";
import { actionForUuid, buildManifest, images, manifestImages, PLUGIN_UUID } from "./manifest.js";

// ---------------------------------------------------------------- Elgato's schema

type Schema = Record<string, unknown>;

/** Elgato's manifest schema, found beside the SDK (pnpm keeps a package's dependencies next to it). */
function elgatoSchema(): Schema {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sdk = realpathSync(path.join(here, "..", "node_modules", "@elgato", "streamdeck"));
  const core = realpathSync(path.join(sdk, "..", "..", "@streamdeck", "core"));
  const file = createRequire(path.join(core, "package.json")).resolve("@elgato/schemas/streamdeck/plugins/manifest.json");
  return JSON.parse(readFileSync(file, "utf8")) as Schema;
}

/**
 * The JSON Schema keywords Elgato's manifest schema uses ($ref, allOf, if/then, anyOf, type, const,
 * enum, pattern, required, properties, additionalProperties, items, minItems, maxItems,
 * uniqueItems). Its own keywords (filePath, imageDimensions) are for files, checked separately.
 */
function check(root: Schema, schema: unknown, value: unknown, at: string, problems: string[]): void {
  if (!schema || typeof schema !== "object") return;
  const s = schema as Schema;
  if (typeof s.$ref === "string") {
    const target = s.$ref
      .replace(/^#\//, "")
      .split("/")
      .reduce<unknown>((o, k) => (o as Schema)[k], root);
    check(root, target, value, at, problems);
  }
  for (const sub of (s.allOf as unknown[] | undefined) ?? []) check(root, sub, value, at, problems);
  if (s.if) {
    const fails: string[] = [];
    check(root, s.if, value, at, fails);
    if (fails.length === 0) check(root, s.then, value, at, problems);
  }
  if (Array.isArray(s.anyOf) && !s.anyOf.some((sub) => checkQuiet(root, sub, value, at))) problems.push(`${at}: matches none of anyOf`);
  const type = s.type as string | string[] | undefined;
  if (type) {
    const actual = Array.isArray(value) ? "array" : value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value;
    const types = Array.isArray(type) ? type : [type];
    if (!types.includes(actual) && !(actual === "integer" && types.includes("number")))
      return void problems.push(`${at}: is ${actual}, not ${types.join(" or ")}`);
  }
  if ("const" in s && value !== s.const) problems.push(`${at}: is not ${JSON.stringify(s.const)}`);
  if (Array.isArray(s.enum) && !s.enum.includes(value)) problems.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(s.enum)}`);
  if (typeof s.pattern === "string" && typeof value === "string" && !new RegExp(s.pattern, "u").test(value))
    problems.push(`${at}: "${value}" does not match ${s.pattern}`);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const key of (s.required as string[] | undefined) ?? []) if (!(key in obj)) problems.push(`${at}: needs ${key}`);
    const props = (s.properties as Schema | undefined) ?? {};
    for (const [key, v] of Object.entries(obj)) {
      if (key in props) check(root, props[key], v, `${at}.${key}`, problems);
      else if (s.additionalProperties === false && key !== "$schema") problems.push(`${at}: ${key} is not allowed`);
    }
  }
  if (Array.isArray(value)) {
    if (typeof s.minItems === "number" && value.length < s.minItems) problems.push(`${at}: fewer than ${s.minItems} items`);
    if (typeof s.maxItems === "number" && value.length > s.maxItems) problems.push(`${at}: more than ${s.maxItems} items`);
    if (s.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) problems.push(`${at}: items repeat`);
    value.forEach((v, i) => check(root, Array.isArray(s.items) ? s.items[i] : s.items, v, `${at}[${i}]`, problems));
  }
}
function checkQuiet(root: Schema, schema: unknown, value: unknown, at: string): boolean {
  const problems: string[] = [];
  check(root, schema, value, at, problems);
  return problems.length === 0;
}

// ---------------------------------------------------------------- the manifest

describe("the manifest", () => {
  const manifest = buildManifest();

  it("is valid by Elgato's manifest schema", () => {
    const schema = elgatoSchema();
    const problems: string[] = [];
    check(schema, schema, manifest, "manifest", problems);
    expect(problems).toEqual([]);
    // The checker does catch problems: a bad UUID and a missing field.
    const broken: string[] = [];
    check(schema, schema, { ...manifest, UUID: "Not Valid", Author: undefined }, "manifest", broken);
    expect(broken.join("\n")).toMatch(/UUID/);
  });

  it("has one Stream Deck action for each deck action, never a window action, with UUIDs that last", () => {
    const deck = remoteActionsFor("deck");
    expect(manifest.Actions.map((a) => a.UUID)).toEqual(deck.map((a) => `${PLUGIN_UUID}.${a.id}`));
    expect(new Set(manifest.Actions.map((a) => a.UUID)).size).toBe(manifest.Actions.length);
    expect(actionForUuid(`${PLUGIN_UUID}.windows.dashboard`)).toBeUndefined();
    expect(actionForUuid("com.elgato.other.alerts.pause")).toBeUndefined();
    expect(actionForUuid(`${PLUGIN_UUID}.alerts.pause`)?.label).toBe("Pause or resume alerts");
    expect(REMOTE_ACTIONS.length).toBeGreaterThan(manifest.Actions.length);
  });

  it("gives toggles two states, sliders a dial, and keeps asks and holds out of multi-actions", () => {
    const byId = (id: string) => manifest.Actions.find((a) => a.UUID === `${PLUGIN_UUID}.${id}`)!;
    expect(byId("alerts.pause").States.map((s) => s.Name)).toEqual(["Off", "On"]);
    expect(byId("alerts.pause").DisableAutomaticStates).toBe(true);
    expect(byId("alerts.skip").States).toHaveLength(1);
    expect(byId("music.stream-volume").Controllers).toEqual(["Encoder", "Keypad"]);
    expect(byId("music.stream-volume").Encoder).toMatchObject({ layout: "$B1", TriggerDescription: { Push: "Mute or unmute music" } });
    for (const id of ["mixer.volume", "mixer.ears-volume"])
      expect(byId(id), id).toMatchObject({
        Controllers: ["Encoder", "Keypad"],
        Encoder: { layout: "$B1", TriggerDescription: { Rotate: "Change the sound's volume", Push: "Mute or unmute it" } },
      });
    expect(byId("mixer.mute").States).toHaveLength(2);
    expect(byId("obs.scene").Controllers).toEqual(["Keypad"]);
    expect(byId("twitch.ad").SupportedInMultiActions).toBe(false);
    expect(byId("music.lower").SupportedInMultiActions).toBe(false);
    expect(byId("twitch.clip").SupportedInMultiActions).toBe(true);
  });

  it("names only pictures the build draws, and has a picture for every action's icon", () => {
    const { listIcons, keyGlyphs } = manifestImages();
    const drawn = new Set([
      images.pluginIcon,
      images.category,
      ...listIcons.map(images.listIcon),
      ...keyGlyphs.flatMap(({ glyph, lit }) => [images.key(glyph, "off"), ...(lit ? [images.key(glyph, "on")] : [])]),
    ]);
    const named = [manifest.Icon, manifest.CategoryIcon, ...manifest.Actions.flatMap((a) => [a.Icon, ...a.States.map((s) => s.Image)])];
    for (const name of named) expect(drawn, name).toContain(name);
    for (const info of remoteActionsFor("deck")) expect(isGlyph(info.icon), info.icon).toBe(true);
    // The mixer's dials show each sound's own icon, and its muted one.
    for (const icon of [...Object.values(MIXER_CHANNEL_ICONS), "users", "globe", "micoff", "volumeoff"]) expect(isGlyph(icon), icon).toBe(true);
  });
});

// ---------------------------------------------------------------- the inspector's view

describe("the inspector", () => {
  const status = { kind: "connected" as const, message: "Connected" };
  const choices: RemoteChoices = {
    commands: [{ id: "c1", name: "!hype" }],
    rules: [],
    animations: [],
    scenes: ["Gameplay", "BRB"],
    inputs: ["Mic", "Webcam"],
    counters: [{ id: "deaths", name: "Deaths", step: 1, min: 0 }],
    playlists: [],
    wheels: [],
    giveaways: [{ id: "gv-elden01", name: "Elden Ring key" }],
    gameLayouts: [
      { id: "default", name: "Default" },
      { id: "game-1", name: "Minecraft" },
    ],
    mixerChannels: [
      { id: "mic", name: "Microphone" },
      { id: "game", name: "Game" },
    ],
    layouts: [
      { id: "main", name: "Main" },
      { id: "brb", name: "Be right back" },
    ],
    widgets: [
      { id: "chat", name: "Chat", layouts: ["main", "brb"] },
      { id: "socials", name: "Text: Socials", layouts: ["main"] },
    ],
  };

  it("shows the list to pick from, the number to set, and why the last press failed", () => {
    const counter = inspectorView(remoteAction("counters.set")!, status, choices, null);
    expect(counter.action.target).toEqual({ kind: "counter", words: "counter", optional: false, how: "pick" });
    expect(counter.choices).toEqual([{ value: "deaths", label: "Deaths" }]);
    expect(counter.action.value).toMatchObject({ label: "Count", default: 0, required: false });

    const filter = inspectorView(remoteAction("obs.filter")!, status, choices, null);
    expect(filter.action.target?.how).toBe("text");
    expect(filter.sources?.map((s) => s.value)).toEqual(["Gameplay", "BRB", "Mic", "Webcam"]);

    const slow = inspectorView(remoteAction("chat.slow")!, status, null, "Slow mode can't be changed while offline.");
    expect(slow.choices).toBeNull();
    expect(slow.lastProblem).toBe("Slow mode can't be changed while offline.");

    const volume = inspectorView(remoteAction("music.stream-volume")!, status, choices, null);
    expect(volume.action).toMatchObject({ dial: true, value: { required: true } });
    const sound = inspectorView(remoteAction("mixer.volume")!, status, choices, null);
    expect(sound.action).toMatchObject({ dial: true, target: { kind: "mixer-channel", words: "sound", how: "pick" } });
    expect(sound.choices?.map((c) => c.label)).toEqual(["Microphone", "Game"]);
    expect(inspectorView(remoteAction("twitch.ad")!, status, choices, null).action.askFirst).toBe(true);
    expect(inspectorView(remoteAction("polls.start")!, status, choices, null).action.target?.how).toBe("poll");
    // Decision 68: Run a giveaway picks a saved one; a Coins raffle may carry its own pot, empty for the raffle's.
    expect(inspectorView(remoteAction("giveaways.run")!, status, choices, null).choices).toEqual([{ value: "gv-elden01", label: "Elden Ring key" }]);
    expect(inspectorView(remoteAction("giveaways.raffle")!, status, choices, null).action.value).toMatchObject({
      label: "The pot",
      required: false,
      blank: "The raffle's own pot.",
    });
  });

  it("a widget key picks the widget, the layout and what each press does, and sends them", () => {
    const info = remoteAction("overlay.widget")!;
    const view = inspectorView(info, status, choices, null);
    expect(view.action).toMatchObject({ target: { kind: "widget", how: "pick" }, shows: "widget", value: { blank: "It stays as it is left." } });
    expect(view.choices?.map((c) => c.label)).toEqual(["Chat", "Text: Socials"]);
    expect(view.layouts).toEqual([
      { value: "main", label: "Main", widgets: ["chat", "socials"] },
      { value: "brb", label: "Be right back", widgets: ["chat"] },
    ]);
    const settings = readKeySettings({ target: "chat", layout: "brb", show: false, value: 30 });
    expect(actionInput(info, settings)).toEqual({ target: "chat", layout: "brb", show: false, value: 30 });
    expect(actionInput(info, readKeySettings({ target: "chat", layout: "no such layout!", show: "yes" }))).toEqual({ target: "chat" });
    const whole = remoteAction("overlay.whole")!;
    expect(inspectorView(whole, status, choices, null)).toMatchObject({ action: { shows: "overlay", target: null }, layouts: null });
    expect(actionInput(whole, readKeySettings({ show: true, layout: "main" }))).toEqual({ show: true });
  });
});
