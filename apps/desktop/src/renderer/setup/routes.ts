/**
 * The setup wizard's pages (mock-ups W-01 to W-29), as `#setup/<page>` in the dashboard window, and the
 * order Back and Continue go through them. `#setup` on its own is W-01, or W-18 when setup was begun.
 */
import type { SetupMusicChoice, SetupStep } from "@showsteward/protocol";

export const SETUP_PAGES = [
  "from", // W-19; W-20 to W-25 are #setup/firebot and #setup/v1 (../settings-import)
  "features", // W-29
  "twitch", // W-02, W-03
  "obs", // W-04, W-05
  "obs/scenes", // W-06
  "obs/check", // W-07
  "theme", // W-08
  "alerts", // W-09
  "commands", // W-10
  "family", // W-26
  "music", // W-11
  "music/folders", // W-12
  "music/plex", // W-13
  "donations", // W-15
  "finish", // W-16
] as const;
export type SetupPage = (typeof SETUP_PAGES)[number];

const isPage = (value: string): value is SetupPage => (SETUP_PAGES as readonly string[]).includes(value);

/** The page a hash names; "start" for #setup and anything unknown under it; null outside setup. */
export function setupPage(hash: string): SetupPage | "start" | null {
  if (hash !== "#setup" && !hash.startsWith("#setup/")) return null;
  const page = hash.slice("#setup/".length);
  return isPage(page) ? page : "start";
}

export const setupHash = (page: SetupPage | "start"): string => (page === "start" ? "#setup" : `#setup/${page}`);

/** The step a page belongs to; null for "Coming from another app?" and what would you like, which are before step 1. */
export const stepOf = (page: SetupPage): SetupStep | null => (page === "from" || page === "features" ? null : (page.split("/")[0] as SetupStep));

const isIn = (page: SetupPage, leftOut: readonly SetupStep[]): boolean => !leftOut.some((step) => step === stepOf(page));

/** The pages in order for this streamer: W-12 and W-13 only for the music they ticked, and no step that is left out (decision 85). */
const pagesFor = (music: readonly SetupMusicChoice[], leftOut: readonly SetupStep[]): SetupPage[] =>
  SETUP_PAGES.filter((p) => isIn(p, leftOut) && (p === "music/folders" ? music.includes("folders") : p === "music/plex" ? music.includes("plex") : true));

/** Where Continue goes. Null after the last page. */
export function pageAfter(page: SetupPage, music: readonly SetupMusicChoice[], leftOut: readonly SetupStep[] = []): SetupPage | null {
  const at = SETUP_PAGES.indexOf(page);
  return pagesFor(music, leftOut).find((p) => SETUP_PAGES.indexOf(p) > at) ?? null;
}

/** Where Back goes: "start" (W-01) before the first page. */
export function pageBefore(page: SetupPage, music: readonly SetupMusicChoice[], leftOut: readonly SetupStep[] = []): SetupPage | "start" {
  const at = SETUP_PAGES.indexOf(page);
  return pagesFor(music, leftOut).findLast((p) => SETUP_PAGES.indexOf(p) < at) ?? "start";
}

/** Where Skip goes, and Continue from a step's last page: the next step's first page. Null after Finish. */
export function pageAfterStep(step: SetupStep, leftOut: readonly SetupStep[] = []): SetupPage | null {
  const last = SETUP_PAGES.findLastIndex((p) => stepOf(p) === step);
  return SETUP_PAGES.slice(last + 1).find((p) => isIn(p, leftOut)) ?? null;
}
