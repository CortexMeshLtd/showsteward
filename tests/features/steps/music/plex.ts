/** Plex: my server there, its libraries, the sign-in, and what it is told of what I play. The made-up one is in run/plex-world.ts. */
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button } from "../../run/by-name.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import type { Pressed } from "../shared/decks.js";
import { putOn } from "../shared/music.js";
import { haveSongs, inThePlaylist } from "./songs.js";

const Page = at("screen");

alsoTold(async ({ plex }) => {
  const { account, problem } = await plex.state();
  return [problem, account.status === "needs-sign-in" ? account.reason : null];
});

button("Connect Plex", async (world) => (await world.client()).request("plex.signIn", {}));
button("Stop signing in", async (world) => (await world.client()).request("plex.cancelSignIn", {}));
button("Sync now", async (world) => (await world.client()).request("plex.sync", {}));
for (const server of ["Attic", "Shed NAS"]) button(`Use ${server}`, (world) => world.plex.use(server));
aSwitch(
  "Tell Plex what you played",
  async (client) => (await client.request("plex.get", {})).tellPlex,
  (client, tellPlex) => client.request("plex.setOptions", { tellPlex }),
);

// ------------------------------------------------------------ the sign-in

When("I connect/connected Plex", ({ plex }: World) => plex.connect());
When("I disconnect/disconnected Plex", async (world: World) => {
  await world.does((client) => client.request("plex.signOut", {}));
  // The library gathers what changes in it, and tells the player within 0.4 seconds.
  await world.moment();
});
When("I connect Plex with another account", async ({ plex }: World) => {
  (await plex.fake()).account = { id: 7, username: "rookwoodtv" };
  await plex.signIn();
});
When("Plex ends/ended my sign-in", ({ plex }: World) => plex.endsSignIn());
Then("Plex has renewed my sign-in {int} time(s)", async (world: World, times: number) => {
  await world.time.settle();
  expect((await world.plex.fake()).renewed).toBe(times);
});
Then("I have no Plex server until I pick one", async (world: World) => {
  expect(await world.plex.state()).toMatchObject({ server: null, libraries: [], servers: [{ name: "Attic" }] });
  await world.does(() => world.plex.use("Attic"));
  expect((await world.plex.state()).server?.name).toBe("Attic");
});

Page.Then("the page has a code of {int} groups of {int} characters, to compare with Plex's", async (world: World, groups: number, characters: number) => {
  const code = (await world.plex.fake()).code!;
  const inGroups = code.match(new RegExp(`.{1,${characters}}`, "g"))!;
  expect(inGroups.map(({ length }) => length)).toEqual(Array(groups).fill(characters));
  await world.windows.front().says(inGroups.join(" "));
});
Page.When("I add these Plex libraries:", async (world: World, { rows }: Under) => {
  const page = world.windows.front();
  for (const { library, tracks } of (await world.plex.state()).libraries.map(({ name, tracks }) => ({ library: name, tracks }))) {
    // Ticked to begin with, and called by its name and how many songs it has.
    const row = rows.find((one) => one.library === library);
    if (row) await page.set(`Label for ${library}`, row.label!);
    else await page.turn(`${library} ${tracks} tracks`, false);
  }
  await page.press(`Add ${rows.length} libraries`);
});

// ------------------------------------------------------------ my servers

Given("my Plex server {string} went offline when {int} songs had been read", async ({ plex }: World, name: string, songs: number) => {
  const { libraries } = await plex.state();
  await plex.readsOnly(libraries.find(({ included }) => included)!.name, songs);
  await plex.goesOffline(name);
});
When("my Plex server {string} can only be reached through Plex's own servers", async (world: World, name: string) => {
  await (await world.plex.known(name))!.moveTo("relay");
  // It asks the server every minute whether it is there, and Plex's website where it is when it isn't.
  await world.time.sees(async () => expect((await world.plex.state()).server?.route).toBe("relay"), 1_000, 90_000);
});

// ------------------------------------------------------------ its libraries

When("I turn/turned {switch} the Plex library {string}", (world: World, on: boolean, name: string) => world.plex.turn(name, on));
When("the song {string} is added to {string} on {string}", async (world: World, song: string, library: string, server: string) =>
  world.plex.adds(server, library, song),
);
Then("no song is in my library twice", async (world: World) => {
  const client = await world.client();
  const titles: string[] = [];
  for (let total = 1; titles.length < total;) {
    const page = await client.request("musicLibrary.songs", { offset: titles.length, limit: 200 });
    ({ total } = page);
    titles.push(...page.tracks.map(({ title }) => title));
  }
  expect(titles.filter((title, i) => titles.indexOf(title) !== i)).toEqual([]);
});
When("{string} stops sharing {string}", async (world: World, server: string, library: string) => {
  await world.plex.shares(server, library, false);
  // It reads the libraries every half hour, and then sees that this one isn't there.
  await world.time.sees(
    async () => expect((await world.plex.state()).libraries.find(({ name }) => name === library)?.sync.state).toBe("stopped"),
    60_000,
    31 * 60_000,
  );
});
When("{string} shares {string} again", (world: World, server: string, library: string) => world.plex.shares(server, library, true));
Then("{string} stays on my list, with {string}", async (world: World, library: string, why: string) =>
  expect((await world.plex.state()).libraries).toContainEqual(
    expect.objectContaining({ name: library, included: true, sync: expect.objectContaining({ why }) as unknown }),
  ),
);
Page.Then("each library has its label and its switch", async (world: World) => {
  const page = world.windows.front();
  for (const { name, included, label } of (await world.plex.state()).libraries) {
    await page.is(`Include ${name}`, included ? "on" : "off");
    await page.says(included ? MUSIC_LABEL_WORDS[label] : "Not included", await page.thing(name));
  }
});

