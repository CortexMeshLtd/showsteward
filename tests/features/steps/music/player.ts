/** The player along the bottom of the Music pages: its shape at every size, and what it does while the background service is away. */
import { expect } from "vitest";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");

const PLAYER = "Player";
const PLACE = "Place in the track";
const VOLUMES = ["How loud the music is on stream", "How loud the music is for you"];
const LONG = "The very long name of a song that goes on well past the end of any player, for as long as the person who made it had something to say";

// ------------------------------------------------------------ its shape

/** How high it was before anything played. */
const height = new WeakMap<World, number>();
const player = async (screen: Screen) => screen.box(await screen.part(PLAYER));
When("a song with a very long title starts", async (world: World) => {
  const screen = world.windows.front();
  await expect(screen.words(await screen.part(PLAYER))).resolves.toContain("Nothing playing");
  height.set(world, (await player(screen)).height);
  await world.music.ready();
  const [song] = await world.music.add(LONG);
  await (await world.client()).request("music.play", { selection: { kind: "tracks", tracks: [song!] } });
  await world.time.sees(() => expect(world.music.viewersHear().song).toBe(LONG));
  await world.moment();
});
Then("the player is as high as it was with nothing playing", async (world: World) => {
  expect((await player(world.windows.front())).height).toBe(height.get(world));
});
Then("nothing in the player sits on anything else", async (world: World) => {
  const screen = world.windows.front();
  expect(await screen.onTopOfEachOther(await screen.part(PLAYER))).toEqual([]);
});
/** Where a part of it can be, by what a scenario calls that. */
const PLACES: Record<string, Record<string, (screen: Screen) => Promise<void>>> = {
  "both volumes": {
    "beside each other": async (screen) => expect(await screen.isBeside(VOLUMES[0]!, VOLUMES[1]!)).toBe(true),
  },
  "the position": {
    "under its buttons": async (screen) => {
      const [place, pause] = [await screen.place(PLACE), await screen.place("Pause")];
      expect(place.y).toBeGreaterThanOrEqual(pause.y + pause.height - 1);
    },
    "along its top": async (screen) => {
      const [place, all] = [await screen.place(PLACE), await player(screen)];
      expect({ top: place.y + place.height / 2 - all.y < 12, across: place.width > all.width * 0.8 }).toEqual({ top: true, across: true });
    },
  },
};
Then("the player has:", async (world: World, { rows }: Under) => {
  const screen = world.windows.front();
  for (const { what = "", where = "" } of rows) {
    const [, button] = /^behind "(.+)"$/.exec(where) ?? [];
    if (button !== undefined && what === "both volumes") {
      for (const volume of VOLUMES) expect(await screen.sees(volume)).toBe(false);
      await screen.press(button);
      for (const volume of VOLUMES) expect(await screen.sees(volume)).toBe(true);
      await screen.press(button);
      continue;
    }
    const look = PLACES[what]?.[where];
    if (!look) throw new Error(`No code says how "${what}" is "${where}"`);
    await look(screen);
  }
});
When("I point at the title", async (world: World) => {
  const screen = world.windows.front();
  await screen.pointAt(LONG, await screen.part(PLAYER));
});
Then("I see the whole title", async (world: World) => expect(await world.windows.front().tip()).toBe(LONG));

// ------------------------------------------------------------ while the background service is away

const BUTTONS = ["Shuffle", "Previous", "Pause", "Next", "Repeat: off"];
Then("I can't press the player's buttons or move its sliders", async (world: World) => {
  const screen = world.windows.front();
  const works = [];
  const all = await screen.part(PLAYER);
  for (const name of BUTTONS) if (await screen.canPress(name, all)) works.push(name);
  for (const name of [PLACE, ...VOLUMES]) if (await screen.canTurn(name)) works.push(name);
  expect(works).toEqual([]);
});
Then("the position of {string} moves on", async (world: World, song: string) => {
  const screen = world.windows.front();
  expect(await screen.words(await screen.part(PLAYER))).toContain(song);
  const before = await screen.setting(PLACE);
  await world.time.advance(3_000);
  expect(await screen.setting(PLACE)).not.toBe(before);
});
const MUSIC_PAGES = ["Library", "Playlists", "Web player", "Sources", "Playing", "Audio routing"];
Then("no music page offers similar music or a radio", async (world: World) => {
  const screen = world.windows.front();
  const { hash } = new URL(screen.page.url());
  for (const name of MUSIC_PAGES) {
    await world.windows.goTo(name);
    // Not "at a similar volume", which the loudness levelling promises.
    expect({ page: name, offers: /similar (music|songs?|tracks?|artists?)|\bradio\b/i.exec(await screen.words())?.[0] ?? null }).toEqual({
      page: name,
      offers: null,
    });
  }
  await world.windows.show("studio", hash);
});
