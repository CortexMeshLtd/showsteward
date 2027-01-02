/** My games in the file of my profile and in a backup of my settings, and coming back from either. */
import { expect } from "vitest";
import { EXPORT_PARTS } from "../../../../packages/protocol/src/index.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { gameCalled } from "../shared/games.js";
import { themeCalled } from "../shared/themes.js";

const Core = at("core");
const DOWNLOADS = "D:\\Downloads";

/** Everything of it, as the page has it ticked when it opens. */
When("I save/saved my profile in the file {string}", async (world: World, name: string) => {
  const disk = await world.disk();
  await disk.folder(DOWNLOADS);
  const path = disk.real(`${DOWNLOADS}\\${name}`);
  const made = await world.puts((client) => client.request("settings.exportProfile", { path, parts: [...EXPORT_PARTS], files: true }));
  disk.called.set(name, made.path);
});

const profiles = async (world: World) => (await world.client()).request("profiles.get", {});
/** The profile I had, and the one that came from the file. */
const both = new WeakMap<World, { mine: string; came: string }>();
/** "I choose the file" of a set-up file (game-files.ts): it asks what to do with it. */
export async function looksAtProfile(world: World, file: string): Promise<void> {
  await world.does(async (client) => {
    const found = await client.request("settings.inspectProfile", { path: file });
    if (found.areas.length === 0) return { reason: "There is no set-up in it" };
    world.question = {
      asks: "Bring in this set-up?",
      answers: {
        "As a new profile": () =>
          world.does(async (later) => {
            const { inUse: active, profiles: had } = await later.request("profiles.get", {});
            await later.request("settings.importProfile", { path: file, viewers: true, shared: false });
            const came = (await later.request("profiles.get", {})).profiles.filter(({ id }) => !had.some((one) => one.id === id));
            expect(came).toHaveLength(1);
            both.set(world, { mine: active, came: came[0]!.id });
            return {};
          }),
      },
    };
    return {};
  });
}
const cameFrom = (world: World): { mine: string; came: string } => {
  const it = both.get(world);
  if (!it) throw new Error("I haven't brought in a profile from a file");
  return it;
};
Then("the new profile holds:", async (world: World, { rows }: Under) => {
  const { came } = cameFrom(world);
  const { summary } = (await profiles(world)).profiles.find(({ id }) => id === came)!;
  for (const { what } of rows) expect(summary).toContain(what);
});
/** It asks about what the other one would start or stop: I say yes. */
async function goesTo(world: World, id: string): Promise<void> {
  await world.does(async (client) => {
    const answer = await client.request("profiles.use", { id, allow: [] });
    if (answer.outcome === "ask") await client.request("profiles.use", { id, allow: answer.stops });
    return {};
  });
  expect((await profiles(world)).inUse).toBe(id);
  // The other one's overlay has an address of its own: OBS loads that page before I do anything more.
  await world.time.advance(1_000);
  if (world.overlay.isSetUp) await world.overlay.isLoaded();
}
Core.When("I switch to the new profile", (world: World) => goesTo(world, cameFrom(world).came));
Core.When("I switch back to my own profile", (world: World) => goesTo(world, cameFrom(world).mine));

// ------------------------------------------------------------ backups of my settings

const FILES: Record<string, RegExp> = { "the theme on stream": /[\\/]overlay-theme\.json/ };
/** That and nothing else: there is room for all that is smaller. */
Given("{string} can't be saved, as {string}", async (world: World, what: string, why: string) => {
  const file = FILES[what];
  if (!file || why !== "The disk is full.") throw new Error(`Say where "${what}" is kept, in steps/overlays/games-kept.ts, and how "${why}" comes about`);
  await world.client();
  (await world.disk()).under.refuses = file;
});

const made = new WeakMap<World, Map<string, string[]>>();
/** Taken while it was so, and then it was as the story has it again. */
Given("I have the backup {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const client = await world.client();
  const { game: current } = await client.request("gameLayouts.get", {});
  for (const { what, is = "" } of rows) {
    if (what === "On stream")
      await world.puts(async (there) => there.request("gameLayouts.use", { id: is === "Default" ? null : (await gameCalled(world, is)).id }));
    else if (what === "Theme") await world.puts(async (there) => there.request("overlayTheme.use", { theme: await themeCalled(world, is) }));
    else throw new Error(`Say what "${what}" of a backup is, in steps/overlays/games-kept.ts`);
  }
  // What is saved is on the disk a moment later.
  await world.time.advance(2_000);
  await world.puts((there) => there.request("settings.backupNow", {}));
  const { backups } = await client.request("settings.backups", {});
  const newest = backups.filter((one) => one.current && /^Overlay /.test(one.label)).map((one) => one.name);
  made.set(world, new Map(made.get(world)).set(name, newest));
  await world.time.advance(60_000);
  await world.puts((there) => there.request("gameLayouts.use", { id: current }));
});
/** "Overlay" is its layouts and its theme, which that page has beside each other. */
Core.When("I put back {string} from the backup {string}", async (world: World, part: string, name: string) => {
  const names = made.get(world)?.get(name);
  if (part !== "Overlay" || !names?.length) throw new Error(`There is no "${part}" in the backup "${name}"`);
  await world.does((client) => client.request("settings.restoreBackup", { names }));
});
