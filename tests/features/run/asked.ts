/**
 * What a page asks ShowSteward to do, in a person's words: "ShowSteward is asked to "Save the stream info", with:". Each part says what is asked
 * for it, and how what goes with it is read.
 */
import type { World } from "./world.js";

type Said = Record<string, string | undefined>;
interface Thing {
  method: string;
  /** Which of those asked by the same name it is, where one name does more than one thing. */
  is: (params: never) => boolean;
  with: (params: never, world: World) => Said | Promise<Said>;
}
const things = new Map<string, Thing>();
export function canBeAsked<T>(
  words: string,
  method: string,
  { with: said = () => ({}), is = () => true }: { with?: (params: T, world: World) => Said | Promise<Said>; is?: (params: T) => boolean } = {},
): void {
  if (things.has(words)) throw new Error(`What is asked with "${words}" has code twice`);
  things.set(words, { method, is, with: said });
}

/** All that went with it, each time it was asked since I did something. */
export async function whatWasAsked(world: World, words: string): Promise<Said[]> {
  const thing = things.get(words);
  if (!thing) throw new Error(`Say what "${words}" asks, in steps/<part> (canBeAsked, run/asked.ts). There are: ${[...things.keys()].join(" · ")}`);
  const asked = world.windows.asks.filter(({ method, params }) => method === thing.method && thing.is(params as never));
  return Promise.all(asked.map(async ({ params }) => thing.with(params as never, world)));
}
