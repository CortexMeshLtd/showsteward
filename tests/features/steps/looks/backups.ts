/** HTML of mine in a backup and in a file for a friend: what goes along that I haven't saved, and what comes back. */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { EXPORT_PARTS, lookPlaceType, type LookContent } from "../../../../packages/protocol/src/index.js";
import { backupsOf } from "../../run/backups-world.js";
import { BUILT_IN, hasHtml, lookIn, nameOf, placeCalled, unsavedIn } from "../../run/own-html.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { wordsIn } from "../shared/a-file.js";
import { backsUp, restoreBackup } from "../shared/backups.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { themeOfMine } from "../shared/themes.js";

/** Made while it was so, and then it was as the story has it again. */
Given("I have the backup {string}, with:", async (world: World, _name: string, { rows }: Under) => {
  await widgetsAreThere(world);
  const since: [theme: string, widget: string, html: string][] = [];
  for (const { what = "", is = "" } of rows) {
    const [, widget = "", on = ""] = /^(.+) in "(.+)"$/.exec(what) ?? [];
    if (!on) throw new Error(`Say what "${what}" of a backup is, in steps/looks/backups.ts`);
    const theme = await themeOfMine(world, on);
    const place = await placeCalled(world, widget);
    const look = await lookIn(world, theme, place);
    const html = look?.current ? nameOf(world, lookPlaceType(place), look.current) : BUILT_IN;
    // The very same one is still there, and not another that is like it.
    if (html === is) continue;
    since.push([theme, widget, html]);
    await hasHtml(world, theme, widget, is);
  }
  await backsUp(world, await world.client());
  for (const one of since) await hasHtml(world, ...one);
});
When("I bring back the backup {string}", (world: World) => restoreBackup(world));

/** Everything there is to choose goes in it, my files too. */
When("I save my set-up to the file {string}", async (world: World, name: string) => {
  const disk = await world.disk();
  const file = `${await disk.folder("D:\\Downloads")}/${name}`;
  disk.called.set(name, file);
  await world.does((client) => client.request("settings.exportProfile", { path: file, parts: [...EXPORT_PARTS], files: true }));
});

/** As it is now: a backup or a file made of it leaves it as it was. */
async function mine(world: World): Promise<LookContent[]> {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  const all = [];
  for (const { id } of themes) all.push(...(await unsavedIn(world, id)).values());
  if (all.length === 0) throw new Error("I have no HTML that isn't saved");
  return all;
}
const isThere = async (world: World, text: string): Promise<boolean[]> =>
  (await mine(world)).map(({ html, css }) => text.includes(JSON.stringify(css || html)));
Then("my unsaved HTML is in the backup {string}", async (world: World, _name: string) => {
  const place = path.join(await world.dir(), "backups");
  const [file = ""] = await readdir(place);
  const text = await backupsOf(world).open(path.join(place, file), null, async (opened) => {
    const texts = [];
    for (const { name } of opened.entries) if (name.endsWith(".json")) texts.push(await opened.readText(name));
    return texts.join("\n");
  });
  expect(await isThere(world, text), "each HTML of mine that isn't saved, in the backup").toEqual([true]);
});
Then("my unsaved HTML isn't in the file {string}", async (world: World, name: string) => {
  const text = [...(await wordsIn(world, name)).values()].join("\n");
  // It is the theme it belongs to that goes, so the file could have had it.
  expect(text).toContain("My Marquee");
  expect(await isThere(world, text), "each HTML of mine that isn't saved, in the file").toEqual([false]);
});
