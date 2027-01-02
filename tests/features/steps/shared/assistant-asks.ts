/**
 * What a scenario of more than one part asks my assistant to do, and what it sends ShowSteward for it (run/assistant-asks.ts). It
 * finds each thing by its name, as an assistant does; what it looked up on the way is left out of what its page lists.
 */
import type { ChatFilterSettings } from "../../../../packages/protocol/src/index.js";
import { actionAsk, asksTo } from "../../run/assistant-asks.js";
import type { World } from "../../run/world.js";
import { gameCalled } from "./games.js";

type Rows = Record<string, string>[];
/** A table of "what | is", as one thing. */
export const said = (rows: Rows): Record<string, string> => Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
/** Only these can be said of it. */
export function only(rows: Rows, ...known: string[]): Record<string, string> {
  const all = said(rows);
  const strange = Object.keys(all).filter((what) => !known.includes(what));
  if (strange.length > 0) throw new Error(`Say what "${strange.join('", "')}" is to an assistant. It knows: ${known.join(" · ")}`);
  return all;
}
const count = (words: string): number => Number(words.replaceAll(",", ""));

// ------------------------------------------------------------ OBS

/** Told to since then: the scene may be on air already. */
const toldToSwitch = (world: World, scene: string): (() => boolean) => {
  const before = world.obs.asked.length;
  return () => {
    const { scenes, programSceneUuid } = world.obs.it;
    const onAir = scenes.find(({ uuid }) => uuid === programSceneUuid)?.name;
    return onAir === scene && world.obs.asked.slice(before).some(({ requestType }) => requestType === "SetCurrentProgramScene");
  };
};
asksTo(/^Switch OBS to the scene "?(.+?)"?$/, "switch_obs_scene", async (world, _rows, scene) => {
  // A scene that is spoken of is one of mine.
  if (world.obs.it.running) await world.obs.hasScene(scene);
  return { args: { scene }, isDone: toldToSwitch(world, scene) };
});
asksTo(/^(Mute|Unmute) "(.+)" in OBS$/, "set_obs_muted", (world, _rows, how, input) => ({
  args: { input, muted: how === "Mute" },
  isDone: () => world.obs.source(input).muted === (how === "Mute"),
}));
asksTo(/^Put the game layout "(.+)" on stream$/, "use_game_layout", async (world, _rows, name) => ({
  args: { game: name === "Default" ? null : (await gameCalled(world, name)).id },
}));

// ------------------------------------------------------------ the stream, by the deck's actions

/** An action that needs more said than its name, under the tool that runs it. */
const does = (words: RegExp, id: string, input: (world: World, ...found: string[]) => Promise<Record<string, unknown>> | Record<string, unknown>): void =>
  asksTo(words, actionAsk(id).tool, async (world, _rows, ...found) => ({ args: { action: id, ...(await input(world, ...found)) } }));
asksTo(/^Run an? ([\d,]+)-second ad$/, "run_ad", (_world, _rows, seconds) => ({ args: { seconds: count(seconds) } }));
does(/^Start the poll "(.+)"$/, "polls.start", (_world, question) => ({ poll: { question, choices: ["Yes", "No"], seconds: 120, pointsPerVote: null } }));
does(/^Start the prediction "(.+)"$/, "predictions.start", (_world, question) => ({ prediction: { question, outcomes: ["Yes", "No"], seconds: 120 } }));
does(/^Add (\d+) to the counter "(.+)"$/, "counters.add", async (world, by, name) => ({ target: (await world.counters.now(name)).id, value: count(by) }));
asksTo(/^Raid (\w+)$/, "start_raid", (world, _rows, channel) => {
  // It is there on Twitch, to be raided.
  world.raids.channel(channel);
  return { args: { channel } };
});
asksTo(/^Time out (\w+)$/, "timeout_viewer", (world, _rows, user) => ({
  args: { user, seconds: 60 },
  isDone: () => world.onTwitch.sentSince.some(({ rows }) => rows.some(({ what }) => what === "Time out")),
}));

// ------------------------------------------------------------ my set-up

asksTo("Save a counter", "save_counter", (world, rows) => {
  const { Name: name } = only(rows, "Name");
  return { args: { name }, isDone: async () => (await world.counters.named(name!)) !== null };
});
asksTo(/^Add the !(\w+) command$/, "save_command", (world, rows, name) => {
  const { Reply: reply = `This is !${name}` } = only(rows, "Reply");
  return { args: { name, reply }, isDone: async () => (await world.commands.named(name)) !== null };
});
asksTo(/^Delete the !(\w+) command$/, "delete_rule", async (world, _rows, name) => ({
  args: { id: (await world.commands.now(name)).id },
  isDone: async () => (await world.commands.named(name)) === null,
}));
asksTo("Save a command group", "save_command_group", async (world, rows) => {
  const { Name: name, Commands: commands = "" } = only(rows, "Name", "Commands");
  const ids = [];
  for (const one of commands.split(", ").filter(Boolean)) ids.push((await world.commands.now(one)).id);
  return { args: { name, commands: ids } };
});
const groupId = async (world: World, name: string): Promise<string> => {
  const { groups = [] } = await (await world.client()).request("commands.list", {});
  const found = groups.find((one) => one.name === name);
  if (!found) throw new Error(`There is no command group "${name}". There are: ${groups.map((one) => one.name).join(" · ") || "none"}`);
  return found.id;
};
asksTo(/^Switch the command group "(.+)" (on|off)$/, "set_command_group_enabled", async (world, _rows, name, how) => ({
  args: { id: await groupId(world, name), enabled: how === "on" },
}));
asksTo(/^Delete the command group "(.+)"$/, "delete_command_group", async (world, _rows, name) => ({ args: { id: await groupId(world, name) } }));

/** A setting by the words on its page: what it is called where assistants change it, and what its words are there. */
const SETTINGS: Record<string, (is: string) => Record<string, unknown>> = {
  "Wait between quotes": (is) => ({ waitSeconds: count(is) }),
};
asksTo("Change the quote book's settings", "change_setup", (_world, rows) => ({
  args: {
    part: "quotes",
    change: Object.assign(
      {},
      ...Object.entries(said(rows)).map(([what, is]) => {
        const as = SETTINGS[what];
        if (!as) throw new Error(`Say what the setting "${what}" is to an assistant`);
        return as(is);
      }),
    ) as Record<string, unknown>,
  },
}));
/** Any change of these will do: that it is asked about is what counts. */
asksTo("Change the panic button's set-up", "change_setup", async (world) => {
  const { settings } = await (await world.client()).request("panic.get", {});
  return { args: { part: "panic", change: { dropHeld: !settings.dropHeld } } };
});
asksTo("Change the chat filters", "change_setup", async (world) => {
  const { settings }: { settings: ChatFilterSettings } = await (await world.client()).request("chatFilters.get", {});
  return { args: { part: "chat-filters", change: { capitals: { ...settings.capitals, on: !settings.capitals.on } } } };
});
asksTo(/^Set (\S+) as a hotkey$/, "save_hotkey", (_world, _rows, keys) => ({ args: { action: "alerts.skip", keys } }));
asksTo("Read the animation list", "list_animations");
