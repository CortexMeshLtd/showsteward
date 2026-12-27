/**
 * Entry script of the overlay page that OBS loads (page/index.html). Bundle this file into
 * `player.js` beside index.html and player.css; see the README.
 */
import { mountPlayer } from "./mount.js";

/**
 * The page's build id, put in by the page build script (scripts/build-page.mjs), which writes the
 * same id to page-build.json for the Core. Not defined outside that bundle: then the page never
 * reloads itself for a new build.
 */
declare const __SHOWSTEWARD_PAGE_BUILD__: string | undefined;
const pageBuild = typeof __SHOWSTEWARD_PAGE_BUILD__ === "string" ? __SHOWSTEWARD_PAGE_BUILD__ : null;

const root = document.getElementById("player");
if (root) mountPlayer(root, { pageBuild });
