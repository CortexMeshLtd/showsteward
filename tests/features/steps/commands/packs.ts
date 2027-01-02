/** Commands that go from one ShowSteward to another: packs in a file, and the ready-made ones. */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "vitest";
import { animationsIn } from "../../../../packages/core/src/rules-ipc/animation-use.js";
import {
  animationFiles,
  commandPackFileName,
  PACKAGE_EXTENSION,
  PACKAGE_LICENCES,
  POINTS_TAKE_ACTION,
  RUN_PROGRAM_ACTION,
  WEB_REQUEST_ACTION,
  type ActionNode,
} from "../../../../packages/protocol/src/index.js";
import { buttonLike } from "../../run/by-name.js";
import { inACommand } from "../../run/commands-world.js";
import { unasked } from "../../run/my-folders.js";
import { animationPlayed, animationWith, inThePack, packed, packOf, type InPack } from "../../run/packs.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { Given, justBefore, Then, When, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { isAtWork } from "../shared/at-work.js";
import { animationCalled } from "../shared/rewards.js";

const DOWNLOADS = "D:\\Downloads";
const reply = (text: string): ActionNode => actionStep("chat.command-reply", { text });
const webRequest = (url: string): ActionNode => actionStep(WEB_REQUEST_ACTION, { method: "GET", url, headers: [], body: "", timeoutSeconds: 10 });

// ------------------------------------------------------------ sharing mine

When("I share the command {string} as the pack {string}", async (world: World, command: string, name: string) => {
  const { id } = await world.commands.now(command);
  const disk = await world.disk();
  const folder = await disk.folder(DOWNLOADS);
  const path = `${folder}/${commandPackFileName(name)}`;
  await world.does((client) => client.request("commandPacks.export", { ids: [id], name, madeBy: "", note: "", path }));
});
Then("no file is made", async (world: World) => {
  await world.time.settle();
  expect([...(await (await world.disk()).everything()).now.keys()]).toEqual([]);
});
Then("the file {string} has only this about {string}:", async (world: World, name: string, command: string, { rows }: Under) => {
  const { commands } = await inThePack(await (await world.disk()).find(name));
  // Brought in where nothing else of mine is, it has what the table says, and all the rest is as a new command has it.
  const says = await world.commands.read(command, rows);
  const { steps: _, ...asNew } = packed(command, []);
  expect(commands).toEqual([{ ...asNew, ...says.form, reply: undefined, steps: [reply(says.form.reply!)] }]);
});

// ------------------------------------------------------------ a file from somebody else

