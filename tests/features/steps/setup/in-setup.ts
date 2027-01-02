/** What the steps of setup do for me: signing in to Twitch, the look and its alerts, the packs of commands, and what is in my menu. */
import { existsSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { COMMANDS_LIST_ID } from "../../../../packages/core/src/commands/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { FEATURE_SCOPES } from "../../../../packages/core/src/twitch-auth/scopes.js";
import {
  ALERT_TYPES,
  FEATURES,
  SETUP_STEPS,
  TWITCH_FEATURES,
  type AlertTypeInfo,
  type CommandPack,
  type FeatureId,
  type SetupStep,
} from "../../../../packages/protocol/src/index.js";
import { entryOf } from "../../../../apps/desktop/src/renderer/studio/features-format.js";
import { bringingOf } from "../../run/bringing-across.js";
import { button, buttonWhile } from "../../run/by-name.js";
import { putsThere } from "../../run/my-set-up.js";
import { personCalled } from "../../run/people.js";
import { restoringOf } from "../../run/restoring.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { alertsIn } from "../shared/alerts.js";
import { themeCalled } from "../shared/themes.js";
import { asks, codeAsked } from "../shared/twitch-sign-in.js";

const Core = at("core");
const asked = async <T>(world: World, what: (client: Client) => Promise<T>): Promise<T> => what(await world.client());
/** "Continue" on the last page of a step. */
const done = (client: Client, step: SetupStep) => client.request("setup.mark", { step, as: "done" });

// ------------------------------------------------------------ my Twitch channel

button("Sign in with a different one", (world) => asks(world, "broadcaster", TWITCH_FEATURES, true));
Core.When("I ask for a Twitch code", (world: World) => world.does(() => asks(world, "broadcaster", TWITCH_FEATURES)));
Core.When("I leave the Twitch step", (world: World) => world.does((client) => client.request("twitch.cancelSignIn", { slot: "broadcaster" })));
Core.When("I sign in to Twitch as {string}", (world: World, name: string) => world.onTwitch.signIn(name));
Core.When("{string} approves the code on Twitch", async (world: World, name: string) => {
  const code = codeAsked.get(world);
  if (!code) throw new Error("I have asked for no code");
  const { id, login } = personCalled(name);
  world.twitch.approve(code, { id, login, displayName: name, broadcasterType: "affiliate" });
  // Twitch is asked every five seconds whether anybody has.
  await world.time.advance(20_000);
});
/** What Twitch calls them, on the page where I say yes. */
const BASICS = [
  "bits:read",
  "channel:read:hype_train",
  "channel:read:redemptions",
  "channel:read:subscriptions",
  "moderator:read:chatters",
  "moderator:read:followers",
  "user:read:chat",
  "user:write:chat",
];
const ASKED: Record<string, readonly string[]> = {
  "everything ShowSteward can use": [...new Set(TWITCH_FEATURES.flatMap((feature) => FEATURE_SCOPES[feature]))].sort(),
  "chat, alerts and who is in chat only": BASICS,
};
Then("Twitch is asked for {string}", (world: World, what: string) => {
  const scopes = ASKED[what];
  if (!scopes) throw new Error(`Twitch is asked for one of these: ${Object.keys(ASKED).join(" · ")}`);
  expect([...world.twitch.lastScopes()].sort()).toEqual(scopes);
});
/** ShowSteward tells Twitch that it has done with it, and nothing else does. */
Core.Then("the sign-in of {string} is no longer used", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.onTwitch.signedInAs()).not.toBe(name);
  expect(world.twitch.count("/oauth2/revoke")).toBe(1);
});

// ------------------------------------------------------------ my look, and its alerts

