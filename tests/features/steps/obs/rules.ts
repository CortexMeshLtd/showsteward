/** Rules that change things in OBS: what is there, the steps, and what becomes of it. */
import path from "node:path";
import { expect } from "vitest";
import { PNG } from "../../../../packages/core/src/music-folders/songs.js";
import type { FakeInput } from "../../../../packages/core/src/obs/testing.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { msOf } from "../shared/words.js";

// ------------------------------------------------------------ what is in OBS

const KINDS: Record<string, string> = {
  text: "text_gdiplus_v3",
  video: "ffmpeg_source",
  "VLC list": "vlc_source",
  picture: "image_source",
  sound: "wasapi_output_capture",
};
const isMedia = ({ kind }: FakeInput): boolean => kind === KINDS.video || kind === KINDS["VLC list"];
/** A video, or a list of them, before a rule does anything to it. */
const mediaWas = new WeakMap<FakeInput, string>();
const DOES: Record<string, (was: string) => string> = {
  PLAY: (was) => (was.startsWith("paused") ? "playing from where it was" : was === "stopped" ? "playing from the start" : was),
  PAUSE: (was) => (was.startsWith("playing") ? "paused where it was" : was),
  RESTART: () => "playing from the start",
  STOP: () => "stopped",
};
const mediaIs = (input: FakeInput): string =>
  (input.mediaActions ?? []).reduce(
    (was, action) => {
      const does = DOES[action.replace("OBS_WEBSOCKET_MEDIA_INPUT_ACTION_", "")];
      if (!does) throw new Error(`Say what OBS does when it is told "${action}"`);
      return does(was);
    },
    mediaWas.get(input) ?? "stopped",
  );

/** How it is in OBS, in a story's words, whatever kind of source it is. */
const isNow = (world: World, name: string): string => {
  const input = world.obs.source(name);
  if (input.kind === KINDS.text) return String(input.settings?.text);
  if (input.kind === KINDS.picture) return path.basename(String(input.settings?.file));
  return isMedia(input) ? mediaIs(input) : `${Math.round((input.volumeMul ?? 1) * 100)}%`;
};
const puts = (world: World, name: string, is: string): void => {
  const input = world.obs.source(name);
  if (input.kind === KINDS.text) input.settings = { ...input.settings, text: is };
  else if (input.kind === KINDS.picture) input.settings = { ...input.settings, file: `D:\\Pictures\\${is}` };
  else if (isMedia(input)) {
    input.mediaActions = [];
    mediaWas.set(input, is);
  } else input.volumeMul = Number(is.replace("%", "")) / 100;
};
const THING = /^the ([\w ]+?) "(.+)"$/;
const ON_AIR = "the scene on air";
Given("in OBS these are:", async (world: World, { rows }: Under) => {
  const things = rows.map(({ what = "", is = "" }) => {
    const [, kind = what, name = ""] = THING.exec(what) ?? [];
    const [, on, source = ""] = /^(on|off), on "(.+)"$/.exec(is) ?? [];
    if (kind !== ON_AIR && kind !== "filter" && !(kind in KINDS)) throw new Error(`Say what "the ${kind}" is in OBS, in steps/obs/rules.ts`);
    return { kind, name, is, on: on === "on", source };
  });
  const scene = things.find(({ kind }) => kind === ON_AIR)?.is;
  if (scene === undefined) throw new Error(`Say which is "${ON_AIR}"`);
  // What a filter is on is there too: a camera, when nothing else says what it is.
  const kinds = new Map(things.flatMap(({ kind, source }): [string, string][] => (kind === "filter" ? [[source, "dshow_input"]] : [])));
  for (const { kind, name } of things) if (kind in KINDS) kinds.set(name, KINDS[kind]!);
  await world.obs.scenes([{ scene, sources: [...kinds].filter(([, kind]) => kind !== KINDS.sound).map(([name]) => name) }]);
  await world.obs.does((obs) => {
    for (const { sourceName: name, sourceUuid: uuid } of world.obs.scene(scene).items) {
      obs.inputs = obs.inputs.filter((input) => input.name !== name);
      obs.inputs.push({ name, uuid, kind: kinds.get(name)!, muted: false, active: true });
    }
    for (const { kind, name, is, on, source } of things)
      if (kind === "filter") (world.obs.source(source).filters ??= []).push({ name, kind: "color_filter_v2", enabled: on });
      else if (kind !== ON_AIR) puts(world, name, is);
  });
});
Given("in OBS, {string} is {string}", puts);
Then("in OBS, {string} is {string}", (world: World, name: string, is: string) =>
  world.time.sees(() => expect({ [name]: isNow(world, name) }).toEqual({ [name]: is }), 100, 500),
);
Then("the file {string} is as I left it", async (world: World, name: string) => {
  const disk = await world.disk();
  const { now, before } = await disk.everything();
  const file = await disk.find(name);
  expect(before.get(file)).toBeDefined();
  expect(now.get(file)?.equals(before.get(file)!)).toBe(true);
});
Then("{string} came down in small steps in OBS", async (world: World, name: string) => {
  await world.time.settle();
  const { uuid } = world.obs.source(name);
  const steps = world.obs.asked.flatMap(({ requestType, requestData = {} }) =>
    requestType === "SetInputVolume" && (requestData.inputName === name || requestData.inputUuid === uuid) ? [Number(requestData.inputVolumeMul)] : [],
  );
  expect(steps.length).toBeGreaterThan(5);
  for (const [i, at] of steps.entries()) {
    const before = i === 0 ? 1 : steps[i - 1]!;
    expect(at).toBeLessThanOrEqual(before);
    expect(before - at).toBeLessThan(0.1);
  }
});

