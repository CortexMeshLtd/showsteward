/** What Firebot has, what ShowSteward says of it, what comes across, and what is here when it is taken out again. */
import { readdir, readFile, utimes } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { problemLook } from "../../../../apps/desktop/src/renderer/settings-import/import-format.js";
import type { AnyAlertKey, ImportClash } from "../../../../packages/protocol/src/index.js";
import { bringingOf, type Choice } from "../../run/bringing-across.js";
import { V1_VIDEOS } from "../../run/v1-world.js";
import { personCalled, type Person } from "../../run/people.js";
import { restoringOf } from "../../run/restoring.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

// ------------------------------------------------------------ what Firebot has

type InFirebot = (world: World, name: string, is: string) => void;
const chat = (message: string) => ({ type: "firebot:chat", message });
const limits = (...restrictions: object[]) => ({ restrictionData: { mode: "all", restrictions } });
const roles = (...roleIds: string[]) => ({ type: "firebot:permissions", mode: "roles", roleIds });

/** What a command in Firebot does, or who may use it: "replies "Hello", for everyone". */
const COMMAND: [RegExp, (world: World, found: string[]) => { effect?: object; has?: object }][] = [
  [/^replies "(.+)"$/, (_world, [words]) => ({ effect: chat(words!) })],
  [/^replies with (\d+) letters$/, (_world, [count]) => ({ effect: chat("a".repeat(Number(count))) })],
  [/^replies with more than ShowSteward sends at once$/, () => ({ effect: chat("a".repeat(5_000)) })],
  [/^reads out what was typed$/, () => ({ effect: { type: "firebot:text-to-speech", text: "$arg[all]" } })],
  [/^and posts to Discord$/, () => ({ effect: { type: "firebot:send-discord-message", content: "Hello" } })],
  [/^one of Firebot's own$/, () => ({ effect: chat("Its own"), has: { type: "system" } })],
  [/^for everyone$/, () => ({})],
  [/^only while I am live$/, () => ({ has: { onlyTriggerWhenChannelIsLive: true } })],
  [/^for subscribers of any tier$/, () => ({ has: limits(roles("sub")) })],
  [/^for subscribers at tier 3 only$/, () => ({ has: limits(roles("tier3")) })],
  [/^for mods and subscribers$/, () => ({ has: limits(roles("mod"), roles("sub")) })],
  // Its default for more than one, said as a story says it.
  [/^both needed$/, () => ({})],
  [/^for the role "(.+)"$/, ({ firebot }, [name]) => ({ has: limits(roles(firebot.holds.viewerRoles.find((role) => role.name === name)!.id!)) })],
  [/^for one viewer by name$/, () => ({ has: limits({ type: "firebot:permissions", mode: "viewer", username: "kettle_kat" }) })],
  [/^for everyone except mods$/, () => ({ has: limits({ ...roles("mod"), invertCondition: true }) })],
];
/** The parts of it, but not where a comma is in something quoted. */
const parted = (is: string): string[] => is.match(/(?:"[^"]*"|[^",])+/g)?.map((one) => one.trim()) ?? [];