const switches = async (world: World): Promise<Record<string, boolean>> => {
  const { alerts } = await asked(world, (client) => client.request("alerts.list", {}));
  return Object.fromEntries(alerts.map(({ id, enabled }) => [id, enabled]));
};
const switchesBefore = new WeakMap<World, Record<string, boolean>>();
/** The one in use is not used again. */
Core.When("I choose the look {string} in setup", async (world: World, name: string) => {
  const theme = await themeCalled(world, name);
  switchesBefore.set(world, await switches(world));
  await world.does(async (client) => {
    if ((await client.request("overlayTheme.get", {})).theme !== theme) await client.request("overlayTheme.use", { theme });
    await done(client, "theme");
  });
});
Core.Then("each of my alerts is on or off as it was before", async (world: World) => {
  const was = switchesBefore.get(world);
  if (!was) throw new Error("No look was chosen in setup, so there is no before");
  expect(await switches(world)).toEqual(was);
});
const labelled = (label: string): AlertTypeInfo["key"] => {
  const found = ALERT_TYPES.find((one) => one.label === label);
  if (!found) throw new Error(`There is no alert "${label}". There are: ${ALERT_TYPES.map((one) => one.label).join(" · ")}`);
  return found.key;
};
/** As the theme has it, and as no other of ShowSteward's does. */
async function isTheThemes(world: World, alert: AlertTypeInfo["key"], theme: string): Promise<{ sound: string | null }> {
  const shown = alertsIn(world).find(({ card }) => card?.alert === alert);
  if (!shown) throw new Error(`That alert hasn't played. On stream now:\n  ${world.overlay.inWords()}`);
  const inTheme = async (id: string) =>
    (await asked(world, (client) => client.request("themeAlerts.list", { theme: id }))).alerts.find(
      (one) => one.alert === STARTER_ALERT_IDS[alert] && one.variation === null,
    )!;
  const its = await inTheme(await themeCalled(world, theme));
  expect(shown.animation).toBe(its.own);
  expect((await inTheme(await themeCalled(world, theme === "Marquee" ? "Neon" : "Marquee"))).own).not.toBe(its.own);
  return its;
}
Core.Then("it looks as the theme {string} has it", async (world: World, theme: string) => {
  const last = alertsIn(world).at(-1)?.card?.alert as AlertTypeInfo["key"] | undefined;
  if (!last) throw new Error("No alert has played");
  await isTheThemes(world, last, theme);
});
/** Only where viewers would see it, and with nothing said of it when there is nowhere. */
Core.When("I play the alert {string} in setup", async (world: World, label: string) => {
  await restoringOf(world).begins();
  await world.does((client) => client.request("alerts.test", { id: STARTER_ALERT_IDS[labelled(label)], onlyIfOpen: true }));
});
Core.Then("the alert {string} of the theme {string} plays, with its sound", async (world: World, label: string, theme: string) => {
  const alert = labelled(label);
  await world.time.sees(() => expect(alertsIn(world).some(({ card }) => card?.alert === alert)).toBe(true), 100, 5_000);
  const { sound } = await isTheThemes(world, alert, theme);
  expect(sound).not.toBeNull();
  await world.time.sees(() => expect(world.overlay.sounds()).not.toEqual([]), 100, 5_000);
});

// ------------------------------------------------------------ the packs of commands

export const packs = async (world: World): Promise<CommandPack[]> => (await asked(world, (client) => client.request("commands.packs", {}))).packs;
export const packCalled = async (world: World, name: string): Promise<CommandPack> => {
  const all = await packs(world);
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`There is no pack "${name}". There are: ${all.map((one) => one.name).join(" · ")}`);
  return found;
};
/** Adding that stopped half way: "Try again" is there for it, and what I ticked still is. */
const stopped = new WeakMap<World, () => Promise<unknown>>();
Core.When("I add these packs in setup:", async (world: World, { rows }: Under) => {
  const all = await Promise.all(rows.map(({ pack = "" }) => packCalled(world, pack)));
  const said = (heading: string): string => rows.map((row) => row[heading] ?? "").find((words) => words !== "") ?? "";
  const params = { packs: all.map(({ id }) => id), discord: said("Discord invite"), socials: said("Where else to find you") };
  const adds = async (): Promise<unknown> => {
    const client = await world.client();
    const { problem } = await client.request("commands.addPacks", params);
    if (problem === null) {
      stopped.delete(world);
      return done(client, "commands");
    }
    stopped.set(world, adds);
    return { message: problem };
  };
  await world.does(adds);
});
buttonWhile(
  "Try again",
  (world) => Promise.resolve(stopped.has(world)),
  (world) => stopped.get(world)!(),
);
/** Those that are in no pack, and not the list of commands either. */
Core.When("I delete {int} of my other commands", async (world: World, count: number) => {
  const inPacks = new Set((await packs(world)).flatMap(({ commands }) => commands.map(({ name }) => name)));
  const mine = (await world.commands.all()).filter(({ id, name }) => id !== COMMANDS_LIST_ID && !inPacks.has(name));
  expect(mine.length).toBeGreaterThanOrEqual(count);
  for (const { name } of mine.slice(0, count)) await world.commands.remove(name);
});
Core.Then("each command of the pack {string} is here once", async (world: World, pack: string) => {
  const { commands } = await packCalled(world, pack);
  const here = (await world.commands.all()).map(({ name }) => name);
  expect(commands.length).toBeGreaterThan(0);
  expect(commands.map(({ name }) => ({ name, times: here.filter((one) => one === name).length }))).toEqual(commands.map(({ name }) => ({ name, times: 1 })));
});

// ------------------------------------------------------------ what it asks about my chat

