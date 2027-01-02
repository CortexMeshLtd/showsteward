/** The animations of mine in a theme's folder, and in the file the theme is sent in. */
import { inThatAnimationFile } from "../../run/animation-files.js";
import { allAnimations, haveAnimation } from "../../run/my-animations.js";
import { alsoInATheme } from "../shared/my-themes.js";
import { alsoInAThemesFile } from "../shared/theme-files.js";

const MINE = "Animations of mine";
alsoInATheme({
  async set(world, { name }, what, is) {
    if (what !== MINE) return false;
    for (let nth = 1; nth <= Number(is); nth++) await haveAnimation(world, `${name} ${nth}`, [{ what: "Folder", is: name }]);
    return true;
  },
  async get(world, { id }, what) {
    if (what !== MINE) return undefined;
    return String((await allAnimations(world)).filter(({ folder }) => folder === id).length);
  },
});
alsoInAThemesFile(async ({ content: { animations = [] } }, what) => {
  if (what !== "Animations") return undefined;
  const files = await Promise.all(animations.map((content, i) => inThatAnimationFile(content, `The theme's animations ${i + 1}`)));
  return files.flatMap(({ documents }) => documents.map(({ name }) => name)).join(", ") || "none";
});
