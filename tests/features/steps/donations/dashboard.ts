/** The dashboard's cards about what has stopped, and what there is to carry on with meanwhile. */
import type { Decks } from "../../run/decks.js";
import { button } from "../../run/by-name.js";
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const DECKS: Record<string, (decks: Decks) => { connected: () => Promise<unknown> }> = {
  phone: ({ phone }) => phone,
  "Stream Deck": ({ streamDeck }) => streamDeck,
  Loupedeck: ({ loupedeck }) => loupedeck,
};
Given("my {string} is connected as a deck", async (world: World, name: string) => {
  const deck = DECKS[name];
  if (!deck) throw new Error(`I have no deck "${name}". There are: ${Object.keys(DECKS).join(" · ")}`);
  await deck(world.decks).connected();
});

const songs = (count: number) => Array.from({ length: count }, (_, i) => ({ title: `Song ${i + 1}` }));
Given("my library has {int} songs in folders of my own", async (world: World, count: number) => void (await world.music.have(songs(count))));
Given("my library has {int} songs from {string}", (world: World, count: number, server: string) =>
  world.plex.beforeItWent(() => world.plex.has(server, [{ name: "Music", songs: count, label: "stream" }])),
);

button("Retry", async (world) => (await world.client()).request("plex.retry", {}));
