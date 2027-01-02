/**
 * What the dashboard says to me above its panels, where there is no page: put together and worded by the page's own code
 * (apps/desktop/src/renderer). A part adds what else is shown there.
 */
import { adWarning } from "../../../apps/desktop/src/renderer/dashboard/stream-stats-format.js";
import { foldRows, moreWords, type StripTone } from "../../../apps/desktop/src/renderer/status/stream-warnings.js";
import { allWarnings } from "../../../apps/desktop/src/renderer/warnings/all-warnings.js";
import { adsPlayingLook } from "../../../apps/desktop/src/renderer/warnings/warnings-format.js";
import type { World } from "./world.js";

type Words = (world: World) => Promise<(string | null | undefined)[]>;

/** The strip under the top bar (status/warnings-strip.tsx): two rows, and the titles of the rest. */
const strip: Words = async (world) => {
  const client = await world.client();
  const now = world.time.now();
  const [obs, own, layouts, routing, music, stats] = await Promise.all([
    client.request("obs.getState", {}),
    client.request("warnings.get", {}),
    client.request("overlayLayouts.get", {}),
    client.request("music.getRouting", {}),
    client.request("music.get", {}),
    client.request("streamStats.get", {}),
  ]);
  const { ads, cleared, settings } = own;
  const row = (tone: StripTone, look: { title: string; text?: string } | null) => (look ? [{ tone, title: look.title, text: look.text ?? "" }] : []);
  const { shown, folded } = foldRows([
    ...allWarnings({ obs, dismissed: new Set(), own, layouts, routing, music }),
    ...row("good", cleared),
    ...row("info", adsPlayingLook(ads.playing, now)),
    ...row("warn", ads.problem),
    ...row("warn", ads.stuck),
    ...row("info", adWarning(stats, await world.isLive(), now, settings.ads.tellBefore)),
  ]);
  return [...shown.flatMap(({ title, text }) => [title, text]), folded.length > 0 ? moreWords(folded.map(({ title }) => title)) : null];
};
/** The notice over my chat, about the bot account. */
const chat: Words = async (world) => {
  const { notice, reason } = await (await world.client()).request("chat.getState", {});
  return [notice, reason];
};

const said: Words[] = [strip, chat];
export const alsoOnDashboard = (words: Words): void => void said.push(words);
export const onDashboard = async (world: World): Promise<string[]> =>
  (await Promise.all(said.map((words) => words(world)))).flat().flatMap((one) => (one ? [one] : []));
