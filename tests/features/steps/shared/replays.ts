/** OBS's replay buffer, for any story in which a replay is saved: the recordings that OBS has ready to save. */
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Where OBS puts them, each under a name of its own. */
interface Recordings {
  ending: string;
  codec: string;
  files: string[];
}
export const recordings = new WeakMap<World, Recordings>();
const DAY = "Replay 2026-12-18";
/** Ten seconds of one colour, for the real overlay page: it plays what it is given, or takes it away again. */
const PLAYS = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAK9EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggKn7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDBXQYxMYXZmNjEuNy4xMDBEiYhAw4gAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WISEjrAM3gNlicgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4Q7msoA4JCwgUC6gSSagQJVsIRVuYEBElTDZ0B/c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS43LjEwMHNz2mPAi2PFiEhI6wDN4DZYZ8ilRaOHRU5DT0RFUkSHmExhdmM2MS4xOS4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MTAuMDAwMDAwMDAwAB9DtnVAnOeBAKOugQAAgIJJg0IAA/ACNgA4JBwYQgAAMGAAABO///h+4AAI////+OGH////9AMAAKOTgQPoAIYAQJKcAElAAANgAABUcKOTgQfQAIYAQJKcAErAAANgAABUcKOTgQu4AIYAQJKcAEnAAANgAABUcKOTgQ+gAIYAQJKcAEigAANgAABUcKOTgROIAIYAQJKcAEeAAANgAABUcB9DtnXY54IXcKOTgQAAAIYAQJKcAEbgAANgAABUcKOTgQPoAIYAQJKcAEZAAANgAABUcKOTgQfQAIYAQJKcAEXAAANgAABUcKOTgQu4AIYAQJKcAEVAAANgAABUcBxTu2uRu4+zgQC3iveBAfGCAajwgQM=",
  "base64",
);
const setsUp = async (world: World): Promise<void> => {
  const its: Recordings = { ending: ".mp4", codec: "h264", files: [] };
  recordings.set(world, its);
  const disk = await world.disk();
  for (const [i, name] of [DAY, `${DAY} (2)`, `${DAY} (3)`, `${DAY} (4)`].entries())
    its.files.push(await disk.write(`D:\\Videos\\${name}.mp4`, world.realOverlay.isUsed ? PLAYS : `a recording, number ${i}`));
  let saved = 0;
  Object.defineProperty(world.obs.it.replayBuffer, "nextPath", { get: () => its.files[saved++]!.replace(/\.mp4$/, its.ending) });
  world.options.replayProbeForTests = () => Promise.resolve({ durationMs: 10_000, videoCodec: its.codec });
  // The scenes I speak of have it too.
  for (const line of world.story) {
    const scene = /\bthe scene "([^"]+)"/.exec(line)?.[1];
    if (scene) await world.obs.hasScene(scene);
  }
  // Put in OBS first, as whoever plays replays on stream has it.
  await world.overlay.ready();
};
for (const Does of [Given, When])
  Does("OBS's replay buffer is {switch}", async (world: World, on: boolean) => {
    if (!recordings.has(world)) await setsUp(world);
    await world.obs.does((obs) => void (obs.replayBuffer.active = on));
  });
