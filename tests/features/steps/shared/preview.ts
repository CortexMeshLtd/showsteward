/** What the preview on a page shows, however the page draws it. */
import { previewed, saysDrawn, wordsThere } from "../../run/look-previews.js";
import { previews, previewWords } from "../../run/previews.js";
import { plain, says } from "../../run/seeing.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const SOON = 5_000;
/** What it says, for a page whose previews are drawn as the overlay is. */
previewWords.push(async (world, words) => {
  if (previewed(world).length === 0) return false;
  await world.time.sees(
    () => {
      const all = previewed(world).map((one) => one.words);
      if (!all.some((one) => says(one, words))) throw new Error(`The preview doesn't show "${words}". It shows: ${all.map(plain).join(" / ")}`);
    },
    100,
    SOON,
  );
  return true;
});
/** One the page draws itself: "Look closer", or the picture of a whole layout. */
previewWords.push(async (world, words) => {
  if ((await wordsThere(world)) === null) return false;
  await world.time.sees(
    async () => {
      const drawn = (await wordsThere(world)) ?? [];
      if (!drawn.some((one) => saysDrawn(one, words))) throw new Error(`The preview doesn't show "${words}". It shows: ${drawn.map(plain).join(" / ")}`);
    },
    100,
    SOON,
  );
  return true;
});
/** Each row's words are beside each other there: "Top cheerer, Nobody yet". */
at("screen").Then("the preview shows:", async (world: World, { rows }: Under) => {
  const page = world.windows.front();
  for (const { words = "" } of rows) {
    let shown = false;
    for (const shows of [...previews, ...previewWords]) shown ||= await shows(world, words);
    if (!shown) await page.says(words.replaceAll(", ", " · "), await page.preview());
  }
});