// ------------------------------------------------------------ songs from there

Given("{string} from it is a favourite of mine", async (world: World, song: string) => {
  const track = await world.music.track(song);
  expect(track?.provider).toBe("plex");
  await (await world.client()).request("musicLibrary.setFavourite", { tracks: [{ provider: track!.provider, id: track!.id }], on: true });
});
Given("{string} from Plex is playing", async (world: World, song: string) => {
  await world.plex.have([{ title: song }]);
  await putOn(world, song);
});
Then("I can't play {string}, as {string}", async (world: World, song: string, why: string) => {
  const track = await world.music.track(song);
  expect({ available: track?.available, why: track?.why }).toEqual({ available: false, why });
  // Nor when I ask for it all the same.
  await world.does((client) => client.request("music.play", { selection: { kind: "tracks", tracks: [{ provider: track!.provider, id: track!.id }] } }));
  expect((await world.music.state()).status).not.toBe("playing");
});
Then("Plex counts {int} play(s) of {string}", async (world: World, plays: number, song: string) => {
  // ShowSteward gives the server three seconds to count it by itself.
  await world.time.advance(5_000);
  expect((await world.plex.song(song)).viewCount).toBe(plays);
});

/** Slow, as a server away from home is: ShowSteward asks it about a song before it plays. */
When("I press {string} on {deck}, and again before Plex has answered", async (world: World, name: string, it: Pressed) => {
  const server = await world.plex.server();
  let answers = (): void => undefined;
  server.tellsOfTrack = new Promise((resolve) => (answers = resolve));
  const first = it(world.decks).press(name);
  await world.time.sees(async () => expect((await world.music.state()).status).toBe("loading"));
  // It is answered at once, and doesn't wait for the first: no press holds up another.
  await it(world.decks).press(name);
  server.tellsOfTrack = null;
  answers();
  await first;
});

// ------------------------------------------------------------ songs Plex converts

Given("{string} from Plex has to be converted as it plays", ({ plex }: World, song: string) => plex.have([{ title: song, converted: true }]));
Given("only its first minute has been converted", ({ plex }: World) => plex.converts(60_000));
When("the rest has been converted", async (world: World) => {
  await world.plex.converts(null);
  // A page says where it is once a second.
  await world.time.advance(1_500);
});
Then("it never stops to wait for the rest", async (world: World) => {
  const before = world.music.me.hears();
  await world.time.advance(10_000);
  const now = world.music.me.hears();
  expect({ song: now.song, on: Math.round(now.position - before.position) }).toEqual({ song: before.song, on: 10 });
});
Given("I can hear {string} from {place}", async (world: World, song: string, seconds: number) => {
  // OBS is set up, and closed.
  await world.music.inEveryScene();
  await world.obs.closes();
  await putOn(world, song);
  // Played as far as that: nothing can skip in it yet.
  await world.time.advance((seconds - world.music.me.hears().position) * 1_000);
  // ShowSteward looks for a closed OBS less and less often. It has just looked, so that OBS is found as soon as it opens.
  await (await world.client()).request("obs.retry", {});
  await world.time.settle();
});

// ------------------------------------------------------------ playlists there

Given("I have the playlist {string} on Plex", ({ plex }: World, name: string) => plex.playlist(name, []));
Given("I have the playlist {string} on Plex, with:", async (world: World, name: string, { rows }: Under) => {
  await haveSongs(world, rows);
  await world.plex.playlist(
    name,
    rows.map(({ song = "" }) => song),
  );
});
When("I add {string} to the playlist {string} on Plex", async (world: World, song: string, name: string) => {
  const [id, track] = [await world.music.playlistCalled(name), await world.music.key(song)];
  await world.does((client) => client.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: [track] } }));
});
Then("the playlist {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  const left = world.plex.left.get(name);
  if (!left) throw new Error(`The story hasn't made the playlist "${name}" on Plex`);
  expect((await inThePlaylist(world, name)).map(({ title }) => title)).toEqual(left);
  expect(await world.plex.inPlaylist(name)).toEqual(left);
});
Then("nothing is sent to Plex", async (world: World) => {
  // What is sent there goes within a few seconds.
  await world.time.advance(5_000);
  expect(await world.plex.changes()).toEqual([]);
});
const STARTS = "Evenings";
Given("I chose a playlist on my Plex server to start with my stream", async (world: World) => {
  await world.music.ready();
  await world.plex.have([{ title: "Glasshouse" }, { title: "Tidewater" }]);
  await world.plex.playlist(STARTS, ["Glasshouse", "Tidewater"]);
  const startPlaylist = await world.music.playlistCalled(STARTS);
  await (await world.client()).request("music.setSettings", { startWithStream: true, startPlaylist, startShuffled: false });
});
Given("that playlist has been deleted on Plex", async (world: World) => {
  await world.plex.deletes(STARTS);
  await world.time.sees(async () =>
    expect((await (await world.client()).request("music.getPlaylists", {})).playlists.map(({ name }) => name)).not.toContain(STARTS),
  );
});
