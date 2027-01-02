/** My music's folders, for a story about something else too: having one, choosing it, taking it out, and how it can go. */
import { existsSync } from "node:fs";
import { expect } from "vitest";
import { PNG } from "../../../../packages/core/src/music-folders/songs.js";
import { pickedInTheStudio } from "../../run/asset-picker.js";
import { under } from "../../run/file-system.js";
import { LONG } from "../../run/music-world.js";
import { onDisk, read, sourceOf, sourcesOf, unasked } from "../../run/my-folders.js";
import { songFile } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

/** With a song in it. ShowSteward has it already, unless the story is about choosing it. */
Given("I have the folder {string}", async (world: World, folder: string) => {
  if (world.story.some((said) => said === `I choose the folder "${folder}"` || (said.includes(folder) && said.endsWith('in "Folder"'))))
    return void (await onDisk(world, folder, { songs: 1 }));
  await world.music.have([{ title: `A song in ${folder}`, folder }]);
});
Given("the song {string} is in my folder {string}", (world: World, title: string, folder: string) => world.music.have([{ title, folder }]));
Given("ShowSteward has read {int} of the {int} files in the folder {string}", async (world: World, done: number, songs: number, folder: string) => {
  await onDisk(world, folder, { songs, read: done });
  await world.music.watch(folder);
  await world.time.sees(async () => expect((await sourceOf(world, folder)).status).toMatchObject({ state: "scanning", done, total: songs }));
});
When("I remove/removed the folder {string} from ShowSteward", async (world: World, folder: string) => {
  const { id, name } = await sourceOf(world, folder);
  await world.does((client) => client.request("musicLibrary.removeFolder", { id }));
  world.music.forget(name);
  await world.moment();
});

Then("my folders are:", async (world: World, { rows }: Under) => {
  const disk = await world.disk();
  const mine = (await sourcesOf(world)).filter(({ provider }) => provider === "local");
  // The whole of what another computer shares has a "\" at its end, which no page shows.
  const now = mine.map(({ name }) => disk.said(name).replace(/(?<=\w)\\$/, ""));
  // In a table Gherkin takes the "\\" that another computer's name begins with for one.
  expect(now).toEqual(rows.map(({ folder = "" }) => folder.replace(/^\\(?!\\)/, "\\\\")));
});

/** ShowSteward still has it, and all that is in it. */
Then("the folder {string} is as I left it", async (world: World, folder: string) => {
  await read(world, folder);
  await sameFiles(world, folder);
  expect((await sourceOf(world, folder)).tracks).toBe((await world.disk()).asWritten(folder).size);
});
/** Its songs are as the story put them there: ShowSteward only ever reads them. */
async function sameFiles(world: World, folder: string): Promise<void> {
  const disk = await world.disk();
  const [now, before] = [await disk.inside(folder), disk.asWritten(folder)];
  expect(before.size).toBeGreaterThan(0);
  expect([...now.keys()].sort()).toEqual([...before.keys()].sort());
  for (const [file, content] of before) expect({ file, same: now.get(file)!.equals(content) }).toEqual({ file, same: true });
}
Then("every file in the folder {string} is as it was", sameFiles);

Then("{string} is in my library", async (world: World, name: string) => expect((await world.music.track(name))?.title).toBe(name));
Then("{string} isn't in my library", async (world: World, name: string) => expect(await world.music.track(name)).toBeUndefined());

/** The folder's drive, or the computer it is on, or its name: how it can go, by what a story says of it. */
const GOES: Record<string, (world: World, place: string) => Promise<void>> = {
  "is on a drive I unplug": async (world, place) => (await world.disk()).goes(place, "unplugged"),
  "is on a PC I switch off": async (world, place) => {
    const disk = await world.disk();
    // It has been there all along, behind a drive's letter: ShowSteward has seen so before the PC goes.
    if (!place.startsWith("\\\\")) {
      disk.under.elsewhere.set(place, "\\\\ATTIC\\Music");
      await (await world.client()).request("musicLibrary.scan", {});
      await world.time.settle();
    }
    disk.goes(place, "off");
  },
  "is renamed": async (world, place) => (await world.disk()).move(place, `${place} (old)`),
};
for (const [how, goes] of Object.entries(GOES))
  When(`the folder {string} ${how}`, async (world: World, folder: string) => {
    const place = (await world.disk()).real(folder);
    gone.set(world, { ...gone.get(world), [place]: how });
    await goes(world, place);
  });
const gone = new WeakMap<World, Record<string, string>>();
/** ShowSteward looks whether a folder is there more often than this. */
const SEEN_MS = 45_000;
const comesBack = async (world: World, name: string): Promise<void> => {
  const disk = await world.disk();
  const place = disk.whereItWas(name);
  if (gone.get(world)?.[place] === "is renamed") await disk.move(`${place} (old)`, place);
  else await disk.comesBack(place);
};
When("the folder {string} comes back", comesBack);
When("the folder {string} {can} be found", async (world: World, folder: string, can: boolean) => {
  if (can) return comesBack(world, folder);
  // One a story has only now named is one of mine.
  const disk = await world.disk();
  const isNew = !(await sourcesOf(world)).some(({ name }) => disk.said(name).includes(folder));
  if (isNew) {
    await world.music.have([{ title: `A song in ${folder}`, folder }]);
    await world.music.ready();
  }
  await GOES["is on a drive I unplug"]!(world, (await world.disk()).real(folder));
  // It has been so for a while: ShowSteward has looked for it since.
  if (isNew) await world.time.advance(SEEN_MS);
});

/** In a dialog of the computer's own, which what I did just now has opened. */
export const choose = async (world: World, name: string): Promise<void> => {
  if (await pickedInTheStudio(world, name)) return;
  const disk = await world.disk();
  const file = await disk.at(name);
  // Only what is there can be chosen: a song by its name, or a picture beside the music.
  if (/\.(mp3|png)$/.test(name) && !existsSync(String(under(file)))) await disk.write(name, name.endsWith(".png") ? PNG : songFile(LONG));
  // Where nothing has asked and there is no page, it is a playlist's: "Import" on the Playlists page.
  const asksForFile = world.asksForFile ?? (world.windows.isOpen() ? null : (unasked.by?.(world) ?? null));
  if (asksForFile) {
    world.asksForFile = null;
    return world.does((client) => asksForFile(client, file));
  }
  const before = (await sourcesOf(world)).map(({ id }) => id);
  // A file may be read before the page hears of it, and a big one takes its time.
  await world.time.during(world.windows.computer.choose(file));
  await world.moment();
  // Music chosen there has been read by the time I look, unless some of it is still being copied.
  if ((await world.disk()).under.copying.size > 0) return;
  await world.time.sees(async () =>
    expect((await sourcesOf(world)).filter(({ id, status }) => !before.includes(id) && status.state === "scanning")).toEqual([]),
  );
  await world.moment();
};
When("I choose the file {string}", choose);
When("I choose the folder {string}", choose);
const chooseNone = async (world: World) => {
  await world.time.during(world.windows.computer.choose());
  await world.moment();
};
Page.When("I close the window that opens without choosing", chooseNone);
Page.When("I choose no folder", chooseNone);
