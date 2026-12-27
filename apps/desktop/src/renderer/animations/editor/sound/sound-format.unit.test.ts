import { describe, expect, it } from "vitest";
import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument, type SoundLayer } from "@showsteward/protocol";
import { createEditorStore } from "../editor-store.js";
import { addSound, changeSound, currentSound, setFade, setStart, setTrim } from "./sound-commands.js";
import {
  envelopeOf,
  faded,
  hearDocument,
  parseSeconds,
  peaksBetween,
  secondsWords,
  soundLine,
  soundPlace,
  soundRowWords,
  soundSpan,
  startChoice,
  trimmed,
} from "./sound-format.js";

function makeDoc(layers: unknown[] = [], markers: unknown[] = []): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "test",
    name: "Test",
    stage: { width: 1920, height: 1080 },
    durationMs: 6000,
    markers,
    layers,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}
const chime = (extra: Record<string, unknown> = {}) => ({ type: "sound", id: "chime", name: "Soft chime", asset: "soft-chime.ogg", ...extra });
const text = { type: "text", id: "name", name: "Name", x: 960, y: 540, width: 600, height: 120, text: "Hi" };
const soundOf = (doc: AnimationDocument, id = "chime"): SoundLayer => currentSound(doc, id)!;
const valid = (doc: AnimationDocument): void => {
  const checked = parseAnimationDocument(doc);
  expect(checked.ok ? null : checked.error).toBeNull();
};

describe("trim and fades (S-A09 Trim, Fade in, Fade out)", () => {
  it("keeps the trim inside the file, leaves the end open at the file's end, and fits the fades", () => {
    const layer = soundOf(makeDoc([chime({ fadeInMs: 400, fadeOutMs: 0 })]));
    expect(soundSpan(layer, 1300)).toEqual({ start: 0, end: 1300, plays: 1300, file: 1300 });
    expect(trimmed(layer, 80, 1070, 1300)).toEqual({ trimStartMs: 80, trimEndMs: 1070, fadeInMs: 400, fadeOutMs: 0 });
    expect(trimmed(layer, -50, 5000, 1300).trimEndMs).toBeNull();
    // Handles cannot cross: at least 50 ms stays, and the fade shrinks to what is left.
    expect(trimmed(layer, 1000, 900, 1300)).toEqual({ trimStartMs: 1000, trimEndMs: 1050, fadeInMs: 50, fadeOutMs: 0 });
  });

  it("writes the end down for a fade out, so the fade lands where the file ends", () => {
    const layer = soundOf(makeDoc([chime()]));
    expect(faded(layer, "out", 300, 1300)).toMatchObject({ fadeOutMs: 300, trimEndMs: 1300 });
    expect(faded(layer, "in", 99_999, 1300).fadeInMs).toBe(1300);
    expect(trimmed({ ...layer, fadeOutMs: 300 }, 0, 1300, 1300).trimEndMs).toBe(1300);
  });
});

describe("where it plays and Hear it", () => {
  it("starts at its marker, and the animation's end cuts it off", () => {
    const doc = makeDoc([chime({ start: 0, startMarker: "hit", trimStartMs: 1000 })], [{ name: "hit", t: 5000 }]);
    const place = soundPlace(doc, soundOf(doc), 4000);
    expect(place).toEqual({ start: 5000, length: 1000, plays: 3000, cut: 2000 });
  });

  it("hears the sound alone, from the start, for as long as the stream hears it, and as a valid animation", () => {
    const doc = makeDoc([text, chime({ start: 300, startMarker: "hit", trimStartMs: 80, trimEndMs: 1070, fadeOutMs: 200 })], [{ name: "hit", t: 300 }]);
    const heard = hearDocument(doc, soundOf(doc), 1300);
    expect(heard.durationMs).toBe(990);
    expect(heard.markers).toEqual([]);
    expect(heard.layers).toEqual([expect.objectContaining({ type: "sound", start: 0, startMarker: null, trimStartMs: 80, fadeOutMs: 200 })]);
    valid(heard);
    // An open end in a longer animation: the player fades out where the animation cuts it, after the file has ended.
    const open = makeDoc([chime({ fadeOutMs: 200 })]);
    expect((hearDocument(open, soundOf(open), 1300).layers[0] as SoundLayer).fadeOutMs).toBe(0);
  });
});

