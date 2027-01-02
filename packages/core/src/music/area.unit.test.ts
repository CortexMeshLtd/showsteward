/** Music settings kept by an earlier copy of ShowSteward. */
import { expect, it } from "vitest";
import { musicArea, musicSessionArea } from "./area.js";

const now = (area: { migrations?: readonly { from: number; migrate(data: unknown): unknown }[] }, data: unknown): unknown => area.migrations![0]!.migrate(data);

it("reads a saved radio as carrying on from the library, and keeps the rest", () => {
  // Before it is parsed: a value parse doesn't know becomes the default, which is the library as well, for now.
  expect(now(musicArea, { afterQueue: "radio", streamVolume: 0.37 })).toEqual({ afterQueue: "library", streamVolume: 0.37 });
  expect(musicArea.parse(now(musicArea, { afterQueue: "radio", streamVolume: 0.37 }))).toMatchObject({ afterQueue: "library", streamVolume: 0.37 });
  expect(musicArea.parse(now(musicArea, { afterQueue: "stop" }))).toMatchObject({ afterQueue: "stop" });
});

it("reads a track the radio chose as one from the library", () => {
  const track = { provider: "local", id: "a", source: null, metadata: { title: "Tidewater", artist: "", album: null, durationMs: 1000, artwork: null } };
  const current = { entry: { key: "1", order: 1, track }, origin: "radio", positionSec: 5 };
  expect(musicSessionArea.parse(now(musicSessionArea, { current })).current).toMatchObject({ origin: "library", positionSec: 5 });
});
