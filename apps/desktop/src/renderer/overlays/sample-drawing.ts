/** What draws a theme in the window (@showsteward/player), loaded when there is a theme to show (overlay-preview.tsx). */
import { builtInLibrary, cardPicture, type SampleNow } from "@showsteward/player";
export { chatSampleNow, drawSample, lookNow, type Sample, type SampleLine, type SampleNow } from "@showsteward/player";

/** What the card of a built-in animation says with its samples. Null: it has none that a theme draws. */
export function alertPictureNow(animation: string): SampleNow | null {
  const doc = builtInLibrary().get(animation);
  return doc ? cardPicture(doc) : null;
}