describe("commands (through the editor store, so they can be undone)", () => {
  it("adds a sound at the back and selects it, changes its file with a fresh trim, and trims and fades in one step each", () => {
    const store = createEditorStore(makeDoc([text]));
    store.run(addSound({ id: "whoosh.ogg", name: "Whoosh" }));
    const added = store.getState().doc.layers.at(-1)!;
    expect(added).toMatchObject({ type: "sound", asset: "whoosh.ogg", name: "Whoosh" });
    expect(store.getState().selection).toEqual([added.id]);

    store.run(setTrim(added.id, 100, 500, 700));
    store.run(setTrim(added.id, 120, 500, 700));
    store.run(setFade(added.id, "out", 100, 700));
    expect(soundOf(store.getState().doc, added.id)).toMatchObject({ trimStartMs: 120, trimEndMs: 500, fadeOutMs: 100 });
    store.undo();
    store.undo();
    expect(soundOf(store.getState().doc, added.id)).toMatchObject({ trimStartMs: 0, trimEndMs: null });

    store.run(setTrim(added.id, 100, 500, 700));
    store.run(changeSound(added.id, { id: "soft-chime.ogg", name: "Soft chime" }));
    expect(soundOf(store.getState().doc, added.id)).toMatchObject({ asset: "soft-chime.ogg", name: "Soft chime", trimStartMs: 0, trimEndMs: null });
    store.run(setFade(added.id, "out", 100, 2923));
    store.run(changeSound(added.id, { id: "airhorn.ogg", name: "Airhorn", durationMs: 833 }));
    expect(soundOf(store.getState().doc, added.id)).toMatchObject({ trimStartMs: 0, trimEndMs: 833, fadeOutMs: 100 });
    valid(store.getState().doc);
  });

  it("starts with the animation, at a marker or at a chosen time, letting go of an end that would come first", () => {
    const store = createEditorStore(makeDoc([chime({ start: 0, end: 800 })], [{ name: "hit", t: 300 }]));
    const doc = () => store.getState().doc;
    expect(startChoice(doc(), soundOf(doc()))).toEqual({ kind: "animation" });
    store.run(setStart("chime", { kind: "marker", name: "hit" }));
    expect(soundOf(doc())).toMatchObject({ start: 300, startMarker: "hit", end: 800 });
    store.run(setStart("chime", { kind: "time", ms: 2500 }));
    expect(soundOf(doc())).toMatchObject({ start: 2500, startMarker: null });
    expect(soundOf(doc()).end).toBeUndefined();
    expect(startChoice(doc(), soundOf(doc()))).toEqual({ kind: "time", ms: 2500 });
    expect(store.run(setStart("chime", { kind: "marker", name: "gone" }))).toBe(false);
    valid(doc());
  });
});

describe("words and the waveform", () => {
  it("reads typed times and says what the screen says", () => {
    expect([parseSeconds("0.5"), parseSeconds("0,25 s"), parseSeconds(".5"), parseSeconds("300 ms"), parseSeconds("abc"), parseSeconds("")]).toEqual([
      500,
      250,
      500,
      300,
      null,
      null,
    ]);
    expect([secondsWords(100), secondsWords(250)]).toEqual(["0.1 s", "0.25 s"]);
    expect(soundLine({ origin: "built-in", durationMs: 1300 })).toBe("Built-in · 1.3 s");
    expect(soundLine({ origin: "mine", durationMs: null })).toBe("Mine");
  });

  it("UX-083: each row of Sounds in this animation says when it starts, how long it is heard and how loud", () => {
    const doc = makeDoc(
      [chime({ volume: 0.8 }), chime({ id: "hit", startMarker: "hit", volume: 0.5 }), chime({ id: "late", start: 1200, trimEndMs: 900 })],
      [{ name: "hit", t: 5000 }],
    );
    expect(soundRowWords(doc, soundOf(doc), 2900)).toEqual({ starts: "With the animation", length: "2.9 s", volume: "80%" });
    // The end of the animation cuts the marker's sound to 1 s.
    expect(soundRowWords(doc, soundOf(doc, "hit"), 2900)).toEqual({ starts: 'At the marker "hit"', length: "1.0 s", volume: "50%" });
    // Not known yet: the trim says how long.
    expect(soundRowWords(doc, soundOf(doc, "late"), null)).toEqual({ starts: "At 1.2 s", length: "0.9 s", volume: "100%" });
  });

  it("keeps one peak per 5 ms and gives the peaks of any part of the file", () => {
    // 100 ms at 1000 samples a second: quiet, then loud from 50 ms.
    const samples = Array.from({ length: 100 }, (_, i) => (i < 50 ? 0.1 : -0.8));
    const envelope = envelopeOf([samples], 1000);
    expect(envelope.length).toBe(20);
    expect(peaksBetween(envelope, 0, 100, 2).map((p) => Math.round(p * 10) / 10)).toEqual([0.1, 0.8]);
    expect(peaksBetween(envelope, 50, 100, 1).map((p) => Math.round(p * 10) / 10)).toEqual([0.8]);
  });
});