const EVENTS: Record<string, string> = { Follow: "follow", Raid: "raid", Cheer: "cheer", Sub: "sub", Gift: "subs-gifted", "Viewer arrived": "viewer-arrived" };
const IN_FIREBOT: Record<string, InFirebot> = {
  command: (world, name, is) => {
    const effects: object[] = [];
    const has: object[] = [];
    for (const one of parted(is)) {
      const [words, said] = COMMAND.find(([words]) => words.test(one)) ?? [];
      if (!words || !said) throw new Error(`Say what a command in Firebot is when it "${one}"`);
      const it = said(world, words.exec(one)!.slice(1));
      if (it.effect) effects.push(it.effect);
      if (it.has) has.push(it.has);
    }
    // One whose story is only about who may use it says something all the same.
    if (effects.length === 0) effects.push(chat("Hello"));
    world.firebot.holds.commands.push({ trigger: name, type: "custom", active: true, effects: { list: effects }, ...(Object.assign({}, ...has) as object) });
  },
  "timed message": ({ firebot }, name, is) => {
    let [words, minutes, lines] = ["Follow me!", 0, 5];
    for (const one of parted(is)) {
      const [, quoted] = /^"(.+)"$/.exec(one) ?? [];
      const [, every] = /^every (\d+) minutes$/.exec(one) ?? [];
      if (quoted) words = quoted;
      else if (every) minutes = Number(every);
      else if (one === "even with nobody around") lines = 0;
      else throw new Error(`Say what a timed message in Firebot is when it is "${one}"`);
    }
    if (minutes === 0) throw new Error(`Say how often "${name}" is posted in Firebot`);
    firebot.holds.timers.push({ name, active: true, interval: minutes * 60, requiredChatLines: lines, effects: { list: [chat(words)] } });
  },
  counter: ({ firebot }, name, is) => void firebot.holds.counters.push({ name, value: Number(is) }),
  alert: ({ firebot }, name, is) => {
    const eventId = EVENTS[name];
    const [, words] = /^"(.+)"$/.exec(is) ?? [];
    const [, amount] = /^only from (\d+) (?:viewers|bits)$/.exec(is) ?? [];
    if (!eventId || !(words || amount || is === "on" || is === "off")) throw new Error(`Say what "${name}" is in Firebot when it is "${is}"`);
    const type = name === "Raid" ? "firebot:raid-viewer-count" : "firebot:cheerbitsamount";
    firebot.holds.events.push({
      sourceId: "twitch",
      eventId,
      active: is !== "off",
      effects: { list: words ? [chat(words)] : [] },
      ...(amount ? { filterData: { mode: "exclusive", filters: [{ type, comparisonType: "greater than or equal to", value: Number(amount) }] } } : {}),
    });
  },
  role: ({ firebot }, name, is) => {
    const id = `role-${firebot.holds.viewerRoles.length + 1}`;
    firebot.holds.viewerRoles.push({ id, name });
    firebot.people.set(id, is.split(", ").map(personCalled));
  },
  points: ({ firebot }, name, is) => void firebot.points.set(personCalled(name), Number(is)),
  quote: ({ firebot, time }, name, is) => {
    const [words = "", originator = "Rookwood", game = "Minecraft", date] = parted(is);
    const createdAt = new Date(date ? Date.parse(`${date} 12:00`) : time.now()).toISOString();
    firebot.quotes.push({ _id: Number(name), text: words.replace(/^"|"$/g, ""), originator, creator: "ModMina", game, createdAt });
  },
};
/** It is open, as what it has can then be read, unless the story says that it isn't. */
Given("Firebot has:", (world: World, { rows }: Under) => {
  if (!world.story.some((said) => said.includes("Firebot isn't open"))) world.firebot.isOpen = true;
  // The roles first, for the commands that are for one.
  for (const { what = "", name = "", is = "" } of [...rows].sort((a, b) => Number(b.what === "role") - Number(a.what === "role"))) {
    const put = Object.hasOwn(IN_FIREBOT, what) ? IN_FIREBOT[what] : undefined;
    if (!put) throw new Error(`Firebot has a ${Object.keys(IN_FIREBOT).join(", a ")}, and never a "${what}"`);
    put(world, name, is);
  }
});
Then("nothing in Firebot has changed", async (world: World) => {
  expect(world.firebot.asked).not.toEqual([]);
  expect(await world.firebot.isAsItWas()).toEqual([]);
});

// ------------------------------------------------------------ read, and brought across

