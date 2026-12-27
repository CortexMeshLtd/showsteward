import { describe, expect, it } from "vitest";
import { ANIMATION_FORMAT, ANIMATION_LIMITS, ANIMATION_VERSION, parseAnimationDocument, parseAnimationPlay, parseAnimationStop } from "@showsteward/protocol";

const base = (layers: unknown[], extra: Record<string, unknown> = {}) => ({
  format: ANIMATION_FORMAT,
  version: ANIMATION_VERSION,
  id: "test-card",
  name: "Test card",
  stage: { width: 1920, height: 1080 },
  durationMs: 4000,
  layers,
  ...extra,
});

const text = (extra: Record<string, unknown> = {}) => ({ type: "text", id: "name", name: "Name", width: 800, height: 120, text: "{user}", ...extra });

const error = (raw: unknown) => {
  const r = parseAnimationDocument(raw);
  if (r.ok) throw new Error("expected the document to be refused");
  return r.error;
};

describe("animation document", () => {
  it("accepts a document of every layer type and fills in the defaults", () => {
    const r = parseAnimationDocument(
      base(
        [
          text({
            tracks: {
              opacity: [
                { t: 0, value: 0 },
                { t: 400, value: 1, easing: "ease-out" },
              ],
            },
          }),
          { type: "image", id: "logo", name: "Logo", width: 200, height: 200, asset: "logo.png" },
          { type: "animated-image", id: "gif", name: "Gif", width: 200, height: 200, asset: "dance.gif" },
          { type: "video", id: "burst", name: "Light burst", width: 1920, height: 1080, asset: "burst.webm", end: 2400 },
          { type: "shape", id: "box", name: "Box", width: 100, height: 100, shape: "rect", fill: { kind: "solid", colour: "#ff5fa8" } },
          { type: "particles", id: "fx", name: "Sparkles", width: 1920, height: 1080, preset: "fireworks", count: 300, colours: ["#ffffff"] },
          { type: "sound", id: "chime", name: "Soft chime", asset: "chime.ogg", startMarker: "hit" },
          {
            type: "group",
            id: "card",
            name: "Card",
            width: 600,
            height: 300,
            children: [{ type: "shape", id: "edge", name: "Edge", width: 10, height: 10, shape: "line" }],
          },
        ],
        { markers: [{ name: "hit", t: 300 }] },
      ),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [first] = r.value.layers;
    expect(r.value.reduceFlashing).toBe(true);
    expect(r.value.group).toBe("mine");
    expect(first).toMatchObject({ start: 0, anchor: [0.5, 0.5], opacity: 1, overflow: "shrink", hideWhenBlank: false });
    expect(first?.type === "text" && first.tracks.opacity?.[0]?.easing).toBe("linear");
  });

  it("refuses bad documents with a plain-English reason that says where", () => {
    expect(
      error(
        base([
          text({
            tracks: {
              opacity: [
                { t: 500, value: 0 },
                { t: 200, value: 1 },
              ],
            },
          }),
        ]),
      ),
    ).toBe('This animation cannot be used. layer 1 ("Name"), opacity track, keyframe 2, t: must be later than the keyframe before it');
    expect(error(base([text({ end: 5000 })]))).toContain('layer 1 ("Name"), end: is after the end of the animation (4000 ms)');
    expect(error(base([text({ presets: [{ kind: "exit", preset: "wobble", at: 0, durationMs: 400 }] })]))).toContain(
      "must be one of pop, slide, fade, bounce, shake, glow",
    );
    expect(error(base([text(), text()]))).toContain('another layer already uses the id "name"');
    expect(error(base([{ type: "sound", id: "s", name: "S", asset: "a.ogg", startMarker: "boom" }]))).toContain('there is no marker called "boom"');
    expect(error(base([{ type: "script", id: "x", name: "X" }]))).toMatch(/^This animation cannot be used\. layer 1 \("X"\)/);
    expect(error(base([], { version: 3 }))).toContain("this ShowSteward reads animations of version 1 or 2");
    expect(error("{}")).toBe("This is not an animation: expected an object.");
  });

  it("reads version 1 documents: a font family becomes a built-in font when ShowSteward has it, otherwise this computer's", () => {
    const v1 = {
      ...base([
        text({ font: { family: "Bungee", size: 90 } }),
        { type: "group", id: "g", name: "G", width: 10, height: 10, children: [text({ id: "inner", font: { family: "Comic Sans MS" } })] },
      ]),
      version: 1,
    };
    const r = parseAnimationDocument(v1);
    if (!r.ok) throw new Error(r.error);
    const [outer, group] = r.value.layers;
    expect(r.value.version).toBe(ANIMATION_VERSION);
    expect(outer?.type === "text" && outer.font).toMatchObject({ face: { kind: "built-in", id: "bungee" }, size: 90 });
    expect(group?.type === "group" && group.children[0]?.type === "text" && group.children[0].font.face).toEqual({ kind: "system", family: "Comic Sans MS" });
  });

  it("allows no HTML, CSS or script: unknown fields are refused, assets are ids, colours are colours", () => {
    expect(error(base([text({ html: "<b>hi</b>" })]))).toContain("html");
    expect(error(base([text({ colour: "red; background: url(x)" })]))).toContain("must be a colour");
    expect(error(base([{ type: "image", id: "i", name: "I", width: 10, height: 10, asset: "../../secrets.txt" }]))).toContain('layer 1 ("I"), asset');
    expect(error(base([{ type: "image", id: "i", name: "I", width: 10, height: 10, asset: "https://example.com/a.png" }]))).toContain("asset");
    expect(error(base([text({ font: { face: { kind: "system", family: "x;}body{display:none" } } })]))).toContain("family");
    expect(error(base([text({ colour: { theme: "background" } })]))).toContain("colour");
  });

  it("keeps content-fitted cards consistent: flow and attach only inside the right group, no moving what the group places", () => {
    const group = (children: unknown[], fit: unknown = { maxWidth: 1400 }) => ({
      type: "group",
      id: "card",
      name: "Card",
      width: 600,
      height: 200,
      fit,
      children,
    });
    const frame = { type: "shape", id: "frame", name: "Frame", width: 10, height: 10, shape: "rect", attach: { to: "group", inset: -20 } };
    expect(parseAnimationDocument(base([group([text({ flow: true, spaceAbove: 8, overflow: "wrap", maxLines: 3 }), frame])])).ok).toBe(true);
    expect(error(base([text({ flow: true })]))).toContain("only a text layer inside a group that fits its content can flow");
    expect(error(base([frame]))).toContain("only a layer inside a group can be attached");
    expect(error(base([group([text({ flow: true, tracks: { position: [{ t: 0, value: [0, 0] }] } })])]))).toContain(
      "position track: cannot be animated: the layer is placed by its group",
    );
    expect(error(base([group([], { maxWidth: 100, minWidth: 200 })]))).toContain("must not be more than the most width");
    expect(error(base([group([text({ flow: true, maxLines: 11 })])]))).toContain("maxLines");
  });

  it("keeps an offset track (Slide on a line its group places) through saving and loading; a document without one reads as before", () => {
    const offset = [
      { t: 0, value: [-120, 0] },
      { t: 400, value: [0, 0], easing: "ease-out" },
    ];
    const raw = base([
      { type: "group", id: "card", name: "Card", width: 600, height: 200, fit: { maxWidth: 1400 }, children: [text({ flow: true, tracks: { offset } })] },
    ]);
    const first = parseAnimationDocument(raw);
    if (!first.ok) throw new Error(first.error);
    const group = first.value.layers[0]!;
    expect(group.type === "group" && group.children[0]!.type === "text" && group.children[0]!.tracks.offset).toEqual([
      { t: 0, value: [-120, 0], easing: "linear" },
      { t: 400, value: [0, 0], easing: "ease-out" },
    ]);
    expect(parseAnimationDocument(JSON.parse(JSON.stringify(first.value)))).toEqual(first);
    // Saved before the offset track existed: no offset appears, so it plays exactly as it did.
    const plain = parseAnimationDocument(base([text({ tracks: { opacity: [{ t: 0, value: 0 }] } })]));
    const line = plain.ok ? plain.value.layers[0] : undefined;
    expect(line?.type === "text" && line.tracks).toEqual({ opacity: [{ t: 0, value: 0, easing: "linear" }] });
    expect(error(base([text({ tracks: { offset: [{ t: 0, value: [0] }] } })]))).toContain("offset");
  });

  it("keeps a text layer's Slant through saving and loading, within -20 to 20 degrees; a document without one reads as upright", () => {
    const first = parseAnimationDocument(base([text({ font: { face: { kind: "built-in", id: "bungee" }, slant: -12.5 } })]));
    if (!first.ok) throw new Error(first.error);
    const layer = first.value.layers[0];
    expect(layer?.type === "text" && layer.font.slant).toBe(-12.5);
    expect(parseAnimationDocument(JSON.parse(JSON.stringify(first.value)))).toEqual(first);
    // Saved before Slant existed: no slant appears, so it plays exactly as it did.
    const plain = parseAnimationDocument(base([text()]));
    expect(plain.ok && plain.value.layers[0]?.type === "text" && "slant" in plain.value.layers[0].font).toBe(false);
    expect(error(base([text({ font: { slant: 21 } })]))).toContain('layer 1 ("Name"), font, slant: must be from -20 to 20 degrees');
    expect(error(base([text({ font: { slant: "lean" } })]))).toContain("slant");
  });

  it("enforces the limits: duration, layers, text length, sizes and particles", () => {
    expect(error(base([], { durationMs: ANIMATION_LIMITS.maxDurationMs + 1 }))).toContain("durationMs");
    const many = Array.from({ length: ANIMATION_LIMITS.maxLayers + 1 }, (_, i) => text({ id: `t${i}` }));
    expect(error(base(many))).toContain(`at most ${ANIMATION_LIMITS.maxLayers} layers`);
    const grouped = [{ type: "group", id: "g", name: "G", width: 10, height: 10, children: Array.from({ length: 40 }, (_, i) => text({ id: `c${i}` })) }];
    expect(error(base(grouped))).toContain("counting those in groups; the most is 40");
    expect(error(base([text({ text: "x".repeat(ANIMATION_LIMITS.maxTextLength + 1) })]))).toContain(`at most ${ANIMATION_LIMITS.maxTextLength} characters`);
    expect(error(base([text({ font: { size: 5000 } })]))).toContain("font, size: must be at most 600 px");
    expect(error(base([{ type: "particles", id: "p", name: "P", width: 10, height: 10, preset: "confetti", count: 401, colours: ["#ffffff"] }]))).toContain(
      "must be at most 400",
    );
    const frames = Array.from({ length: ANIMATION_LIMITS.maxKeyframesPerTrack + 1 }, (_, i) => ({ t: i, value: 1 }));
    expect(error(base([text({ tracks: { opacity: frames } })]))).toContain("opacity track");
  });

  it("reads the overlay feed's play and stop events", () => {
    const play = parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "alerts", variables: { user: "mossy_owl" } });
    expect(play).toEqual({
      ok: true,
      value: {
        id: "p1",
        animation: "marquee-follow",
        lane: "alerts",
        variables: { user: "mossy_owl" },
        text: {},
        durationMs: null,
        sound: null,
        test: false,
        countdownTo: null,
        document: null,
        first: false,
        together: false,
        tag: null,
      },
    });
    // O-05: who started it, as plain text; anything else is refused.
    const tagged = parseAnimationPlay({ id: "p3", animation: "marquee-follow", lane: "effects", tag: { kind: "command", name: "tin_can_tom", what: "!hype" } });
    expect(tagged.ok && tagged.value.tag).toEqual({ kind: "command", name: "tin_can_tom", what: "!hype" });
    expect(parseAnimationPlay({ id: "p3", animation: "marquee-follow", lane: "effects", tag: { kind: "follow", name: "x", what: "y" } }).ok).toBe(false);
    // The streamer's own animation travels whole; its id must be the one played.
    const doc = parseAnimationDocument(base([text()]));
    if (!doc.ok) throw new Error(doc.error);
    expect(parseAnimationPlay({ id: "p2", animation: "test-card", lane: "alerts", document: doc.value, first: true }).ok).toBe(true);
    const mismatch = parseAnimationPlay({ id: "p2", animation: "other-card", lane: "alerts", document: doc.value });
    expect(!mismatch.ok && mismatch.error).toContain("must be the same as animation");
    expect(parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "alerts", durationMs: 500 }).ok).toBe(false);
    expect(parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "alerts", text: { "bad id!": "x" } }).ok).toBe(false);
    expect(parseAnimationPlay({ id: "p1", animation: "Marquee Follow", lane: "alerts" }).ok).toBe(false);
    expect(parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "music" }).ok).toBe(false);
    expect(parseAnimationStop({ id: "p1" })).toEqual({ ok: true, value: "p1" });
  });
});