const FAMILY = "Is your stream family friendly?";
Core.When("I answer {string} to {string}", async (world: World, answer: string, question: string) => {
  const on = { "Yes, keep it clean": true, "No, leave chat as it is": false }[answer];
  if (question !== FAMILY || on === undefined) throw new Error(`Setup asks "${FAMILY}", and the answer is "Yes, keep it clean" or "No, leave chat as it is"`);
  await world.does(async (client) => {
    await client.request("chatFilters.setFamily", { on });
    await done(client, "family");
  });
});

// ------------------------------------------------------------ what I brought across in it

Core.When("I bring everything across from Intermission V1 in setup", (world: World) => {
  if (!world.isNew) throw new Error("Setup is for somebody new: say that I have just installed ShowSteward");
  return bringingOf(world).brings("v1", []);
});
Core.Then("ShowSteward took no backup", async (world: World) => {
  await world.time.advance(2_000);
  const place = path.join(await world.dir(), "data", "settings", "backups");
  const all = existsSync(place) ? readdirSync(place, { recursive: true }).map(String) : [];
  expect(all.filter((name) => name.includes("pre-import"))).toEqual([]);
});

// ------------------------------------------------------------ my menu

const shown = async (world: World): Promise<FeatureId[]> => (await asked(world, (client) => client.request("features.get", {}))).shown;
const featureCalled = (label: string): FeatureId => {
  const found = FEATURES.find((id) => entryOf(id).label === label);
  if (!found) throw new Error(`"${label}" is no page that can be left out of my menu`);
  return found;
};
Core.Then('{string} is marked "In use"', async (world: World, label: string) =>
  expect((await asked(world, (client) => client.request("features.get", {}))).inUse).toContain(featureCalled(label)),
);
/** The pages that a file of somebody else's has in its menu, by the file. */
const menus = new WeakMap<World, Map<string, FeatureId[]>>();
/** "Music, Chat filters, and no Wheels": made here as they would, and then my own menu is as it was. */
export async function isAFileWithAMenu(world: World, name: string, is: string): Promise<void> {
  const [, has = "", without = ""] = /^(.+), and no (.+)$/.exec(is) ?? [];
  const pages = has.split(", ").map(featureCalled);
  expect(pages).not.toContain(featureCalled(without));
  const mine = await shown(world);
  const puts = (show: readonly FeatureId[]) =>
    world.puts((client) => client.request("features.set", { show: [...show], hide: FEATURES.filter((id) => !show.includes(id)) }));
  const disk = await world.disk();
  await puts(pages);
  const saved = await world.puts(async (client) =>
    client.request("settings.exportProfile", { path: `${await disk.folder("My files")}/${name}`, parts: ["app"], files: false }),
  );
  disk.called.set(name, saved.path);
  await puts(mine);
  menus.set(world, (menus.get(world) ?? new Map<string, FeatureId[]>()).set(name, pages));
}
Core.When("I bring in the set-up file {string} with its menu", async (world: World, name: string) => {
  const file = await (await world.disk()).find(name);
  await world.does((client) => client.request("settings.importProfile", { path: file, viewers: false, shared: true }));
});
Core.Then("my menu is the one in the file {string}, and {string}", async (world: World, name: string, more: string) => {
  const its = menus.get(world)?.get(name);
  if (!its) throw new Error(`There is no menu in the file "${name}"`);
  await world.time.settle();
  expect([...(await shown(world))].sort()).toEqual([...its, ...more.split(", ").map(featureCalled)].sort());
});

// ------------------------------------------------------------ a set-up from before something was there

/** What an older ShowSteward had kept of it, which is nothing where it had never heard of it. */
const BEFORE: Record<string, (world: World) => Promise<void>> = {
  "setup was there": (world) => forgets(world, "setup"),
  "the last step of setup was added": (world) => {
    const steps = Object.fromEntries(SETUP_STEPS.filter((step) => step !== "family").map((step) => [step, "done"]));
    world.older("setup", 1, { status: "finished", steps });
    return Promise.resolve();
  },
  "I could choose what is in the menu": (world) => forgets(world, "features"),
};
async function forgets(world: World, area: string): Promise<void> {
  await world.closeShowSteward();
  await rm(path.join(await world.dir(), "data", "settings", `${area}.json`), { force: true });
}
Given("my set-up is from before {string}", async (world: World, what: string) => {
  const before = BEFORE[what];
  if (!before) throw new Error(`Say what a set-up from before "${what}" holds. There are: ${Object.keys(BEFORE).join(" · ")}`);
  await putsThere(world, [
    { what: "Commands", is: "!hype, !socials" },
    { what: "Sub alert", is: "off" },
    { what: "Layout groups", is: "Building" },
  ]);
  await restoringOf(world).begins();
  // How far setup is, and the menu, are what the story is about.
  restoringOf(world).apart.add("setup").add("features");
  await before(world);
});
