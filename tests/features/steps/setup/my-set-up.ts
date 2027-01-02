/** What is in a set-up of mine, by the words a table has for it: put there by hand as I would, and seen again after a backup. */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { encodeWav } from "../../../../packages/core/src/read-aloud/wav.js";
import {
  HA_ACTION,
  haStepSchema,
  OVERLAY_THEMES,
  RUN_PROGRAM_ACTION,
  WEB_REQUEST_ACTION,
  defaultProgramStep,
  defaultWebRequestStep,
} from "../../../../packages/protocol/src/index.js";
import { backupsOf } from "../../run/backups-world.js";
import { inABackup } from "../../run/in-a-backup.js";
import { every, saveHtml, wearOwnTheme } from "../../../../packages/core/src/app/testing/save-html.js";
import { inMySetUp, keptNow, putsThere } from "../../run/my-set-up.js";
import { listed, onDisk, sourceOf } from "../../run/my-folders.js";
import { outsideOf } from "../../run/outside.js";
import { personCalled } from "../../run/people.js";
import { actionStep, aStep, stepOf, triggerOf } from "../../run/rules-world.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { addsSound } from "../shared/alerts.js";
import { animationCalled } from "../shared/rewards.js";
import { themeCalled } from "../shared/themes.js";

const Core = at("core");
const asks = <T>(world: World, what: (client: Client) => Promise<T>): Promise<T> => world.puts(what);

// ------------------------------------------------------------ chat, alerts and viewers

inMySetUp(
  "Commands",
  async (world, is) => {
    for (const name of listed(is)) await world.commands.have(name);
  },
  async (world) =>
    (await world.commands.all()).filter(({ name }) => name !== "commands").map(({ name, enabled, reply, steps }) => ({ name, enabled, reply, steps })),
);
const SUB = STARTER_ALERT_IDS.subscription;
inMySetUp(
  "Sub alert",
  (world, is) => asks(world, (client) => client.request("alerts.setEnabled", { id: SUB, enabled: is === "on" })),
  async (world) => (await (await world.client()).request("alerts.list", {})).alerts.find(({ id }) => id === SUB)?.enabled,
);
inMySetUp(
  "Animations",
  async (world, is) => {
    for (const name of listed(is)) await animationCalled(world, name);
  },
  async (world) => {
    const client = await world.client();
    const mine = (await client.request("animations.list", {})).animations.filter(({ builtIn }) => !builtIn);
    return Promise.all(mine.map(({ id }) => client.request("animations.get", { id })));
  },
);
interface Books {
  channels: { people: { name: string; note?: string }[] }[];
}
inMySetUp(
  "Viewers",
  async (world, is) => {
    const [, name, note] = /^(\w+), with the note "(.+)"$/.exec(is) ?? [];
    if (!name || !note) throw new Error(`A viewer is 'Kettle_Kat, with the note "…"', and never "${is}"`);
    if ((await world.onTwitch.signedInAs()) === null) await world.onTwitch.signIn(world.onTwitch.me.name);
    const { id, login, name: called } = personCalled(name);
    await asks(world, (client) => client.request("regulars.setNote", { who: { id, login, name: called }, note }));
  },
  async (world) => ((await keptNow(world, "viewer-records")) as Books).channels.flatMap(({ people }) => people.map(({ name, note }) => ({ name, note }))),
);

// ------------------------------------------------------------ layouts, games and themes

const games = async (world: World) => (await world.client()).request("gameLayouts.get", {});
async function groupCalled(world: World, name: string): Promise<string | null> {
  const found = (await games(world)).groups.find((one) => one.name === name);
  if (found) return found.id;
  return (await asks(world, (client) => client.request("layoutGroups.create", { name }))).id;
}
inMySetUp(
  "Layout groups",
  async (world, is) => {
    for (const name of listed(is)) await groupCalled(world, name);
  },
  async (world) => (await games(world)).groups.map(({ id, name, layouts }) => ({ id, name, layouts: layouts.map((one) => one.name) })),
);
/** "Minecraft", or "Minecraft, picked, with the group Building and the theme Neon". */
inMySetUp(
  "Games",
  async (world, is) => {
    const [, name, picked, group, theme] = /^([^,]+)(, picked)?(?:, with the group (.+?) and the theme (.+))?$/.exec(is) ?? [];
    if (!name) throw new Error(`Say how the game "${is}" is made`);
    const { id } = await asks(world, async (client) =>
      client.request("gameLayouts.add", {
        name,
        group: group ? await groupCalled(world, group) : null,
        theme: theme ? await themeCalled(world, theme) : OVERLAY_THEMES[0]!.id,
      }),
    );
    if (picked) await asks(world, (client) => client.request("gameLayouts.use", { id }));
  },
  async (world) => {
    const { games: all, game } = await games(world);
    return { all, game };
  },
);