When("ShowSteward reads Firebot", (world: World) => bringingOf(world).reads("firebot"));
const choices = (rows: Under["rows"]): Choice[] => rows.map(({ name = "", choice = "" }) => ({ name, choice }));
Core.When("I bring/brought everything across from Firebot", (world: World) => bringingOf(world).brings("firebot"));
Core.When("I bring everything across from Firebot, with:", (world: World, { rows }: Under) => bringingOf(world).brings("firebot", choices(rows)));
/** Where a story doesn't say what Firebot has, it is something that comes across and something that doesn't. */
at("screen").Given("I brought everything across from Firebot", (world: World) => {
  if (!world.story.some((said) => said.startsWith("Firebot has"))) hasSomething(world);
  return bringingOf(world).brings("firebot");
});
export function hasSomething(world: World): void {
  world.firebot.isOpen = true;
  IN_FIREBOT.command!(world, "!hug", 'replies "Hugs"');
  IN_FIREBOT.alert!(world, "Follow", '"$user just followed!"');
  IN_FIREBOT.alert!(world, "Viewer arrived", '"Hello"');
}
/** All at once, as somebody does who presses it again before it is through. */
Core.When("I bring everything across from Firebot {int} times, with:", (world: World, times: number, { rows }: Under) =>
  bringingOf(world).brings("firebot", choices(rows), times),
);
Core.When("I take it all out again", (world: World) => bringingOf(world).takesOut());

// What happens while it comes across.
Core.When("{who} says {string} in chat before it is done", async (world: World, person: Person, words: string) => {
  await world.onTwitch.says(person, words);
  await world.time.settle();
  await bringingOf(world).goesOn();
});
Core.When("I make the role {string} before it is done", async (world: World, name: string) => {
  await world.puts((client) => client.request("regulars.saveRole", { name, colour: "teal" }));
  await bringingOf(world).goesOn();
});
Core.When("my disk is full before all of it is saved", async (world: World) => {
  await world.diskIsFull(true);
  await bringingOf(world).goesOn();
});

/** The files a story can say something is really. A list of quotes is one as well. */
const FILES: Record<string, { ending: string; holds: string }> = {
  "a Setup file that is cut short": { ending: ".firebotsetup", holds: '{"name":"Cosy","components":{"commands":[{"trig' },
  "a Setup file from a newer Firebot": { ending: ".firebotsetup", holds: JSON.stringify({ components: { commands: { "1": { trigger: "!hug" } } } }) },
  "a Setup file with nothing in it": { ending: ".firebotsetup", holds: JSON.stringify({ components: { commands: [], timers: [], counters: [] } }) },
  "a CSV file that Firebot didn't make": { ending: ".csv", holds: "Song,Artist\nRain,Kettle_Kat\n" },
  // These two are called what they are.
  "a Firebot backup": { ending: "", holds: "PK\u0003\u0004 profiles/Main Profile/commands.json" },
  "another app's settings": { ending: "", holds: JSON.stringify({ theme: "dark", volume: 40 }) },
};
/** True when it was one of these. */
export async function isAFirebotFile(world: World, name: string, really: string): Promise<boolean> {
  if (!Object.hasOwn(FILES, really)) return false;
  const { ending, holds } = FILES[really]!;
  const disk = await world.disk();
  disk.called.set(name, await disk.write(`D:\\Downloads\\${name}${ending}`, holds));
  return true;
}
/** A Setup file by itself: when it was made, how big it is, or the roles in it. */
export async function isASetupFile(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const disk = await world.disk();
  let [made, size, roles] = [world.time.now(), 0, [] as string[]];
  for (const { what = "", is = "" } of rows) {
    const [, time] = /^today (\d\d:\d\d)$/.exec(is) ?? [];
    const [, kB] = /^(\d+) kB$/.exec(is) ?? [];
    if (what === "Made" && time) made = new Date(made).setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
    else if (what === "Size" && kB) size = Number(kB) * 1_000;
    else if (what === "Roles") roles = is === "none" ? [] : is.split(", ");
    else throw new Error(`Say what a Setup file is with ${what} as "${is}"`);
  }
  const commands = [{ trigger: "!hug", type: "custom", active: true, effects: { list: [chat("Hugs")] } }];
  const viewerRoles = roles.map((role, i) => ({ id: `role-${i + 1}`, name: role }));
  const file = await disk.write(`D:\\Downloads\\${name}`, JSON.stringify({ name: "Cosy", components: { commands, viewerRoles } }).padEnd(size));
  await utimes(file, new Date(made), new Date(made));
  disk.called.set(name, file);
}
Core.When("I bring the file {string} across from Firebot", async (world: World, name: string) => {
  const file = await (await world.disk()).find(name);
  const isQuotes = file.endsWith(".csv");
  await bringingOf(world).reads("firebot", { file: { setupFile: isQuotes ? null : file, quotesFile: isQuotes ? file : null } });
});
Then("nothing is read, as {string}", (world: World, why: string) => {
  const { rows, alerts, problems } = bringingOf(world).check;
  expect({ rows, alerts, why: problems.map((one) => problemLook(one).title) }).toEqual({ rows: [], alerts: [], why: [why] });
});