/** The sites a pack's web requests go to: one on this computer, which counts them. */
const asked = new WeakMap<World, string[]>();
async function aSite(world: World): Promise<string> {
  if (world.isRunning && world.options.webRequests !== "loopback") throw new Error("ShowSteward started with no way to send a web request in this story");
  const seen: string[] = [];
  asked.set(world, seen);
  const site = createServer((request, response) => {
    seen.push(request.url ?? "");
    response.end("ok");
  });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  world.after(() => new Promise((resolve) => site.close(resolve)));
  world.options.webRequests = "loopback";
  return `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
}
/** ShowSteward starts able to send one, in a story that says it doesn't. */
justBefore(/^/, (world) => {
  if (!world.isRunning && world.toCome.includes("no web request is sent")) world.options.webRequests = "loopback";
});
aStep(/^Send a web request to "[\w.]+"$/, async (world) => webRequest(await aSite(world)));
/** The one I chose, that waits for "Add". */
const chosen = new WeakMap<World, string>();
async function chooses(world: World, client: Client, path: string): Promise<unknown> {
  const pack = await client.request("commandPacks.inspect", { path });
  if (pack.ok) chosen.set(world, pack.importId);
  return pack;
}
buttonLike(/^Add (\d+) commands?$/, async (world) => {
  const importId = chosen.get(world);
  if (!importId) throw new Error("I have chosen no pack");
  return (await world.client()).request("commandPacks.apply", { importId });
});
/** Of the animation it plays: the video that shows in it. */
inACommand("Video", async (world) => {
  const client = await world.client();
  const [{ animations }, { assets }] = [await client.request("animations.list", {}), await client.request("assets.list", {})];
  const videos = new Map<string, string>();
  for (const { id, builtIn } of animations) {
    if (builtIn) continue;
    const document = await client.request("animations.get", { id });
    const used = [...animationFiles(document)]
      .filter(([, use]) => use === "video")
      .map(([asset]) => assets.find((one) => one.id === asset)?.name ?? "one that isn't there");
    videos.set(id, used.join(", "));
  }
  return {
    shown: ({ steps }) =>
      animationsIn({ type: "sequence", steps: steps ?? [], stopOnError: false })
        .map((id) => videos.get(id) ?? "")
        .join(", "),
  };
});
async function adds(client: Client, path: string): Promise<unknown> {
  const pack = await client.request("commandPacks.inspect", { path });
  return pack.ok ? client.request("commandPacks.apply", { importId: pack.importId }) : pack;
}

Given("I added the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const commands = [];
  for (const { command = "", does = "" } of rows) {
    const words = /^replies "(.*)"$/.exec(does)?.[1];
    const step = words !== undefined ? reply(words) : /^sends a web request to /.test(does) ? webRequest(await aSite(world)) : null;
    if (!step) throw new Error(`Say what a command of a pack does when it "${does}"`);
    commands.push(packed(command, [step]));
  }
  const file = await (await world.disk()).write(`${DOWNLOADS}\\${name}`, await packOf(commands));
  await world.does((client) => adds(client, file));
  for (const { name: command } of commands) await world.commands.now(command);
});
Then("no web request is sent", async (world: World) => {
  // Longer than it takes to send one.
  await world.time.advance(1_000);
  expect(asked.get(world) ?? []).toEqual([]);
});
Then("the command {string} has a step that needs a look", async (world: World, name: string) => {
  expect((await world.commands.now(name)).problems ?? []).toHaveLength(1);
});

/** Files that can't be used, by what is wrong with them. */
const WRONG: Record<string, (world: World) => Buffer | Promise<Buffer>> = {
  "an animation": async (world) => {
    const path = `${await (await world.disk()).folder("D:\\Shared")}/gg${PACKAGE_EXTENSION}`;
    const client = await world.client();
    const id = await animationCalled(world, "My own");
    const options = { id, name: "GG", madeBy: "", licence: PACKAGE_LICENCES[0], note: "", leaveOut: [], leaveOutFonts: [] };
    const made = await world.time.during(client.request("animationPackages.export", { ...options, path }));
    if (!made.saved) throw new Error(made.reason);
    return readFile(path);
  },
  "a renamed text file": () => Buffer.from("My shopping list: tea, biscuits."),
  "a pack from a newer ShowSteward": () => packOf([packed("!brew", [reply("Brewing")])], { version: 99 }),
  "a pack with a step that starts a program": () =>
    packOf([packed("!brew", [actionStep(RUN_PROGRAM_ACTION, { program: "C:\\Tools\\fog.exe", args: "", startIn: null, wait: true, waitSeconds: 30 })])]),
  "a pack with a hidden price": () =>
    packOf([packed("!brew", [actionStep(POINTS_TAKE_ACTION, { on: true, amount: 50, currency: "coins", short: "" }), reply("Brewing")])]),
};
/** One command that plays one animation, with the files that has: the table's rows, each saying what it is. */
async function anAnimated(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const called = (what: string): string[] => rows.filter((row) => row.what === what).map(({ is = "" }) => is);
  const [command = "!party"] = called("command");
  // A picture comes last, so that something is in already while there is more to come.
  const inIt = animationWith(called("animation")[0] ?? command.replace(/^!/, ""), [
    ...called("video"),
    ...called("file"),
    ...(called("video").length > 0 ? ["last.png"] : []),
  ]);
  packs.set(world, inIt);
  const steps = inIt.animations.map(({ id }) => animationPlayed(id));
  await (await world.disk()).write(`${DOWNLOADS}\\${name}`, await packOf([packed(command, steps)], {}, inIt));
}
const packs = new WeakMap<World, InPack>();
/** It goes on by itself until I cancel it, or until something else happens: its last file isn't in its place yet. */
Given("{string} is half way through being added", async (world: World, name: string) => {
  const client = await world.client();
  const disk = await world.disk();
  const pack = await world.time.during(client.request("commandPacks.inspect", { path: await disk.find(name) }));
  if (!pack.ok) throw new Error(pack.reason);
  const last = packs.get(world)!.media.at(-1)!.item;
  const { is } = disk.waitsAt(new RegExp(`${last.ref.replace(".", "\\.")}$`));
  const { importId } = pack;
  const answer = client.request("commandPacks.apply", { importId });
  // Whatever becomes of it when ShowSteward goes away under it.
  answer.catch(() => undefined);
  await world.time.during(is);
  world.underWay = async () => {
    await client.request("commandPacks.cancel", { importId });
    disk.goesOn();
    return answer;
  };
});
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const [what, ...more] = rows;
  if (rows.some((row) => row.what === "command")) return anAnimated(world, name, rows);
  if (what?.command !== undefined) {
    // One of the usual kind: a command in each row.
    const commands = [];
    for (const { command = "", ...is } of rows) {
      const { form } = await world.commands.read(command, [is]);
      const { reply: says, ...rest } = form;
      if (!says) throw new Error(`Say what "${command}" of the pack replies`);
      commands.push({ ...packed(command, [reply(says)]), ...rest });
    }
    await (await world.disk()).write(`${DOWNLOADS}\\${name}`, await packOf(commands));
    return;
  }
  const wrong = what?.what === "what it is" && more.length === 0 ? WRONG[what.is ?? ""] : undefined;
  if (!wrong) throw new Error(`Say how the file "${name}" is made. There are: ${Object.keys(WRONG).join(" · ")}`);
  await (await world.disk()).write(`${DOWNLOADS}\\${name}`, await wrong(world));
});
/** "I choose the file …" (steps/shared/folders.ts), where no page has asked for one. */
unasked.by = (world) => (client, file) => chooses(world, client, file);

// ------------------------------------------------------------ the ready-made ones

async function readyMade(world: World, title: string): Promise<void> {
  const client = await world.client();
  const { packs } = await client.request("commands.packs", {});
  const pack = packs.find(({ name }) => name === title);
  if (!pack) throw new Error(`There is no ready-made pack "${title}". There are: ${packs.map(({ name }) => name).join(" · ")}`);
  await world.does(() => client.request("commands.addPacks", { packs: [pack.id], discord: "", socials: "" }));
}
When("I add/added the ready-made pack {string}", readyMade);
/** The box beside it is empty: that is how it is sent. */
Given("I gave no link for my Discord", () => undefined);
Then("no command is there twice", async (world: World) => {
  const names = (await world.commands.all()).map(({ name }) => name);
  expect(names).toEqual([...new Set(names)]);
});

/** A story that says when ShowSteward is done speaks of it at work: at the first of the files in the pack. */
justBefore(/^I press "Add \d+ commands?"$/, async (world) => {
  const first = packs.get(world)?.media[0]?.item;
  if (first && isAtWork(world)) (await world.disk()).waitsAt(new RegExp(`${first.ref.replace(".", "\\.")}$`));
});
