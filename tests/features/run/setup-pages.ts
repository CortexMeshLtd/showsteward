/**
 * Setup, which opens in the dashboard's window: its pages by the heading each has, and the streamer who is in the middle of it.
 */
import { SETUP_STEP_WORDS, SETUP_STEPS, STEP_FEATURES, type SetupState, type SetupStep } from "../../../packages/protocol/src/index.js";
import type { Client, World } from "./world.js";

interface SetupPage {
  route: string;
  /** null: before the first step. */
  step: SetupStep | null;
}
const page = (route: string, step: SetupStep | null): SetupPage => ({ route: `#setup${route && `/${route}`}`, step });
const PAGES: Readonly<Record<string, SetupPage>> = {
  "Welcome to ShowSteward": page("", null),
  // What it opens on once something has been done.
  "Welcome back": page("", null),
  "Coming from another app or another PC?": page("from", null),
  "What would you like on your stream?": page("features", null),
  "Connect your Twitch channel": page("twitch", "twitch"),
  "Connect OBS": page("obs", "obs"),
  "Add ShowSteward to your scenes": page("obs/scenes", "obs"),
  "the last OBS page": page("obs/check", "obs"),
  "Choose a look": page("theme", "theme"),
  "Choose your alerts": page("alerts", "alerts"),
  "Add some chat commands": page("commands", "commands"),
  "Is your stream family friendly?": page("family", "family"),
  "Where is your music?": page("music", "music"),
  "Choose your music folders": page("music/folders", "music"),
  "Connect Plex": page("music/plex", "music"),
  Donations: page("donations", "donations"),
  // Its heading says how ready I am.
  Finish: page("finish", "finish"),
};
/** By its heading, or by the name its step has at the foot of the page. */
export function setupPageCalled(name: string): SetupPage {
  const step = SETUP_STEPS.find((one) => SETUP_STEP_WORDS[one] === name);
  const found = PAGES[name] ?? (step && Object.values(PAGES).find((one) => one.step === step));
  if (!found) throw new Error(`Say which page of setup "${name}" is, in run/setup-pages.ts. There are: ${Object.keys(PAGES).join(" · ")}`);
  return found;
}
export const isSetupPage = (name: string): boolean => name in PAGES;

/** A story about setup is of somebody who has begun it: ShowSteward opens on it, and its menu is as short as a new one's. */
export const isAboutSetup = ({ story }: World): boolean =>
  story.some((line) => /\bsetup\b(?! line)|"Welcome back"|the Finish page|its window opens/i.test(line));
const begun = new WeakSet<World>();
/** Once: when ShowSteward starts again, setup is as it was left. */
export async function beginsSetup(world: World, client: Client): Promise<void> {
  if (begun.has(world)) return;
  begun.add(world);
  if (!world.isNew && isAboutSetup(world)) await client.request("setup.setStatus", { status: "open" });
}

export const setupState = async (world: World): Promise<SetupState> => {
  await world.time.settle();
  return (await world.client()).request("setup.get", {});
};
/** I go to a page of it. One that is only there with something in my menu has it there: that was chosen on the page before. */
export async function goInSetup(world: World, name: string): Promise<void> {
  const { route, step } = setupPageCalled(name);
  const feature = step && STEP_FEATURES[step];
  if (feature && (await setupState(world)).leftOut?.includes(step)) await (await world.client()).request("features.set", { show: [feature], hide: [] });
  await world.windows.show("dashboard", route);
}