// ------------------------------------------------------------ what the check says

const STATUS: Record<string, string> = { "As it is": "same", "Can't come across": "cant" };
Then("the check says {string} for {string}", (world: World, says: string, name: string) => {
  const { status, why } = bringingOf(world).row(name);
  if (Object.hasOwn(STATUS, says)) return expect({ status, why }).toMatchObject({ status: STATUS[says] });
  expect(why).toContain(says);
});
Then('the check says, for "Replace mine":', (world: World, { rows }: Under) => {
  const { clashes } = bringingOf(world).check;
  expect(rows.map(({ name = "" }) => ({ name, says: clashes.find((clash) => clash.name === name)?.replaceNote }))).toEqual(rows);
});
const START: Record<ImportClash["start"], string> = { "keep-both": "Keep both", skip: "Leave it out", theirs: "Replace mine" };
Core.Then("the names start on:", (world: World, { rows }: Under) => {
  expect(bringingOf(world).check.clashes.map(({ name, start }) => ({ name, choice: START[start] }))).toEqual(rows);
});

// ------------------------------------------------------------ what is here

const WHO: Record<string, string> = { everyone: "everyone", subscribers: "subs and above", moderators: "mods" };
Then("{string} can be used by {string}", async (world: World, name: string, who: string) => {
  const command = await world.commands.named(name);
  const is = command ? `${WHO[command.permission] ?? command.permission}${command.liveOnly ? ", only while live" : ""}` : "nobody, as it isn't here";
  expect(command?.roles ?? []).toEqual([]);
  expect(is).toBe(who);
});

/** All there is of each kind that isn't ShowSteward's own, with what can be said of each: what it is, only where the story says so. */
const HERE: Record<string, (world: World) => Promise<{ name: string; is: string[] }[]>> = {
  command: async (world) => {
    const { animations } = await (await world.client()).request("animations.list", {});
    return (await world.commands.all())
      .filter(({ builtIn }) => !builtIn)
      .map(({ name, reply, animation, enabled }) => {
        const plays = animations.find(({ id }) => id === animation)?.name;
        const own = plays !== undefined && plays === V1_VIDEOS.get(`!${name}`);
        return {
          name: `!${name}`,
          is: own ? ["with its video", `with its video, ${enabled ? "on" : "off"}`] : [plays ? `plays "${plays}"` : `replies "${reply}"`],
        };
      });
  },
  counter: async (world) => (await world.counters.all()).map(({ name, value }) => ({ name, is: [String(value)] })),
  "timed message": async (world) => (await world.timers.all()).map(({ name, intervalMinutes }) => ({ name, is: [`every ${intervalMinutes} minutes`] })),
  role: async (world) => (await (await world.client()).request("regulars.get", {})).roles.map(({ name }) => ({ name, is: [] })),
  theme: async (world) => {
    const client = await world.client();
    const { theme } = await client.request("overlayTheme.get", {});
    return (await client.request("overlayThemes.list", {})).themes.map(({ id, name }) => ({ name, is: [id === theme ? "on stream" : "not on stream"] }));
  },
};
Then("what is here is:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const said = rows.map(({ what = "", name = "", is = "" }) => ({ what, name, is }));
  const here: { what: string; name: string; is: string }[] = [];
  for (const [what, look] of Object.entries(HERE)) {
    const all = await look(world);
    const of = said.filter((row) => row.what === what);
    // "18 more": every other one of them, each as the row says.
    const more = of.find(({ name }) => /^\d+ more$/.test(name));
    const rest = more ? all.filter(({ name }) => !of.some((row) => row.name === name)) : [];
    if (more && rest.every(({ is }) => is.includes(more.is))) here.push({ what, name: `${rest.length} more`, is: more.is });
    else if (more) here.push(...rest.map(({ name, is }) => ({ what, name, is: is.at(-1) ?? "" })));
    for (const { name, is } of all.filter((one) => !rest.includes(one))) {
      const its = of.find((row) => row.name === name)?.is;
      here.push({ what, name, is: its === "" || (its !== undefined && is.includes(its)) ? its : (is.at(-1) ?? "") });
    }
  }
  const order = (list: typeof here): string[] => list.map((one) => `${one.what} · ${one.name} · ${one.is}`).sort();
  const [is, should] = [order(here), order(said)];
  const differs = [
    ...should.filter((one) => !is.includes(one)).map((one) => `Not here: ${one}`),
    ...is.filter((one) => !should.includes(one)).map((one) => `Here: ${one}`),
  ];
  if (differs.length > 0) throw new Error(differs.join("\n"));
  expect(is).toEqual(should);
});
Then("I have the command {string}", async (world: World, name: string) => {
  await world.time.settle();
  await world.commands.now(name);
});
Then("these commands say {string} in chat:", async (world: World, words: string, { rows }: Under) => {
  for (const { name = "" } of rows) {
    const before = world.chat.posted.length;
    await world.onTwitch.says(personCalled("Kettle_Kat"), name);
    await world.time.advance(1_000);
    expect({ name, says: world.chat.posted.slice(before).map(({ text }) => text) }).toEqual({ name, says: [words] });
  }
});

