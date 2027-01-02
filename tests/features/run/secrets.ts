/**
 * What of mine is secret, by what a story calls it ("my JWT", "my Tiltify sign-in"). Each area says what its own are, with
 * `secretsAre`, so that a check looks for the thing itself: nobody's files have the words "my JWT" in them.
 */
import type { World } from "./world.js";

/** Everything that is a secret of that name; null when it is no secret of this area's. */
type Finder = (world: World, words: string) => Promise<string[] | null>;
const finders: Finder[] = [];
export const secretsAre = (finder: Finder): void => void finders.push(finder);

/** Words that are no name of a secret are looked for as they stand. */
export async function secretsCalled(world: World, words: string): Promise<string[]> {
  for (const find of finders) {
    const found = await find(world, words);
    if (!found) continue;
    if (found.length === 0 || found.some((one) => one.length < 8)) throw new Error(`There is no "${words}" yet`);
    return found;
  }
  if (/^my /i.test(words)) throw new Error(`Say what "${words}" is, with secretsAre in the steps of its area`);
  return [words];
}
