/** The stream in trouble: the figures OBS gives of itself, and the warnings that come of them. */
import { expect } from "vitest";
import { WARNING_CHIP } from "../../../../apps/desktop/src/renderer/status/obs-format.js";
import { at, When } from "../../run/steps.js";
import { isWarnedOfMore } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");

/** Of every thousand frames, how many go wrong now. */
interface Rates {
  Dropped: number;
  "Render lag": number;
  "Encoder lag": number;
}
const rates = new WeakMap<World, Rates>();
/** OBS counts its frames for as long as it runs. */
const counts = (world: World): Rates => {
  const known = rates.get(world);
  if (known) return known;
  const now: Rates = { Dropped: 0, "Render lag": 0, "Encoder lag": 0 };
  rates.set(world, now);
  let on = true;
  world.after(() => (on = false));
  const { stream, stats } = world.obs.it;
  let wasActive = stream.outputActive;
  const tick = (): void => {
    if (!on) return;
    stats.renderTotalFrames += 1_000;
    stats.renderSkippedFrames += now["Render lag"];
    stats.outputTotalFrames += 1_000;
    stats.outputSkippedFrames += now["Encoder lag"];
    // Trouble with one stream is not trouble with the next. Its figures stay as they were until then, as OBS keeps them.
    if (!stream.outputActive) now.Dropped = 0;
    else {
      if (!wasActive) stream.outputTotalFrames = stream.outputSkippedFrames = 0;
      stream.outputTotalFrames += 1_000;
      stream.outputSkippedFrames += now.Dropped;
    }
    wasActive = stream.outputActive;
    world.time.schedule(tick, 1_000);
  };
  tick();
  return now;
};
/** The rates are of the last minute; the others of the last few looks. */
const A_MINUTE_AND_SOME = 66_000;
const A_FEW_LOOKS = 15_000;
const has = async (world: World, what: string, at: string): Promise<void> => {
  if (!world.obs.it.running) await world.obs.opens();
  const figure = Number.parseFloat(at);
  if (what === "Dropped" || what === "Render lag" || what === "Encoder lag") {
    counts(world)[what] = Math.round(figure * 10);
    return world.time.advance(A_MINUTE_AND_SOME);
  }
  if (what === "CPU") world.obs.it.stats.cpuUsage = figure;
  else if (what === "Free disk space") world.obs.it.stats.availableDiskSpace = figure * 1_024;
  else throw new Error(`OBS has no figure "${what}" that a story can set`);
  await world.time.advance(A_FEW_LOOKS);
};
When("OBS has {string} at {string}", has);
const reconnects = async (world: World): Promise<void> => {
  await world.obs.does((obs) => void (obs.stream.outputReconnecting = true));
  // ShowSteward looks every two seconds.
  await world.time.advance(3_000);
};
When("OBS loses the streaming service and tries again", reconnects);
/** What brings each warning, by the chip that says it. */
const TROUBLE: Record<string, (world: World) => Promise<void>> = {
  "Mic muted": (world) => world.obs.does((obs) => obs.setMuted("Mic/Aux", true)),
  "Frames dropping": (world) => has(world, "Dropped", "2%"),
  Reconnecting: reconnects,
  "Render lag": (world) => has(world, "Render lag", "2%"),
  "Encoder lag": (world) => has(world, "Encoder lag", "2%"),
  "CPU high": (world) => has(world, "CPU", "90%"),
  "Disk low": async (world) => {
    // It matters only while I record.
    if (!world.obs.it.record.outputActive) await world.obs.does((obs) => obs.setRecording(true));
    await has(world, "Free disk space", "2.9 GB");
  },
};
export async function troubles(world: World, warning: string): Promise<void> {
  const brings = TROUBLE[warning];
  if (!brings) throw new Error(`Say what brings the warning "${warning}", in steps/obs/warnings.ts`);
  await brings(world);
}

/** Of OBS, by the chip on its panel; and Diagnostics has nothing else against anything. */
Core.Then("I am warned only of {string}", async (world: World, words: string) => {
  await world.time.advance(3_000);
  const { warnings } = await (await world.client()).request("obs.getState", {});
  expect(warnings.map(({ code }) => WARNING_CHIP[code])).toEqual([words]);
  expect(await isWarnedOfMore(world)).toHaveLength(1);
});
