/**
 * Entry script of the music page: what OBS plays as "ShowSteward Music", and the app's own Listen player.
 * scripts/build-page.mjs bundles it into `music.js` beside page/music.html.
 */
import { mountMusicPage } from "./music/mount.js";

/** As in page.ts: put in by the page build script. */
declare const __SHOWSTEWARD_PAGE_BUILD__: string | undefined;

mountMusicPage(document.getElementById("note"), { pageBuild: typeof __SHOWSTEWARD_PAGE_BUILD__ === "string" ? __SHOWSTEWARD_PAGE_BUILD__ : null });