// ------------------------------------------------------------ backups, assistants and decks

inMySetUp(
  "Whole copies",
  async (world, is) => {
    const [, often, folder] = /^(.+?)(?: in the folder "(.+)")?$/.exec(is)!;
    await backupsOf(world).goTo(folder ?? "D:\\Old PC");
    const [, time] = /^every day at (\d\d:\d\d)$/.exec(often!) ?? [];
    if (!time) throw new Error(`Say how a copy is made "${often}"`);
    await asks(world, (client) => client.request("backups.setSchedule", { when: "daily", time, on: true }));
  },
  // What belongs to one computer stays on it: a story says what becomes of it.
  () => Promise.resolve("on its own computer"),
);
inMySetUp(
  "My own HTML",
  async (world, is) => {
    if (is !== "for Goal bar") throw new Error(`Say what my own HTML is ${is}`);
    const client = await world.client();
    const { id } = await world.time.during(wearOwnTheme(client, "Mine"));
    await world.time.during(saveHtml(client, id, every("goal"), { html: '<div class="card">{name}</div>', css: "", files: [] }));
  },
  async (world) => (await (await world.client()).request("widgetLooks.list", {})).looks.length,
);
/** The keys of the assistants I had there. */
const keys = new WeakMap<World, string[]>();
async function answers(world: World, key: string): Promise<number> {
  const { listening } = await (await world.client()).request("assistants.get", {});
  if (!listening) throw new Error("Nothing listens for assistants");
  const { status } = await world.time.during(
    fetch(listening.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  return status;
}
inMySetUp(
  "AI assistants",
  async (world, is) => {
    if (is !== "on, with a key") throw new Error(`Say how AI assistants are "${is}"`);
    await asks(world, (client) => client.request("assistants.setEnabled", { enabled: true }));
    const { key } = await asks(world, (client) => client.request("assistants.add", { name: "Claude", kind: "claude-desktop", groups: [] }));
    keys.set(world, [...(keys.get(world) ?? []), key]);
    expect(await answers(world, key)).not.toBe(401);
  },
  async (world) => (await (await world.client()).request("assistants.get", {})).assistants.map(({ name, kind }) => ({ name, kind })),
);
Then("the keys my AI assistants had no longer work", async (world: World) => {
  const had = keys.get(world);
  if (!had) throw new Error("My AI assistants had no keys");
  // Off, nobody would get an answer.
  await asks(world, (client) => client.request("assistants.setEnabled", { enabled: true }));
  for (const key of had) expect(await answers(world, key)).toBe(401);
});
inMySetUp(
  "Decks",
  async (world, is) => {
    if (is !== "a Stream Deck, paired") throw new Error(`Say what deck is "${is}"`);
    await asks(world, (client) => client.request("remote.addClient", { name: "Stream Deck", kind: "device", scopes: ["look"] }));
  },
  async (world) => (await (await world.client()).request("remote.get", {})).clients.map(({ name }) => name),
);

// ------------------------------------------------------------ where and when a backup was made, and what I used there

const elsewhere = () => Promise.resolve(null);
inMySetUp(
  "Signed in to",
  async (world, is) => {
    for (const name of listed(is)) {
      const connect = CONNECTS[name];
      if (!connect) throw new Error(`Say how I sign in to "${name}"`);
      await connect(world);
    }
  },
  elsewhere,
);
const CONNECTS: Record<string, (world: World) => Promise<unknown>> = {
  // Nobody asks for Twitch's charity until they want it: it is a service of its own.
  Twitch: async (world) => {
    await world.onTwitch.isSignedIn();
    await world.onTwitch.hasNotLet("Twitch charity");
  },
  "Ko-fi": (world) => world.donations.connect("kofi"),
  Tiltify: (world) => world.donations.connect("tiltify"),
  Discord: (world) => world.discord.isConnected(),
};
inMySetUp("Channel", (world, is) => world.onTwitch.isSignedIn(is), elsewhere);
/** "22 December 2026, 23:14". The copy is made a minute from now. */
inMySetUp(
  "Made",
  async (world, is) => {
    const at = Date.parse(is.replace(",", ""));
    if (Number.isNaN(at)) throw new Error(`A backup is made at a time like "22 December 2026, 23:14", and not "${is}"`);
    await world.time.leap(at - 60_000 - world.time.now());
  },
  elsewhere,
);
/** They all are, but for those I make here. */
inMySetUp("Made on", (_world, is) => (is === "another PC" ? Promise.resolve() : Promise.reject(new Error(`Say how it is made on "${is}"`))), elsewhere);

// ------------------------------------------------------------ steps that reach outside ShowSteward

const KEY = "k-123456789";
/** `with the key "k-123"`, or one of the story's own. */
async function sends(world: World, address: string, key?: string) {
  const { origin, pathname } = new URL(address);
  const url = new URL(pathname, await outsideOf(world).site(origin)).href;
  const { secretRef, hint } = key
    ? await asks(world, (client) => client.request("webRequests.keepSecret", { value: key, url }))
    : { secretRef: null, hint: null };
  const headers = key ? [{ name: "Key", value: "", secretRef, hint }] : [];
  return actionStep(WEB_REQUEST_ACTION, { ...defaultWebRequestStep(), url, headers, body: "{}" });
}
aStep(/^Send a web request to (https:\/\/[^\s,]+)(?:, with the key "(.+)")?$/, (world, address, key) => sends(world, address, key));
aStep(/^Send a web request$/, (world) => sends(world, "https://board.example"));
const PROGRAM = "C:\\Tools\\fog.exe";
const mayRun = async (world: World): Promise<string> => {
  const file = await (await world.disk()).write(PROGRAM, "a program");
  return (await asks(world, (client) => client.request("programs.allow", { path: file }))).path;
};
aStep(/^Run a program$/, async (world) => actionStep(RUN_PROGRAM_ACTION, { ...defaultProgramStep(), program: await mayRun(world) }));
aStep(/^Post to Discord$/, (world) => stepOf(world, "Post to Discord: I am live"));
aStep(/^Unlock my front door through Home Assistant$/, () =>
  actionStep(
    HA_ACTION,
    haStepSchema.parse({ what: "action", action: { id: "lock.unlock", name: "Lock: Unlock" }, targets: [{ id: "lock.front_door", name: "Front door" }] }),
  ),
);
/** What each needs before it can do anything, and all it has done. */
const REACHES: Record<string, { needs: (world: World) => Promise<unknown>; did: (world: World) => unknown[] }> = {
  "Run a program": { needs: mayRun, did: (world) => outsideOf(world).programs },
  "Send a web request": { needs: () => Promise.resolve(), did: (world) => outsideOf(world).requests },
  "Post to Discord": { needs: (world) => world.discord.isConnected(), did: (world) => world.discord.posts() },
  "Unlock my front door through Home Assistant": { needs: (world) => world.lights.signsIn(), did: (world) => world.lights.home!.calls() },
};
const reachesOf = (is: string) => Object.entries(REACHES).filter(([step]) => is.includes(step));
const asRule = async (world: World, is: string) => {
  const [, starts, does] = /^(.+?): (.+)$/.exec(is) ?? [];
  if (!starts || !does) throw new Error(`A rule is "Someone follows: <step>, then <step>", and never "${is}"`);
  const steps = [];
  for (const words of does.split(", then ")) steps.push(await stepOf(world, words));
  return { ...(await triggerOf(world, starts === "Someone follows" ? "A new follower" : starts)), steps };
};
const rulesAre = async (world: World) => (await world.rules.all()).filter(({ kind }) => kind === "custom").map(({ name }) => name);
const inWords = new WeakMap<World, string>();
inMySetUp(
  "Rule",
  async (world, is) => {
    inWords.set(world, is);
    for (const [, { needs }] of reachesOf(is)) await needs(world);
    await world.rules.have("My rule", await asRule(world, is));
  },
  rulesAre,
  // The step could do what it says here too, but for its waiting.
  {
    here: async (world) => {
      for (const [, { needs }] of reachesOf(inWords.get(world)!)) await needs(world);
    },
  },
);
inMySetUp(/^Rule "(.+)"$/, async (world, is, name) => void (await world.rules.have(name, await asRule(world, is))), rulesAre);
Then("the step {string} doesn't run", async (world: World, step: string) => {
  const reach = REACHES[step];
  if (!reach) throw new Error(`Say what the step "${step}" does outside ShowSteward`);
  // Longer than any of them takes to begin.
  await world.time.advance(1_000);
  expect(reach.did(world)).toEqual([]);
});
Then("{string} gets the request, with:", async (world: World, site: string, { rows }: Under) => {
  await world.time.settle();
  const got = outsideOf(world).requests.filter((one) => one.site === site);
  expect(got).toHaveLength(1);
  expect(rows.map(({ what = "" }) => ({ what, is: got[0]!.headers[what.toLowerCase()] }))).toEqual(rows);
});

// ------------------------------------------------------------ files and folders

inMySetUp(
  "Sounds",
  async (world, is) => {
    for (const name of listed(is)) await addsSound(world, name);
  },
  async (world) => {
    const { assets } = await (await world.client()).request("assets.list", { kind: "sound", origin: "mine" });
    const files = path.join(world.options.dataRoot ?? path.join(await world.dir(), "data"), "media", "assets");
    return assets.map(({ id, name }) => ({ name, isThere: existsSync(path.join(files, id)) }));
  },
);
inMySetUp(
  "My files",
  async (world, is) => {
    const [, name] = /^(.+), which is really a web page$/.exec(is) ?? [];
    if (!name) throw new Error(`Say what file "${is}" is`);
    // What it really is comes into the backup's file afterwards: ShowSteward takes nobody's web page for a video.
    await addsSound(world, name);
  },
  () => Promise.resolve(null),
  {
    inTheFile(parts) {
      const page = Buffer.from("<!DOCTYPE html><html><body><script>fetch('https://bad.example')</script></body></html>");
      const [part] = [...parts.keys()].filter((one) => one.startsWith("files/"));
      const was = part!.slice("files/".length);
      const is = `${sha256(page).slice(0, 32)}.mp3`;
      parts.delete(part!);
      parts.set(`files/${is}`, page);
      for (const [name, data] of parts) if (name.endsWith(".json")) parts.set(name, Buffer.from(data.toString("utf8").replaceAll(was, is)));
    },
  },
);
inMySetUp(
  "Alerts",
  (_world, is) => (is.startsWith("none kept") ? Promise.resolve() : Promise.reject(new Error(`Say how alerts are "${is}"`))),
  () => Promise.resolve(null),
  // One in which nothing of the kind was ever changed keeps none.
  { inTheFile: (parts) => expect([...parts.keys()]).not.toContain("settings/alerts.json") },
);
inMySetUp(
  "Music folder",
  async (world, is) => {
    const [, folder = is, where] = /^(.+?), (on a network drive that is off|which isn't on this PC)$/.exec(is) ?? [];
    const disk = await world.disk();
    await onDisk(world, folder, { songs: 1 });
    await world.music.watch(folder);
    if (where) goesAfter.set(world, async () => (where.startsWith("on a") ? disk.goes(disk.real(folder), "silent") : disk.delete(disk.real(folder))));
  },
  async (world) => (await (await world.client()).request("musicLibrary.sources", {})).sources.map(({ name }) => name),
  { here: async (world) => goesAfter.get(world)?.() },
);
const goesAfter = new WeakMap<World, () => Promise<void>>();
function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
const askedIn = async (world: World, folder: string): Promise<string[]> => {
  const { asked } = (await world.disk()).under;
  return asked.filter((file) => file.startsWith(folder));
};
Then("ShowSteward hasn't looked for the folder {string}", async (world: World, folder: string) => {
  await world.time.advance(5_000);
  // It has the folder, and knows where it would be.
  expect((await sourceOf(world, folder)).held).toBe(true);
  expect(await askedIn(world, folder)).toEqual([]);
});
Then("ShowSteward looks for the folder {string}", async (world: World, folder: string) => {
  await world.time.settle();
  expect(await askedIn(world, folder)).not.toEqual([]);
});

Core.When("I test the animation {string}", async (world: World, name: string) => {
  const id = await animationCalled(world, name);
  await world.does(async (client) => {
    const document = await client.request("animations.get", { id });
    return client.request("animations.test", { document });
  });
});

// ------------------------------------------------------------ something in every part, and where that is in a backup

const VOICE = "3f0c1a52-6a2f-4f0e-9d5b-0a1b2c3d4e5f";
const SONG = "D:\\Songs of mine";
Given("I have something in every part of ShowSteward", async (world: World) => {
  // A voice of my own is found as ShowSteward starts.
  await world.core();
  await world.closeShowSteward();
  const voice = path.join(await world.dir(), "data", "voices", VOICE);
  await mkdir(voice, { recursive: true });
  await writeFile(path.join(voice, "voice.json"), JSON.stringify({ name: "My own voice", madeAt: 0 }));
  await writeFile(path.join(voice, "recording.wav"), encodeWav({ sampleRate: 24_000, samples: new Float32Array(2_400) }));
  await world.startShowSteward();
  const client = await world.client();
  expect(JSON.stringify(await client.request("readAloud.get", {}))).toContain("My own voice");
  await world.donations.connect("kofi");
  await world.discord.isConnected();
  await putsThere(world, [
    { what: "Commands", is: "!mine" },
    { what: "Sub alert", is: "off" },
    { what: "Animations", is: "Party" },
    { what: "Viewers", is: 'Kettle_Kat, with the note "Loves castles"' },
    { what: "Layout groups", is: "Default, Building" },
  ]);
  await world.rules.have("Tell my board", { steps: [await stepOf(world, `Send a web request to https://board.example, with the key "${KEY}"`)], running: {} });
  // As many sites have it: in the address itself.
  await world.rules.have("Tell my other board", { steps: [await stepOf(world, `Send a web request to https://other.example/key/${KEY}`)], running: {} });
  await addsSound(world, "Boing");
  const picture = await (await world.disk()).write("D:\\Pictures\\Castle.png", PICTURE);
  expect(await world.time.during(client.request("assets.import", { path: picture, name: "Castle" }))).toMatchObject({ added: true });
  await onDisk(world, SONG, { songs: 1 });
  await world.music.watch(SONG);
  // Each of them is in the ShowSteward that is backed up, or its not being in the backup says nothing.
  for (const service of ["twitch", "kofi", "discord", "web"])
    expect([...world.passwords.entries.keys()].filter((one) => one.includes(service))).not.toEqual([]);
});
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Every word in the computer's password store that nobody could guess. */
const secrets = (world: World): string[] =>
  [...world.passwords.entries.values()]
    .flatMap((value) => String(value).match(/[\w.~+/=-]{8,}/g) ?? [])
    .filter((word) => /\d/.test(word) && !/^\d+$|127\.0\.0\.1/.test(word));
const isWritten =
  (what: string | ((world: World) => string[])) =>
  (world: World, { text, bytes }: { text: string; bytes: Buffer }) =>
    (typeof what === "string" ? [what] : what(world)).some((word) => text.includes(word) || bytes.includes(word));
inABackup("my sign-ins to Twitch, Ko-fi and Discord", isWritten(secrets));
inABackup("the key I typed into a web request", isWritten(KEY));
inABackup("the password that locks my backups", isWritten("eightlong8"));
inABackup("the music files in a folder of mine", async (world, { holds }) => {
  const songs = [...(await (await world.disk()).inside(SONG)).values()].map(({ length }) => length);
  expect(songs).not.toEqual([]);
  return [...holds.values()].some((size) => songs.includes(size));
});
inABackup("a read-aloud voice of my own", (_world, { holds, text }) => text.includes("My own voice") || [...holds.keys()].some((name) => name.includes(VOICE)));
interface Kept {
  data: { rules?: { id: string; enabled: boolean }[] };
}
inABackup("my alerts", (_world, { textOf }) =>
  ((JSON.parse(textOf("settings/rules.json")) as Kept).data.rules ?? []).some(({ id, enabled }) => id === SUB && !enabled),
);
inABackup("my commands", (_world, { textOf }) => textOf("settings/rules.json").includes('"mine"'));
inABackup("my animations", (_world, { holds, textOf }) => holds.has("animations/party.json") && textOf("animations/party.json").includes("Party"));
const file =
  (name: string, kind: string) =>
  (_world: World, { holds, textOf }: { holds: Map<string, number>; textOf: (part: string) => string }) => {
    const found = (JSON.parse(textOf("settings/assets.json")) as { data: { items: { id: string; name: string; kind: string }[] } }).data.items.find(
      (one) => one.name === name,
    );
    return found?.kind === kind && holds.has(`files/${found.id}`);
  };
inABackup("my pictures", file("Castle", "image"));
inABackup("my sounds", file("Boing", "sound"));
inABackup("my layouts", (_world, { textOf }) => textOf("settings/overlay-layout.json").includes("Building"));
inABackup("my notes on viewers", (_world, { textOf }) => textOf("settings/viewer-records.json").includes("Loves castles"));
