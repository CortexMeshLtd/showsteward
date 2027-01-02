/** Set-up files: saving mine to one, one that somebody else's ShowSteward made, and bringing it in. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { importedText } from "../../../../apps/desktop/src/renderer/app-pages/app-pages-format.js";

import { mp4 } from "../../../../packages/core/src/assets/fixtures.js";
import { createMemorySecretStore } from "../../../../packages/core/src/secrets/index.js";
import { openZipFile, zipToBuffer, type ZipInput } from "../../../../packages/core/src/zip/index.js";
import {
  EXPORT_PART_LABELS,
  EXPORT_PARTS,
  exportPartAreas,
  parseAnimationDocument,
  PROFILE_AREAS,
  SHARED_AREAS,
  WEB_REQUEST_ACTION,
  type ExportPart,
} from "../../../../packages/protocol/src/index.js";
import { inACommand } from "../../run/commands-world.js";
import { isOn } from "../../run/fields.js";
import { PEOPLE, personCalled } from "../../run/people.js";
import { actionStep } from "../../run/rules-world.js";
import { at, beforeWhen, Given, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { addsSound, mySound } from "../shared/alerts.js";
import { inAFile, standsFor, wordsIn } from "../shared/a-file.js";
import { animationCalled } from "../shared/rewards.js";
import { haveRole } from "../shared/roles.js";
import { profileCalled } from "../shared/profiles.js";

const Core = at("core");
const ENDING = ".showsteward-profile";
const DOWNLOADS = "D:\\Downloads";
const placeOf = (name: string): string => `${DOWNLOADS}\\${name.replace(ENDING, "")}${ENDING}`;
const fileOf = async (world: World, name: string): Promise<string> => (await world.disk()).real(placeOf(name));

// ------------------------------------------------------------ made by another ShowSteward

/** On a PC of its own, with nothing of mine: mine goes on afterwards from where it was. */
async function elsewhere<T>(world: World, work: (client: Client) => Promise<T>): Promise<T> {
  const ran = world.isRunning;
  if (ran) await world.closeShowSteward();
  const mine = { ...world.options };
  Object.assign(world.options, { dataRoot: path.join(await world.dir(), "elsewhere"), secrets: createMemorySecretStore() });
  try {
    return await work(await world.client());
  } finally {
    await world.closeShowSteward();
    for (const key of ["dataRoot", "secrets"] as const) delete world.options[key];
    Object.assign(world.options, mine);
    if (ran) await world.startShowSteward();
    else world.wasClosed = false;
  }
}
/** A site a step of a file goes to: one on this computer, by the name the story has for it. */
const sites = new WeakMap<World, { url: string; asked: string[] }>();
async function aSite(world: World): Promise<string> {
  const there = sites.get(world);
  if (there) return there.url;
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? "");
    response.end("ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  world.after(() => new Promise((resolve) => server.close(resolve)));
  world.options.webRequests = "loopback";
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  sites.set(world, { url, asked });
  return url;
}
Core.Then("no web request is sent", async (world: World) => {
  // Longer than it takes to send one.
  await world.time.advance(1_000);
  expect(sites.get(world)?.asked).toEqual([]);
});

/** An animation of mine that plays a sound of mine. */
export async function animationWithSound(world: World, name: string, sound: string): Promise<string> {
  const asset = (await mySound(world, sound)) ?? (await addsSound(world, sound));
  const document = parseAnimationDocument({
    ...{ format: "showsteward-animation", version: 1, id: name.toLowerCase().replace(/\W+/g, "-"), name },
    ...{ stage: { width: 1920, height: 1080 }, durationMs: 4_000 },
    layers: [
      { type: "text", id: "words", name: "Words", x: 100, y: 100, width: 800, height: 200, text: name },
      { type: "sound", id: "sound", name: sound, asset },
    ],
  });
  if (!document.ok) throw new Error(`The animation is wrong: ${document.error}`);
  return (await world.puts((client) => client.request("animations.save", { document: document.value }))).id;
}
const addQuote = (world: World, text: string): Promise<unknown> => world.puts((client) => client.request("quotes.add", { text, by: "", game: "", at: null }));

async function webRequest(world: World, name: string, url: string): Promise<unknown> {
  await world.commands.have(name);
  const { id } = await world.commands.now(name);
  const { rule } = await (await world.client()).request("rules.get", { id });
  const step = actionStep(WEB_REQUEST_ACTION, { method: "GET", url, headers: [], body: "", timeoutSeconds: 10 });
  return world.puts((client) => client.request("rules.save", { rule: { ...rule, actions: step } }));
}

