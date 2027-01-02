/** "the preview shows …" where what it shows is no words: a colour, a font, a picture. Each part adds what it can look for. */
import type { World } from "./world.js";

/** False: these words are not about anything it knows. An error: they are, and the preview shows something else. */
export const previews: ((world: World, words: string) => Promise<boolean>)[] = [];
/** Those that take any words there are: asked once none of the others knows these. */
export const previewWords: typeof previews = [];