const ALERTS: Record<string, AnyAlertKey[]> = { Raid: ["raid"], Cheer: ["cheer"], Sub: ["subscription", "resub"], Gift: ["gift"], Follow: ["follow"] };
Then("my alerts are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { alerts } = await (await world.client()).request("alerts.list", {});
  const is = (type: AnyAlertKey): string => {
    const [one, ...more] = alerts.filter((alert) => alert.type === type);
    if (!one || more.length > 0) throw new Error(`There are ${more.length > 0 ? more.length + 1 : "no"} ${type} alerts`);
    const from = one.onlyFor ? `, only from ${one.onlyFor} ${type === "raid" ? "viewers" : "bits"}` : "";
    return `${one.enabled ? "on" : "off"}${from}`;
  };
  // Those that Firebot has as one are the same here.
  expect(rows.map(({ alert = "" }) => ({ alert, is: [...new Set((ALERTS[alert] ?? []).map(is))].join(" and ") }))).toEqual(rows);
});

for (const [step, on] of [
  ["on", true],
  ["off", false],
] as const)
  Then(`ShowSteward's own {string} is ${step}`, async (world: World, name: string) => {
    await world.time.settle();
    const { commands } = await (await world.client()).request("builtinCommands.list", {});
    expect(commands.find(({ id }) => `!${id}` === name)?.enabled).toBe(on);
  });

/** The copy of the settings that is made first, each part in a file of its own. */
Then("ShowSteward took a backup before it came in", async (world: World) => {
  const place = path.join(await world.dir(), "data", "settings", "backups");
  const files = (await readdir(place)).filter((name) => name.includes(".pre-import."));
  const before = restoringOf(world).asItBegan;
  for (const area of ["rules", "counters"]) {
    const [file] = files.filter((name) => name.startsWith(`${area}.`));
    if (!file) throw new Error(`Nothing of "${area}" was kept first. There are: ${files.join(" · ") || "none"}`);
    expect((JSON.parse(await readFile(path.join(place, file), "utf8")) as { data: unknown }).data).toEqual(before[area]);
  }
});

// ------------------------------------------------------------ my notes, and another channel's quotes

const theirNote = async (world: World, { id }: Person): Promise<string> => (await (await world.client()).request("regulars.person", { id })).person?.note ?? "";
Given("my note on {who} is {string}", async (world: World, { id, login, name }: Person, note: string) => {
  if ((await world.onTwitch.signedInAs()) === null) await world.onTwitch.signIn(world.onTwitch.me.name);
  await world.puts((client) => client.request("regulars.setNote", { who: { id, login, name }, note }));
});
Then("my note on {who} is {string}", async (world: World, person: Person, note: string) => {
  await world.time.settle();
  expect(await theirNote(world, person)).toBe(note);
});
