/** Plex, for a story about something else too: connected or not, my server there and its libraries, and what goes away. */
import { expect } from "vitest";
import { labelOf } from "../../run/my-folders.js";
import { RUNS_OUT, type LibraryWanted } from "../../run/plex-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const isConnected = (connected: boolean) => async (world: World) => {
  await world.time.settle();
  expect(await world.plex.isConnected()).toBe(connected);
};
Given("Plex isn't connected", isConnected(false));
Then("Plex isn't connected", isConnected(false));
Given("Plex is connected", ({ plex }: World) => plex.connect());
Then("Plex is connected", isConnected(true));

When("I approve ShowSteward on Plex", ({ plex }: World) => plex.approve());

/** Plex's own website, which has the sign-in. My server is another thing. */
const website = (is: "answers" | "away" | "silent") => async (world: World) => void ((await world.plex.fake()).website = is);
When("Plex can't be reached", website("away"));
When("Plex doesn't answer", website("silent"));
When("Plex answers again", website("answers"));

When("the next code from Plex is {string}", ({ plex }: World, code: string) => plex.nextCode(code));
When(RUNS_OUT, ({ plex }: World) => plex.codeRunsOut());

// ------------------------------------------------------------ my servers

Given("only {string} of my Plex server {string} is in use", (world: World, library: string, name: string) =>
  world.plex.has(name, [
    { name: library, songs: 3, label: "stream" },
    { name: "Picks for stream", songs: 2 },
  ]),
);

const servers = (name: string, { rows }: Under): LibraryWanted[] => {
  for (const heading of Object.keys(rows[0] ?? {}))
    if (!["library", "songs", "artists", "albums", "label", "read"].includes(heading))
      throw new Error(`"my Plex server … has the libraries:" knows no "${heading}" yet`);
  return rows.map(({ library = "", songs = "0", artists, albums, label }) => ({
    name: library,
    // How many, or their names.
    ...(/^\d*$/.test(songs) ? { songs: Number(songs) } : { named: songs.split(", ") }),
    ...(albums ? { albums: Number(albums) } : {}),
    ...(artists ? { artists: Number(artists) } : {}),
    ...(label ? { label: labelOf(label) } : {}),
  }));
};
Given("my Plex server {string} has the libraries:", async (world: World, name: string, under: Under) => {
  const { rows } = under;
  const libraries = servers(name, under);
  if (!rows[0] || !("read" in rows[0])) {
    // In use from here on, unless the story is about connecting it.
    await world.plex.has(name, libraries, { connecting: !world.plex.isConnectedLater });
    return;
  }
  // How far each has been read. The one that is still being read is the server's first: it reads them in the server's order, all of
  // them, and what it had read already would have been looked at just now. So it is put in use only then.
  const readTo = (name: string): string => rows.find(({ library }) => library === name)?.read ?? "";
  const half = rows.find(({ read = "" }) => read.endsWith(" of them so far"));
  const ago = rows.map(({ read = "" }) => /^(\d+) minutes ago$/.exec(read)?.[1]).find(Boolean);
  await world.plex.has(
    name,
    libraries
      .map(({ label = "stream", ...one }) => (readTo(one.name).endsWith(" ago") ? { ...one, label } : one))
      .sort((a, b) => Number(b.name === half?.library) - Number(a.name === half?.library)),
  );
  if (ago) await world.time.advance(Number(ago) * 60_000);
  if (half) await world.plex.readsOnly(half.library!, Number.parseInt(half.read!, 10), half.label ? labelOf(half.label) : undefined);
});
/** The same as "Remove this server" does, once I have said yes. */
When("I remove/removed the Plex server {string}", async (world: World, name: string) => {
  expect((await world.plex.state()).server?.name).toBe(name);
  await world.does((client) => client.request("plex.removeServer", {}));
});
Then("nothing is deleted from Plex", async (world: World) => {
  await world.time.advance(5_000);
  expect((await world.plex.changes()).filter((one) => one.startsWith("DELETE "))).toEqual([]);
});
Then("I am still signed in to Plex", isConnected(true));

When("my Plex server {string} goes/went offline", ({ plex }: World, name: string) => plex.goesOffline(name));
Given("my Plex server {string} is offline", ({ plex }: World, name: string) => plex.goesOffline(name));
When("my Plex server {string} comes back", ({ plex }: World, name: string) => plex.comesBack(name));
