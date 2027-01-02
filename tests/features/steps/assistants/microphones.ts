/** Microphones in OBS, and every way my assistant, or I, can let viewers hear one. */
import type { FakeInput } from "../../../../packages/core/src/obs/testing.js";
import { actionStep } from "../../run/rules-world.js";
import { actionAsk, asksTo } from "../../run/assistant-asks.js";
import { Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { gameCalled } from "../shared/games.js";
import { heardIn, mixerIs } from "../shared/mixer.js";
import { changeShow, haveShow, partOf, pickShow } from "../shared/my-show.js";

type Obs = World["obs"]["it"];
let made = 0;
/** In every scene that has it by name, it is this one. */
const isOne = ({ scenes, groups }: Obs, name: string, uuid: string): void => {
  for (const { items } of [...scenes, ...groups]) for (const item of items) if (item.sourceName === name) item.sourceUuid = uuid;
};
const input = (obs: Obs, name: string, kind: string, more: Partial<FakeInput> = {}): void => {
  const uuid = `source-${++made}`;
  obs.inputs.push({ ...{ name, uuid, kind, muted: false, active: false }, ...more });
  isOne(obs, name, uuid);
};
/** A microphone has a device of its own: two sources with the same one would be one microphone. */
const microphone = (obs: Obs, name: string, more: Partial<FakeInput> = {}): void =>
  input(obs, name, "wasapi_input_capture", { settings: { device_id: `{${name}}` }, ...more });

Given("these sources are in OBS:", async (world: World, { rows }: Under) => {
  // OBS's own microphone, which is in every scene, would be one that viewers hear already.
  await world.obs.does((obs) => {
    obs.inputs = obs.inputs.filter(({ name }) => !obs.micNames.includes(name));
    obs.micNames = [];
  });
  for (const { source = "", is = "" } of rows)
    await world.obs.does((obs) => {
      const [, inIt] = /^a group with (.+), hidden$/.exec(is) ?? [];
      if (is === "a microphone") microphone(obs, source);
      else if (is === "a microphone, muted") microphone(obs, source, { muted: true });
      else if (is === "a webcam") input(obs, source, "dshow_input");
      else if (inIt) {
        const { uuid } = world.obs.source(inIt);
        const group = `group-${++made}`;
        obs.groups.push({ name: source, uuid: group, items: [{ sceneItemId: 1, sourceName: inIt, sourceUuid: uuid, enabled: true }] });
        isOne(obs, source, group);
        for (const { items } of obs.scenes) for (const item of items) if (item.sourceName === source) item.enabled = false;
      } else throw new Error(`Say what "${is}" is in OBS`);
    });
});
const HAS: Record<string, (obs: Obs, source: string) => unknown> = {
  "Muted: Yes": (obs, source) => obs.setMuted(source, true),
  "Volume: 0": (obs, source) => (obs.inputs.find(({ name }) => name === source)!.volumeMul = 0),
  "Audio monitoring: Monitor only, not on stream": (obs, source) =>
    (obs.inputs.find(({ name }) => name === source)!.monitorType = "OBS_MONITORING_TYPE_MONITOR_ONLY"),
  "Audio tracks: None": (obs, source) => (obs.inputs.find(({ name }) => name === source)!.audioTracks = Array.from({ length: 6 }, () => false)),
};
Given("the source {string} in OBS has:", async (world: World, source: string, { rows }: Under) => {
  world.obs.source(source);
  for (const { what, is } of rows) {
    const set = HAS[`${what}: ${is}`];
    if (!set) throw new Error(`Say how a source in OBS has "${what}: ${is}"`);
    await world.obs.does((obs) => set(obs, source));
  }
});
/** In the mix of each game, and in the one there is without a game ("None"), which is on stream afterwards. */
Given("the mixer has {string}, which viewers hear in these scenes:", async (world: World, sound: string, { rows }: Under) => {
  await mixerIs(world, true);
  const uses = (id: string | null) => world.puts((client) => client.request("gameLayouts.use", { id }));
  const theme = (await (await world.client()).request("overlayTheme.get", {})).theme;
  for (const { game = "", scene = "", heard = "" } of rows) {
    if (heard !== "Yes" && heard !== "No") throw new Error(`Say "Yes" or "No" for whether "${sound}" is heard, and not "${heard}"`);
    if (game !== "None") {
      await world.puts((client) => client.request("gameLayouts.add", { name: game, group: null, theme }));
      await uses((await gameCalled(world, game)).id);
    }
    await world.puts(() => heardIn(world, sound, scene, heard === "Yes"));
  }
  await uses(null);
});
When("I add the microphone {string} to the scene {string} in OBS", (world: World, name: string, scene: string) => {
  const { items } = world.obs.scene(scene);
  return world.obs.does((obs) => {
    items.push({ sceneItemId: 90, sourceName: name, sourceUuid: "", enabled: true });
    microphone(obs, name);
  });
});
Given("OBS doesn't say {string}", (world: World, what: string) => {
  const [, scene] = /^what is in the scene "(.+)"$/.exec(what) ?? [];
  const [, source] = /^whether "(.+)" is muted$/.exec(what) ?? [];
  if (!scene && !source) throw new Error(`Say what OBS is asked for "${what}"`);
  const { uuid } = scene ? world.obs.scene(scene) : world.obs.source(source!);
  world.obs.unsaid = ({ requestType, requestData = {} }) =>
    scene ? requestType === "GetSceneItemList" && requestData.sceneUuid === uuid : requestType === "GetInputMute" && requestData.inputUuid === uuid;
});

// ------------------------------------------------------------ the ways to be heard

asksTo(/^Put "(.+)" in "(.+)"$/, "build_in_obs", (_world, _rows, name, scene) => ({
  args: { scenes: [{ name: scene, sources: [{ kind: "existing", source: name }] }] },
}));
asksTo(/^Show "(.+)" in "(.+)"$/, "set_obs_source_visible", (_world, _rows, source, scene) => ({ args: { scene, source, visible: true } }));

const switches = (scene: string) => actionStep("obs.switch-scene", { scene });
const COMMAND = "!scene";
asksTo(/^Run a command that switches OBS to "(.+)"$/, "run_action", async (world, _rows, scene) => {
  await world.commands.have(COMMAND, [{ what: "Step", is: `Switch OBS scene: ${scene}` }]);
  return { args: actionAsk("commands.run", { target: (await world.commands.now(COMMAND)).id }).args };
});
/** The first of it, which "Start or end the show" starts. */
asksTo(/^Start the part of my show that switches OBS to "(.+)"$/, "run_action", async (world, _rows, scene) => {
  await haveShow(world, "Friday");
  const part = await partOf(world, { part: "The game", scene });
  await changeShow(world, (show) => ({ ...show, parts: [part] }), "Friday");
  await pickShow(world, "Friday");
  return { args: actionAsk("shows.start-end").args };
});
asksTo(/^Save a rule that switches OBS to "(.+)"$/, "save_rule", async (world, _rows, scene) => ({
  args: {
    rule: {
      name: "Go there",
      enabled: true,
      triggers: (await world.rules.read([{ what: "Trigger", is: "Somebody follows" }])).triggers,
      actions: { type: "sequence", steps: [switches(scene)] },
    },
  },
}));
asksTo(/^Set off a panic button that switches OBS to "(.+)"$/, "run_moderation_action", async (world, _rows, scene) => {
  const client = await world.client();
  const { settings } = await client.request("panic.get", {});
  const steps = settings.steps.map((step) => (step.kind === "scene" ? { ...step, on: true, scene } : step));
  await client.request("panic.saveSettings", { settings: { ...settings, steps } });
  return { args: actionAsk("panic.press").args };
});

/** "Nobody asks me": a hotkey of mine, a button of my deck, and a rule. */
When("I switch to the scene {string} with my {string}", async (world: World, scene: string, way: string) => {
  const words = `Switch scene: ${scene}`;
  if (way === "hotkey") return world.decks.keyboard.press(words);
  if (way === "deck button") return world.decks.phone.press(words);
  if (way !== "rule") throw new Error(`Say how I switch scene with my "${way}"`);
  await world.rules.have("Go there", { steps: [switches(scene)] });
  return world.rules.run("Go there");
});
