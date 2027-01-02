/** Albums played whole, and songs put at the front of the queue. */
import { at, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

export async function albumsCalled(world: World, name: string): Promise<string[]> {
  const { albums } = await (await world.client()).request("musicLibrary.albums", { query: name });
  return albums.filter(({ title }) => title === name).map(({ id }) => id);
}
export async function albumCalled(world: World, name: string): Promise<string> {
  const [id, another] = await albumsCalled(world, name);
  if (id === undefined || another !== undefined) throw new Error(`There ${id === undefined ? "is no" : "is more than one"} album "${name}"`);
  return id;
}
async function playAlbum(world: World, name: string, from?: string): Promise<void> {
  await world.music.ready();
  const id = await albumCalled(world, name);
  const startAt = from === undefined ? undefined : await world.music.key(from);
  await world.does((client) => client.request("music.play", { selection: { kind: "album", id }, startAt }));
}
When("I play the album {string}", (world: World, name: string) => playAlbum(world, name));
/** Pressing a song on the album's page. */
When("I play the album {string} from {string}", playAlbum);

const next = async (world: World, songs: string[]): Promise<void> => {
  const tracks: Awaited<ReturnType<typeof world.music.key>>[] = [];
  for (const song of songs) tracks.push(await world.music.key(song));
  await world.does((client) => client.request("music.queueAdd", { selection: { kind: "tracks", tracks }, next: true }));
};
Core.When("I put {string} up next", (world: World, song: string) => next(world, [song]));
Core.When("I put {string} up next after it", async (world: World, song: string) => {
  // "Add to queue": behind what I put there just now.
  const track = await world.music.key(song);
  await world.does((client) => client.request("music.queueAdd", { selection: { kind: "tracks", tracks: [track] } }));
});
