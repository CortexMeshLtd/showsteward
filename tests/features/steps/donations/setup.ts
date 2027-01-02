/** The music pages of setup, finished as their Continue does it, and the folders there are to choose there. */
import { expect } from "vitest";
import type { SetupMusicChoice } from "../../../../packages/protocol/src/index.js";
import { afterMusicPage } from "../../../../apps/desktop/src/renderer/setup/media-format.js";
import { onDisk } from "../../run/my-folders.js";
import { setupState } from "../../run/setup-pages.js";
import { fileOfKind } from "../../run/song-file.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

const CHOICES: Record<string, SetupMusicChoice | null> = {
  "Folders on this computer": "folders",
  Plex: "plex",
  "Music websites, such as Epidemic Sound": "websites",
  "Show what another app is playing": "other-app",
  "No music for now": null,
};
const ticked = ({ rows }: Under): string[] => rows.map(({ choice = "" }) => choice);

Core.When('I finish "Where is your music?" in setup with only these ticked:', async (world: World, under: Under) => {
  const music = ticked(under).flatMap((name) => {
    if (!(name in CHOICES)) throw new Error(`"Where is your music?" has no "${name}". It has: ${Object.keys(CHOICES).join(" · ")}`);
    return CHOICES[name] ?? [];
  });
  const client = await world.client();
  const others = await client.request("otherApps.get", {});
  if (others.available && others.on !== music.includes("other-app")) await client.request("otherApps.set", { on: music.includes("other-app") });
  await client.request("setup.setMusic", { music });
  const to = afterMusicPage("music", music, false);
  if (to === "done" || to === "skipped") await client.request("setup.mark", { step: "music", as: to });
  await world.time.settle();
  expect((await setupState(world)).music).toEqual(music);
});

Core.When("I choose the Plex server {string} in setup", async (world: World, name: string) => {
  await world.plex.signIn();
  expect(await world.time.during(world.plex.use(name), 50)).toMatchObject({ ok: true });
  // Its songs would have been read by then.
  await world.moment();
});
Core.When('I finish "Connect Plex" in setup with only these ticked:', async (world: World, under: Under) => {
  const names = ticked(under);
  const { libraries } = await world.plex.state();
  const chosen = libraries.filter(({ name }) => names.includes(name));
  expect(chosen.map(({ name }) => name).sort()).toEqual([...names].sort());
  const client = await world.client();
  await client.request("plex.setLibraries", { libraries: chosen.map(({ key, label }) => ({ key, label })) });
  await client.request("setup.mark", { step: "music", as: "done" });
  await world.plex.inSync();
});

/** "3 songs from 2 albums and 2 artists", "an AIFF file and a WMA file", or "nothing". */
Given("I have these folders:", async (world: World, { rows }: Under) => {
  const disk = await world.disk();
  for (const { name = "", has = "" } of rows) {
    const [, songs, albums, artists] = /^(\d+) songs from (\d+) albums and (\d+) artists$/.exec(has) ?? [];
    const kinds = [...has.matchAll(/an? (\w+) file/g)].map(([, kind = ""]) => kind);
    if (songs)
      await onDisk(world, name, {
        songs: Number(songs),
        tags: (i) => ({ album: `Album ${(i % Number(albums)) + 1}`, artist: `Artist ${(i % Number(artists)) + 1}` }),
      });
    else if (kinds.length > 0) for (const kind of kinds) await disk.write(`${name}\\A recording.${kind.toLowerCase()}`, fileOfKind(kind));
    else if (has === "nothing") await disk.folder(name);
    else throw new Error(`Say what "${has}" is, in steps/donations/setup.ts`);
  }
});
