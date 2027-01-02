/** What I have set up of ShowSteward so far, from nothing at all. */
import { expect } from "vitest";
import type { DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertCalled } from "../shared/alerts.js";
import { hasCommands } from "../shared/commands.js";
import { haveReward } from "../shared/rewards.js";

/** The numbers a story says, one after another. */
const numbers = (words: string, like: RegExp): number[] => {
  const found = like.exec(words);
  if (!found) throw new Error(`"${words}" isn't as steps/shell/set-up.ts reads it: ${like}`);
  return found.slice(1).map((one) => Number(one));
};
const SERVICE: Record<string, DonationProviderId> = { "Ko-fi": "kofi", Tiltify: "tiltify" };

/** Each by what it is, with what a story says it has. */
const SET_UP: Record<string, (world: World, has: string) => Promise<unknown>> = {
  Twitch: (world, has) => world.onTwitch.isSignedIn(/^signed in as (\w+)/.exec(has)![1]),
  OBS: async (world, has) => {
    world.obs.it.obsVersion = /^version ([\d.]+)/.exec(has)![1]!;
    await world.obs.opens();
    if (has.includes("with the overlay in")) await world.overlay.ready();
  },
  Alerts: async (world, has) => {
    const [all, on] = numbers(has, /^(\d+) alerts, (\d+) of them on$/);
    const client = await world.client();
    const { alerts } = await client.request("alerts.list", {});
    expect(alerts).toHaveLength(all!);
    // The Cheer alert stays on, for a story that has it read aloud.
    const isOn = alerts.filter(({ enabled }) => enabled).sort((a) => (a.id === STARTER_ALERT_IDS.cheer ? -1 : 0));
    for (const { id } of isOn.slice(on)) await client.request("alerts.setEnabled", { id, enabled: false });
    expect((await client.request("alerts.list", {})).enabledCount).toBe(on);
  },
  Commands: async (world, has) => {
    const [commands, timers] = numbers(has, /^(\d+) commands and (\d+) timed messages$/);
    await hasCommands(world, commands!, (i) => `command${i}`);
    for (let i = 1; i <= timers!; i++) await world.timers.have(`Message ${i}`);
  },
  "Channel rewards": async (world, has) => {
    const [all, mine] = numbers(has, /^(\d+) rewards, (\d+) of them made in ShowSteward$/);
    for (let i = 1; i <= all!; i++) await haveReward(world, `Reward ${i}`, i > mine! ? [{ what: "Made on", is: "Twitch" }] : []);
  },
  Music: async (world, has) => {
    const [tracks, folders] = numbers(has, /^(\d+) tracks in (\d+) folders and Plex$/);
    await world.music.have(Array.from({ length: folders! }, (_, i) => ({ title: `Song ${i + 1}`, folder: `D:\\Music ${i + 1}` })));
    await world.plex.has("Attic", [{ name: "Music", label: "stream", songs: tracks! - folders! }]);
    await world.music.inEveryScene();
  },
  Donations: async (world, has) => {
    const [, names = "", again] = /^(.+?)(, which I must sign in to again)?$/.exec(has)!;
    for (const name of names.split(" and ")) {
      const id = SERVICE[name];
      if (!id) throw new Error(`Say which service "${name}" is, in steps/shell/set-up.ts`);
      await world.donations.connect(id);
      if (again) await world.donations.endsSignIn(id);
    }
  },
  "Read aloud": async (world, has) => {
    const [, voice, command, alert] = /^the voice (.+), used by !(\w+) and my (.+) alert$/.exec(has)!;
    const client = await world.client();
    const { voices } = await client.request("readAloud.get", {});
    const id = voices.find(({ name }) => name === voice)?.id;
    if (!id) throw new Error(`There is no voice "${voice}". There are: ${voices.map(({ name }) => name).join(" · ")}`);
    await client.request("readAloud.saveSettings", { settings: { usualVoice: id } });
    // One of those I have: how many commands there are is said of them.
    const spare = (await world.commands.all()).find(({ name }) => /^command\d+$/.test(name));
    if (spare) await client.request("commands.remove", { id: spare.id });
    await world.commands.have(command!, [{ what: "Read aloud", is: "What they typed" }]);
    const cheer = STARTER_ALERT_IDS[alertCalled(alert!.toLowerCase())];
    const now = await client.request("alerts.get", { id: cheer });
    await client.request("alerts.save", { alert: { ...now, readAloud: { voice: null, speed: 1, volume: 1, read: "message", text: "", minAmount: null } } });
  },
  "Chat filters": async (world, has) => {
    expect(has).toBe("Family friendly on, and the filter for links");
    const client = await world.client();
    await client.request("chatFilters.setFamily", { on: true });
    await client.request("chatFilters.save", { links: { on: true }, swearing: { on: false }, capitals: { on: false }, emotes: { on: false } });
  },
  Discord: async (world, has) => {
    expect(has).toBe("connected as ShowSteward, posting when I go live and my recaps");
    await world.discord.isConnected("ShowSteward");
    const client = await world.client();
    const { posts } = await client.request("discord.get", {});
    for (const post of Object.keys(posts) as (keyof typeof posts)[])
      await client.request("discord.save", { post: { post, on: post === "live" || post === "recap" } });
  },
  "Philips Hue lights": async (world, has) => {
    expect(has).toBe("a bridge called Upstairs, with 3 rooms and 11 lights");
    await world.lights.pairs();
  },
  "Home Assistant": async (world, has) => {
    expect(has).toBe("one called Home, with 3 lights and 2 scripts");
    await world.lights.signsIn();
  },
  Decks: async (world, has) => {
    expect(has).toBe("a Stream Deck connected, and one phone and one tablet paired");
    await world.decks.streamDeck.connected();
    await world.decks.phone.isPaired();
    await world.decks.tablet.isPaired();
  },
  Sounds: async (world, has) => {
    const client = await world.client();
    const { starters } = await client.request("sounds.starters", {});
    const names = starters.slice(0, parseInt(has)).map(({ name }) => name);
    expect(await client.request("sounds.addStarters", { names })).toMatchObject({ ok: true });
  },
};
Given("nothing has been set up", async (world: World) => {
  world.justInstalled();
  await world.core();
});
When("I connect OBS and add my overlay", async (world: World) => {
  await world.obs.opens();
  await world.overlay.ready();
});
Given("I have set up:", async (world: World, { rows }: Under) => {
  const strange = rows.filter(({ what = "" }) => !SET_UP[what]);
  if (strange.length > 0) throw new Error(`Say how ${strange.map(({ what }) => what).join(", ")} is set up, in steps/shell/set-up.ts`);
  world.justInstalled();
  await world.core();
  for (const { what = "", has = "" } of rows) await SET_UP[what]!(world, has);
});

at("screen").Then("{string} has a {colour} dot", async (world: World, name: string, colour: string) =>
  expect(await world.windows.front().colourOf(name)).toBe(colour),
);