/** What a file can have, as whoever made it put it there. */
const HAS: { what: RegExp; make: (world: World, is: string, name: string) => Promise<unknown> }[] = [
  {
    what: /^Animation$/,
    make: (world, is) => {
      const [, name = is, sound] = /^(.*?)(?:, which plays the sound (.+))?$/.exec(is)!;
      return sound ? animationWithSound(world, name, sound) : animationCalled(world, name);
    },
  },
  { what: /^File$/, make: async (world, is) => (await mySound(world, is)) ?? addsSound(world, is) },
  { what: /^Links$/, make: (world, is) => world.puts((client) => client.request("chatFilters.save", { links: { on: isOn(is) } })) },
  {
    what: /^Try new features early$/,
    make: async (world, is) => {
      const { value } = await (await world.client()).request("settings.get", { area: "updates" });
      await world.puts((client) => client.request("settings.set", { area: "updates", value: { ...(value as object), channel: isOn(is) ? "beta" : "stable" } }));
    },
  },
  {
    what: /^Quotes$/,
    make: async (world, is) => {
      if (!/^\d+$/.test(is)) return addQuote(world, is);
      for (let i = 1; i <= Number(is); i++) await addQuote(world, `Quote ${i}`);
    },
  },
  {
    what: /^The Coins of (\w+)$/,
    make: (world, is, name) => {
      const { id, login, name: called } = personCalled(name);
      return world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name: called }, how: "set", amount: Number(is) }));
    },
  },
  { what: /^Exported$/, make: () => Promise.resolve() },
  {
    what: /^Chat filters$/,
    make: (world, is) => (expect(is).toBe("Links"), world.puts((client) => client.request("chatFilters.save", { links: { on: true } }))),
  },
  { what: /^Animations not on this PC$/, make: (world, is) => (expect(is).toBe("1"), animationWithSound(world, "Confetti", "Chime")) },
  // The animation's own.
  { what: /^Files not on this PC$/, make: (_world, is) => Promise.resolve(expect(is).toBe("1")) },
  { what: /^A command's step$/, make: (world, is) => webRequest(world, "!board", is.replace(/^a web request to /, "")) },
  { what: /^Role$/, make: (world, is) => haveRole(world, is) },
  {
    what: /^Running$/,
    make: async (world, is) => {
      expect(is).toBe("a goal, a poll and a timer, in the settings it shares");
      const client = await world.client();
      const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
      await client.request("overlayLayout.add", { layout, widget: { type: "goal" } });
      const { widget } = await client.request("overlayLayout.add", { layout, widget: { type: "countdown" } });
      const now = world.time.now();
      await client.request("overlayWidgets.setProps", { layout, id: widget.id, props: { startedAt: now, endsAt: now + 3_600_000 }, merge: true });
    },
  },
  {
    what: /^Command$/,
    make: async (world, is) => {
      const [, name = "", role, site] = /^(!\w+)(?:, for the role (.+)|, a web request to (.+))$/.exec(is) ?? [];
      if (role)
        return world.commands.have(name, [
          { what: "Who can use it", is: "Mods" },
          { what: "Or anyone with", is: role },
        ]);
      if (!site) throw new Error(`Say what a command does when it is "${is}", in steps/shell/set-up-files.ts`);
      return webRequest(world, name, await aSite(world));
    },
  },
];
/** Files that no ShowSteward would put in one as they are here: only what the file says of them counts. */
/** As ShowSteward counts them. */
const MB = 1_000_000;
const MORE: Record<string, () => Buffer[]> = {
  "a sound": () => [],
  "a video of 40 MB": () => [Buffer.alloc(40 * MB)],
  "a video and a sound": () => [mp4({ width: 1_280, height: 720, ms: 4_000 })],
  "300 MB of nothing": () => Array.from({ length: 6 }, () => Buffer.alloc(50 * MB)),
};
const listed = (videos: Buffer[]): ZipInput[] => {
  const ids = videos.map((_video, i) => `${String(i).repeat(32)}.mp4`);
  return [
    { name: "files.json", data: JSON.stringify(ids.map((id, i) => ({ id, name: `Clip ${i + 1}`, streamSafety: "unknown" }))) },
    ...videos.map((data, i) => ({ name: `files/${ids[i]}`, data, deflate: true })),
  ];
};
/** The same file with this in it: what is there by that name is another one from now on. */
async function rewrites(file: string, change: (entries: ZipInput[]) => ZipInput[]): Promise<void> {
  const zip = await openZipFile(file, { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  const entries: ZipInput[] = [];
  try {
    for (const name of zip.entries.keys()) entries.push({ name, data: await zip.read(name), deflate: !name.startsWith("files/") });
  } finally {
    await zip.close();
  }
  await writeFile(file, await zipToBuffer(change(entries), new Date()));
}
async function makes(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const disk = await world.disk();
  await mkdir(await disk.folder(DOWNLOADS), { recursive: true });
  const file = await fileOf(world, name);
  const files = rows.find(({ what }) => what === "Files")?.is;
  await elsewhere(world, async () => {
    for (const { what = "", is = "" } of rows) {
      if (what === "Files") {
        if (is.includes("sound")) await animationWithSound(world, "Confetti", "Chime");
        continue;
      }
      const it = HAS.find((one) => one.what.test(what));
      if (!it) throw new Error(`Say how a set-up file comes to have "${what}", in steps/shell/set-up-files.ts`);
      await it.make(world, is, it.what.exec(what)![1] ?? "");
    }
    const made = await world.puts((client) => client.request("settings.exportProfile", { path: file, parts: [...EXPORT_PARTS], files: true }));
    expect(made.path).toBe(file);
  });
  if (rows.some(({ what }) => what === "Running")) await withAPoll(world, file);
  const exported = rows.find(({ what }) => what === "Exported")?.is;
  if (exported)
    await rewrites(file, (entries) =>
      entries.map((one) =>
        one.name === "profile.json"
          ? { ...one, data: JSON.stringify({ ...JSON.parse(String(one.data)), exportedAt: new Date(`${exported} 12:00`).toISOString() }) }
          : one,
      ),
    );
  const videos = files === undefined ? [] : MORE[files]?.();
  if (!videos) throw new Error(`Say what "${files}" is in a set-up file, in steps/shell/set-up-files.ts`);
  const more = listed(videos);
  if (videos.length > 0)
    await rewrites(file, (entries) => {
      const list = entries.find((one) => one.name === "files.json");
      const both = [...(list ? (JSON.parse(String(list.data)) as unknown[]) : []), ...(JSON.parse(String(more[0]!.data)) as unknown[])];
      return [...entries.filter((one) => one !== list), { ...more[0]!, data: JSON.stringify(both) }, ...more.slice(1)];
    });
  await looksRound(world);
}
/** Whoever made it had a poll running on Twitch. */
const withAPoll = (world: World, file: string): Promise<void> =>
  rewrites(file, (entries) =>
    entries.map((one) => {
      if (one.name !== "profile.json") return one;
      const profile = JSON.parse(String(one.data)) as { areas: Record<string, { data: Record<string, unknown> }> };
      const now = world.time.now();
      const choices = ["Yes", "No"].map((title, i) => ({ id: `choice-${i}`, title, votes: 3, pointsVotes: 0 }));
      const poll = { id: "theirs", question: "Again?", choices, status: "running", archived: false, pointsPerVote: null };
      profile.areas.polls!.data = {
        ...profile.areas.polls!.data,
        channel: "1000",
        poll: { ...poll, startedAt: now, endsAt: now + 300_000, endedAt: null, startedHere: true },
      };
      return { ...one, data: JSON.stringify(profile) };
    }),
  );
Core.Then("no goal, poll or timer is running", async (world: World) => {
  await world.time.settle();
  const client = await world.client();
  const { layouts } = await client.request("overlayLayouts.get", {});
  const widgets = [];
  for (const { id } of layouts) widgets.push(...(await client.request("overlayLayout.get", { layout: id })).layout.widgets);
  expect(widgets.filter(({ type, props }) => type === "goal" || (type === "countdown" && props.endsAt))).toEqual([]);
  expect((await client.request("polls.get", {})).poll).toBeNull();
});
/** The file's own, once its profile is the one in use. */
Core.Then("there is a timer on my overlay, and it isn't running", async (world: World) => {
  await world.time.settle();
  const client = await world.client();
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = (await client.request("overlayLayout.get", { layout })).layout;
  const timers = widgets.filter(({ type }) => type === "countdown");
  expect(timers.map(({ props }) => props.endsAt ?? null)).toEqual([null]);
});
Given("I have the file {string}, with:", (world: World, name: string, { rows }: Under) => makes(world, name, rows));
Core.Given("the animation in the file {string} is damaged", async (world: World, name: string) =>
  rewrites(await fileOf(world, name), (entries) => entries.map((one) => (one.name.startsWith("animations/") ? { ...one, data: '{ "format": ' } : one))),
);
Core.Given("my disk has {int} MB free", async (world: World, free: number) => void ((await world.disk()).under.free = free * MB));
Core.Given("the file {string} is small", async (world: World, name: string) => {
  const zip = await openZipFile(await fileOf(world, name), { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  const { bytes } = zip;
  await zip.close();
  expect(bytes).toBeLessThan(2 * 1024 * 1024);
});

// ------------------------------------------------------------ bringing one in

const SHARED_TICK = "Settings every profile shares";
interface Came {
  animations: number;
  files: number;
}
const came = new WeakMap<World, Came>();
async function brings(world: World, name: string, rows: Under["rows"] = []): Promise<void> {
  // As the question has them when it opens.
  const ticks: Record<string, boolean> = { [SHARED_TICK]: false, [EXPORT_PART_LABELS.viewers]: true };
  for (const { what = "", is = "" } of rows) {
    if (!(what in ticks)) throw new Error(`The question has no "${what}". It has: ${Object.keys(ticks).join(" · ")}`);
    ticks[what] = isOn(is);
  }
  const path = await fileOf(world, name);
  came.delete(world);
  await world.does(async (client) => {
    const done = await client.request("settings.importProfile", { path, viewers: ticks[EXPORT_PART_LABELS.viewers]!, shared: ticks[SHARED_TICK]! });
    came.set(world, done);
    return { message: importedText(done) };
  });
}
Core.When("I import the file {string}", (world: World, name: string) => brings(world, name));
Core.When("I import the file {string}, with:", (world: World, name: string, { rows }: Under) => brings(world, name, rows));
for (const words of ["{int} animation(s) and {int} file(s) is/are added"])
  Core.Then(words, (world: World, animations: number, files: number) => {
    expect(came.get(world), `I am told: ${world.answered.join(" · ")}`).toMatchObject({ animations, files });
  });
Core.Then("the animation {string} plays {string}", async (world: World, name: string, sound: string) => {
  const client = await world.client();
  const found = (await client.request("animations.list", {})).animations.find((one) => one.name === name);
  if (!found) throw new Error(`There is no animation "${name}"`);
  expect(JSON.stringify(await client.request("animations.get", { id: found.id }))).toContain((await mySound(world, sound)) ?? `no sound "${sound}"`);
});

// ------------------------------------------------------------ what it must leave alone

/** What there is of mine, and in ShowSteward's own folder. */
async function everything(world: World): Promise<unknown> {
  await world.time.settle();
  const client = await world.client();
  const settings: Record<string, unknown> = {};
  for (const area of [...PROFILE_AREAS, ...SHARED_AREAS])
    settings[area] = await client.request("settings.get", { area }).then(
      ({ value }) => value,
      () => "not for a window",
    );
  return {
    settings,
    profiles: (await client.request("profiles.get", {})).profiles,
    animations: (await client.request("animations.list", {})).animations,
    files: (await client.request("assets.list", {})).assets,
  };
}
const asLeft = new WeakMap<World, unknown>();
beforeWhen(/^my profiles, animations, files and settings are as I left them$/, async (world) => void asLeft.set(world, await everything(world)));
Core.Then("my profiles, animations, files and settings are as I left them", async (world: World) => expect(await everything(world)).toEqual(asLeft.get(world)));

const LOGS = /[\\/](logs|settings[\\/]backups)[\\/]/;
const onDisk = async (world: World): Promise<string[]> => {
  const data = path.join(await world.dir(), "data");
  const all = await readdir(data, { recursive: true, withFileTypes: true }).catch(() => []);
  return all.map(({ parentPath, name }) => path.join(parentPath, name)).filter((file) => !LOGS.test(file));
};
const before = new WeakMap<World, string[]>();
const looksRound = async (world: World): Promise<void> => void before.set(world, await onDisk(world));
beforeWhen(/^nothing from the file ".*" is left on my PC$/, looksRound);
Core.Then("nothing from the file {string} is left on my PC", async (world: World, _name: string) => {
  await world.time.settle();
  const was = new Set(before.get(world));
  const all = await onDisk(world);
  // An empty folder for what files were before they were converted stays, once there was one.
  const isEmptyOriginals = (file: string): boolean => path.basename(file) === ".originals" && !all.some((one) => one.startsWith(file + path.sep));
  const more = all.filter((file) => !was.has(file) && !isEmptyOriginals(file));
  // Its own settings can be saved for the first time meanwhile: what came with the file is in the media folder.
  expect(more.filter((file) => !/[\\/]settings([\\/]|$)/.test(file))).toEqual([]);
});
Core.Given("my set-up can't be backed up", async (world: World) => {
  await world.core();
  await world.time.settle();
  const folder = path.join(await world.dir(), "data", "settings", "backups");
  // A file of that name can have nothing in it.
  await rm(folder, { recursive: true, force: true });
  await writeFile(folder, "");
});

// ------------------------------------------------------------ roles

const roles = async (world: World) => (await (await world.client()).request("regulars.get", {})).roles;
Core.Then("there is a role {string}", async (world: World, name: string) => expect((await roles(world)).map((one) => one.name)).toContain(name));
Core.Then("nobody has the role {string}", async (world: World, name: string) => {
  const role = (await roles(world)).find((one) => one.name === name)!;
  const client = await world.client();
  for (const { id, name: who } of Object.values(PEOPLE)) {
    const has = (await client.request("regulars.person", { id })).person?.roles ?? [];
    expect({ who, has: has.includes(role.id) }).toEqual({ who, has: false });
  }
});

// ------------------------------------------------------------ saving mine

const PARTS = Object.fromEntries(EXPORT_PARTS.map((part) => [EXPORT_PART_LABELS[part], part]));
const partCalled = (label: string): ExportPart => {
  const part = PARTS[label];
  if (!part) throw new Error(`A set-up file has no part "${label}". It has: ${Object.keys(PARTS).join(" · ")}`);
  return part;
};
async function saves(world: World, name: string, parts: ExportPart[], profile?: string): Promise<void> {
  const folder = await (await world.disk()).folder(DOWNLOADS);
  const path = `${folder}/${name}${ENDING}`;
  (await world.disk()).called.set(name, path);
  await world.does((client) => client.request("settings.exportProfile", { path, parts, files: true, ...(profile ? { profile } : {}) }));
}
Core.When("I save my set-up to the file {string}", (world: World, name: string) => saves(world, name, [...EXPORT_PARTS]));
Core.When("I save my set-up to the file {string}, with only {string}", (world: World, name: string, only: string) => saves(world, name, [partCalled(only)]));
Core.When("I save my set-up to the file {string}, without {string}", (world: World, name: string, without: string) =>
  saves(
    world,
    name,
    EXPORT_PARTS.filter((part) => part !== partCalled(without)),
  ),
);
Core.When("I save the profile {string} to the file {string}", async (world: World, profile: string, name: string) =>
  saves(world, name, [...EXPORT_PARTS], (await profileCalled(world, profile)).id),
);
/** What "the file … has:" finds in one that I saved: a whole part of it by its tick, or one thing. */
async function inMine(world: World, name: string, rows: Under["rows"]): Promise<Under["rows"]> {
  const texts = await wordsIn(world, name);
  const all = [...texts].filter(([entry]) => !entry.startsWith("files/")).map(([, text]) => text);
  const { areas } = JSON.parse(texts.get("profile.json") ?? all[0]!) as { areas: Record<string, { data: unknown }> };
  const named = (kind: string, name: string): boolean => [...texts].some(([entry, text]) => entry.startsWith(kind) && text.includes(JSON.stringify(name)));
  const has = (what: string): boolean => {
    if (what in PARTS) return exportPartAreas(partCalled(what), [...PROFILE_AREAS, ...SHARED_AREAS]).every((area) => area in areas);
    const [, kind, one = ""] = /^the (command|animation|file) (.+)$/.exec(what) ?? [];
    if (kind === "command") {
      const { rules = [] } = (areas.rules?.data ?? {}) as { rules?: { triggers?: { command?: { name: string } }[] }[] };
      return rules.some(({ triggers = [] }) => triggers.some(({ command }) => command?.name === one.replace(/^!/, "")));
    }
    if (kind === "animation") return named("animations/", one);
    if (kind === "file") return named("files.json", one) && [...texts.keys()].some((entry) => entry.startsWith("files/"));
    const [, who, coins] = /^(\w+)'s (\d+) Coins$/.exec(what) ?? [];
    if (who)
      return JSON.stringify(areas["viewer-points"]?.data).includes(personCalled(who).id) && JSON.stringify(areas["viewer-points"]?.data).includes(coins!);
    return JSON.stringify(areas.quotes?.data ?? null).includes(what);
  };
  return rows.map(({ what = "" }) => (has(what) ? { what } : { what: `not there: ${what}` }));
}
for (const name of ["Settings", "No viewers", "Everything"]) inAFile(name, inMine);
/** Where they are kept: a part that isn't in it holds none of them. */
standsFor("my alerts", () => ['"rules":']);
standsFor("my quotes", () => ['"quotes":', "Go on then"]);
/** A step that came with a file does nothing until its own page has been opened. */
inACommand("Step 1", () => ({ shown: ({ problems = [] }) => (problems.length > 0 ? "waits for me to open and check it" : "works") }));
