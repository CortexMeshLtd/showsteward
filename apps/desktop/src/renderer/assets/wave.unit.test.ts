import { expect, it } from "vitest";
import { assetFamily } from "./font-face.js";
import { envelopeOf, peaksBetween } from "./wave.js";

it("keeps one peak per 5 ms and gives the peaks of any part of the file", () => {
  // 100 ms at 1000 samples a second: quiet, then loud from 50 ms.
  const samples = Array.from({ length: 100 }, (_, i) => (i < 50 ? 0.1 : -0.8));
  const envelope = envelopeOf([samples], 1000);
  expect(envelope.length).toBe(20);
  expect(peaksBetween(envelope, 0, 100, 2).map((p) => Math.round(p * 10) / 10)).toEqual([0.1, 0.8]);
  expect(peaksBetween(envelope, 50, 100, 1).map((p) => Math.round(p * 10) / 10)).toEqual([0.8]);
});

it("names a font file's family after the file", () => {
  expect(["BlockyCraft.ttf", "Pixel & Co (v2).woff2", "★.otf"].map(assetFamily)).toEqual(["BlockyCraft", "Pixel Co v2", "My font"]);
});