// ------------------------------------------------------------ the steps

aStep(/^Turn (on|off) "([^"]+)" on "([^"]+)"(?:, and back after (.+))?$/, (_world, to, filter, source, time) =>
  actionStep("obs.set-filter", { source, filter, to, ...(time ? { backAfterMs: msOf(time) } : {}) }),
);
aStep(/^Turn "([^"]+)" the other way$/, (world, filter) => {
  const source = world.obs.it.inputs.find(({ filters }) => filters?.some(({ name }) => name === filter));
  if (!source) throw new Error(`Nothing in OBS has the filter "${filter}"`);
  return actionStep("obs.set-filter", { source: source.name, filter, to: "toggle" });
});
aStep(/^Set "([^"]+)" to "([^"]*)"$/, (_world, source, text) => actionStep("obs.set-text", { source, text }));
aStep(/^Set "([^"]+)" to (\d+)%(?: over (.+))?$/, (_world, source, percent, time) =>
  actionStep("obs.set-volume", { source, percent: Number(percent), ...(time ? { overMs: msOf(time) } : {}) }),
);
aStep(/^Change "([^"]+)" to "([^"]+)"$/, async (world, source, name) =>
  actionStep("obs.set-file", { source, file: await (await world.disk()).write(`D:\\Pictures\\${name}`, PNG) }),
);
aStep(/^Change "([^"]+)" to a file on a computer somewhere else$/, (_world, source) =>
  actionStep("obs.set-file", { source, file: "\\\\files.example.com\\pictures\\winner.png" }),
);
aStep(/^(Play|Pause|Restart|Stop) "([^"]+)"$/, (_world, does, source) => actionStep("obs.media", { source, do: does.toLowerCase() }));
const onAir = (world: World): string => world.obs.it.scenes.find(({ uuid }) => uuid === world.obs.it.programSceneUuid)!.name;
aStep(/^Show "([^"]+)" for (\d+ \w+)$/, (world, source, time) =>
  actionStep("obs.set-source-visible", { scene: onAir(world), source, visible: true, forMs: msOf(time) }),
);
aStep(/^Show "([^"]+)" in "([^"]+)"$/, (_world, source, scene) => actionStep("obs.set-source-visible", { scene, source, visible: true }));
/** Whether OBS has it or not: `Switch OBS scene: …` makes it. */
aStep(/^Switch to "([^"]+)"$/, (_world, scene) => actionStep("obs.switch-scene", { scene }));
aStep(/^Add a recording chapter "([^"]+)"$/, (_world, name) => actionStep("obs.chapter", { name }));
aStep(/^(Start|Stop) recording$/, (_world, does) => actionStep("obs.recording", { start: does === "Start" }));

// ------------------------------------------------------------ chapters

Given("OBS is too old for chapters", async (world: World) => {
  // Its remote control had none before version 5.5.
  await world.obs.closes();
  world.obs.it.webSocketVersion = "5.4.2";
  await world.obs.opens();
  await world.obs.does((obs) => obs.setRecording(true));
});
Then("the recording has {int} chapter(s) called {string}", async (world: World, count: number, name: string) => {
  await world.time.settle();
  expect(world.obs.it.record.chapters).toEqual(Array.from({ length: count }, () => name));
});
