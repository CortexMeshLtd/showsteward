/**
 * What is heard now, on stream and by me: the music, and whatever else a part adds (an alert's sound, a site in the web player).
 * "viewers can hear …" asks here, whatever it is that they hear.
 */
import type { World } from "./world.js";

export type Listener = "viewers" | "I";
export interface Sound {
  /** A song's title, a sound's name, a site's. */
  name: string;
  /** 0 to 100, as the volumes say it. Nothing at 0 is heard. */
  loud: number;
  /** Where in it, in seconds, for what has a place. */
  position?: number;
}
type Source = (world: World, who: Listener) => Sound[] | Promise<Sound[]>;

const sources: Source[] = [
  (world, who) => {
    const heard = who === "I" ? world.music.iHear() : [world.music.viewersHear()];
    return heard.flatMap(({ song, loud, position }) => (song === null ? [] : [{ name: song, loud: Math.round(loud * 100), position }]));
  },
  (world, who) => [world.sites.heardBy(who) ?? []].flat(),
];
/** What else can be heard. Each part says its own, in steps/<part>. */
export const alsoHeard = (source: Source): void => void sources.push(source);

export async function heardNow(world: World, who: Listener): Promise<Sound[]> {
  const all = await Promise.all(sources.map(async (source) => source(world, who)));
  return all.flat().filter(({ loud }) => loud > 0);
}
