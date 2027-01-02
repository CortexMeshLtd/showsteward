/** A widget's HTML started from something else: from another theme of mine, or from a file with one widget's HTML in it. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { startCards } from "../../../../apps/desktop/src/renderer/overlays/theme-start-format.js";
import { lookFileBytes } from "../../../../packages/core/src/look-files/index.js";
import { lookPlaceType, type LookContent, type LookType } from "../../../../packages/protocol/src/index.js";
import { changeHtml, hearsOf, htmlCalled, lookIn, meetsHtml, placeCalled } from "../../run/own-html.js";
import { Given, Then, When } from "../../run/steps.js";
import { onMyDisk } from "../../run/theme-files.js";
import type { World } from "../../run/world.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { themeCalled, themeOfMine } from "../shared/themes.js";
import { cardThat } from "./cards-from-a-file.js";
import { aFileOfMine, fileOfMine } from "./files.js";
import { came } from "./html-from-a-file.js";

// ------------------------------------------------------------ a file with a widget's HTML in it

const FILES = "C:\\Users\\me\\Downloads";
const KINDS: Readonly<Record<string, LookType>> = { "a goal bar": "goal", "a counter": "counter" };
/** What the page calls it once it is in the editor. */
const THE_FILES = "the file's HTML";
const PICTURE = /^a picture (\S+), (\d+) x (\d+)$/;

aFileOfMine(/\.showsteward-look$/i, async (world, name, rows) => {
  const disk = await world.disk();
  let type: LookType = "goal";
  let html: string | null = null;
  const files: { name: string; data: Buffer }[] = [];
  let content: Pick<LookContent, "html" | "css"> | null = await cardThat(world, name, rows);
  if (content || rows.some(({ what = "" }) => what === "HTML for Alert card")) type = "alert";
  for (const { what = "", is = "" } of content ? [] : rows) {
    const picture = PICTURE.exec(is);
    if (what === "What is in it" && is === "nothing") return disk.write(`${FILES}\\${name}`, Buffer.alloc(0));
    if (what === "What is in it" && picture) {
      const [, called = "", width, height] = picture;
      files.push({ name: called, data: await readFile(await onMyDisk(world, `${called}, ${width} × ${height}`)) });
      html = `<img src="${called}" alt="">`;
    } else if (what === "What is in it") {
      if (!KINDS[is]) throw new Error(`Say what "${is}" in a file is, in steps/looks/start-from.ts`);
      type = KINDS[is];
    } else if (what === "HTML for Goal bar") html = is;
    else if (what === "HTML for Alert card") content = await htmlCalled(world, "my own HTML", type);
    else if (what === "HTML, line 4") content = is === "" ? null : await htmlCalled(world, `${is} on line 4`, type);
    else throw new Error(`Say what "${what}" of a file with a widget's HTML is, in steps/looks/start-from.ts`);
  }
  content ??= html === null ? await htmlCalled(world, `what ${name} has`, type) : { html, css: "" };
  // As the story writes it, or as it is on the page.
  meetsHtml(world, THE_FILES, type, { ...content, files: [] });
  if (html !== null) meetsHtml(world, html, type, { ...content, files: [] });
  return disk.write(`${FILES}\\${name}`, await lookFileBytes({ name: name.replace(/\..*$/, ""), type, ...content, files }, new Date(0)));
});

When("I save the HTML of {string} in {string} to the file {string}", async (world: World, name: string, on: string, file: string) => {
  const look = await lookIn(world, await themeCalled(world, on), await placeCalled(world, name));
  if (!look) throw new Error(`"${name}" has no HTML of its own in "${on}"`);
  const to = path.join(await (await world.disk()).folder(FILES), file);
  await world.does((client) => client.request("widgetLooks.export", { id: look.id, path: to }));
});

// ------------------------------------------------------------ starting from it

/** A file is looked at first, as its page does: what is wrong with it is said there, and nothing is asked for. */
async function startsFromFile(world: World, theme: string, name: string, file: string): Promise<void> {
  const place = await placeCalled(world, name);
  const at = await fileOfMine(world, file);
  await world.does(async (client) => {
    const seen = await client.request("widgetLooks.inspectFile", { path: at });
    if (!seen.ok) return { ok: false, reason: `${seen.title}. ${seen.reason}` };
    const { look } = seen;
    if (look.type === lookPlaceType(place) && look.state !== "ready") return { ok: false, reason: look.problems.map(({ text }) => text).join(" ") };
    return client.request("widgetLooks.importFile", { path: at, hash: look.hash!, home: { theme, place } });
  });
  await hearsOf(world, theme, place);
}
When("I start the HTML of {string} in {string} from {string}", async (world: World, name: string, on: string, from: string) => {
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  if (/\.[\w-]+$/.test(from)) return startsFromFile(world, theme, name, from);
  const place = await placeCalled(world, name);
  const start = { kind: "theme", theme: await themeCalled(world, from) } as const;
  const source = await (await world.client()).request("widgetLooks.source", { theme, place, from: start });
  if (!source.ok) throw new Error(`It can't start from "${from}": ${source.reason}`);
  const kept = await changeHtml(world, theme, place, source.content, start);
  if (kept !== true) throw new Error(`What "${from}" has can't be kept: ${kept}`);
  await world.time.settle();
});

// ------------------------------------------------------------ what there is to start from

Given("in the theme {string}, {string} is drawn with HTML from a file that I haven't looked at", async (world: World, on: string, name: string) =>
  came(world, on, name, await htmlCalled(world, "somebody's bar", await typeIn(world, on, name))),
);
/** An older ShowSteward, whose checks were others, let it through: nobody is asked to look at it. */
Given("in the theme {string}, {string} is drawn with HTML with a mistake in it", async (world: World, on: string, name: string) =>
  came(world, on, name, await htmlCalled(world, "a script on line 4", await typeIn(world, on, name)), false),
);
async function typeIn(world: World, on: string, name: string): Promise<LookType> {
  await themeOfMine(world, on);
  await widgetsAreThere(world);
  return lookPlaceType(await placeCalled(world, name));
}
const offered = new WeakMap<World, string[]>();
When("I look for something to start {string} from", async (world: World, name: string) => {
  const home = { theme: await themeOfMine(world, "My Marquee"), place: await placeCalled(world, name) };
  const { looks } = await (await world.client()).request("widgetLooks.list", {});
  offered.set(
    world,
    startCards(home, looks).map(({ title }) => title),
  );
});
Then("I {can} start from {string}", (world: World, can: boolean, name: string) => {
  const all = offered.get(world);
  if (!all) throw new Error("I haven't looked for anything to start from");
  if (all.includes(`${name}'s`) !== can) throw new Error(`I can start from: ${all.join(" · ")}`);
});
