import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  parseAnimationDocument,
  TEMPLATE_STAGES,
  type AnimationDocument,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { templateDocument } from "../animation-packs/templates.js";
import { createAudioGraph } from "../audio/audio-graph.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import { FakeAudioContext, fakeFrames, fakeTimers, type FakeGain } from "../testing/fakes.js";
import { createAnimationLibrary } from "./library.js";
import { FONT_WAIT_MS, playAnimation, SCRUB_SNIPPET_MS, type PlayAnimationOptions } from "./player.js";
import { applyPreset } from "./presets.js";
import { sampleLayer } from "./sample.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator, fakeContainer, FakeAnimDocument, type FakeAnimElement } from "./testing.js";

const doc = (id: string) => {
  const found = builtInLibrary().get(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};

function setup(id = "marquee-follow", extra: Partial<PlayAnimationOptions> = {}) {
  const timers = fakeTimers(0);
  const frameSource = fakeFrames();
  const frames = createFrameLoop(frameSource);
  const animator = fakeAnimator();
  const container = fakeContainer(960, 540);
  const finished: number[] = [];
  const playback = playAnimation(container as unknown as HTMLElement, doc(id), {
    variables: { user: "mossy_owl" },
    timers,
    frames: (onFrame) => frames.demand(onFrame),
    animate: animator.animate,
    onFinish: () => finished.push(timers.now()),
    ...extra,
  });
  const root = playback.element as unknown as FakeAnimElement;
  const canvases = () => root.all().filter((e) => e.tagName === "canvas") as FakeAnimElement[];
  // Layers are in the page back to front; read them front to back, as the document lists them.
  const words = () =>
    root
      .find("ss-anim__words")
      .map((e) => e.textContent)
      .reverse();
  return { timers, frameSource, frames, animator, container, playback, root, finished, canvases, words };
}

describe("animation player", () => {
  it("plays a document scaled to its element with the variables filled in, then finishes and leaves nothing running", () => {
    const h = setup();
    expect(h.container.children).toEqual([h.root]);
    expect(h.root.styles.get("transform")).toBe("translate(0px, 0px) scale(0.5)");
    expect(h.words()).toEqual(["New follower", "mossy_owl"]);
    expect(h.animator.all.length).toBeGreaterThan(0);
    expect(h.animator.all.every((a) => a.options.duration === 6000 && a.options.fill === "both" && a.playing)).toBe(true);
    expect(h.playback.state()).toBe("playing");

    // Nothing needs frames until the sparkles start at 0.3 s; then the canvas exists only while they run.
    expect(h.frames.running()).toBe(false);
    expect(h.canvases()).toHaveLength(0);
    h.timers.advance(300);
    expect(h.canvases()).toHaveLength(1);
    expect(h.frames.running()).toBe(true);
    h.frameSource.frame(16);
    expect(h.canvases()[0]?.context.calls).toContain("clearRect");
    h.timers.advance(2200); // 2.5 s: the sparkles end
    expect(h.canvases()).toHaveLength(0);
    expect(h.frames.running()).toBe(false);

    h.timers.advance(3499);
    expect(h.finished).toEqual([]);
    h.timers.advance(1);
    expect(h.finished).toEqual([6000]);
    expect(h.playback.state()).toBe("finished");
    expect(h.animator.all.every((a) => !a.playing && a.currentTime === 6000)).toBe(true);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);

    h.playback.stop();
    expect(h.container.children).toEqual([]);
    expect(h.animator.live()).toEqual([]);
    h.playback.stop(); // twice is fine
    expect(h.finished).toEqual([6000]);
  });

  it("pauses, seeks and plays on from where it was, and seeking to t always gives the same frame", () => {
    const h = setup("marquee-raid");
    h.timers.advance(500);
    h.playback.pause();
    expect(h.playback.time()).toBe(500);
    expect(h.animator.all.every((a) => !a.playing && a.currentTime === 500)).toBe(true);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    h.timers.advance(10_000);
    expect(h.playback.time()).toBe(500); // paused: time stands still

    for (const c of h.canvases()) c.context.calls.length = 0;
    h.playback.seek(1234);
    expect(h.animator.all.every((a) => a.currentTime === 1234)).toBe(true);
    const drawn = [...(h.canvases()[0]?.context.calls ?? [])];
    expect(drawn.length).toBeGreaterThan(0);

    // A second player seeked straight to 1234 draws exactly the same picture.
    const other = setup("marquee-raid", { autoplay: false });
    other.playback.seek(1234);
    expect(other.canvases()[0]?.context.calls).toEqual(drawn);

    h.playback.play();
    h.timers.advance(6000 - 1234);
    expect(h.finished).toEqual([10_500 + 6000 - 1234]);
  });

  it("puts event text on screen as text and hides a line whose variables are all blank", () => {
    const resub = setup("marquee-resub", { variables: { user: "<img src=x onerror=alert(1)>", months: "7", message: "" } });
    expect(resub.words()).toEqual(["Subscribed · 7 months", "<img src=x onerror=alert(1)>"]);
    const donation = setup("marquee-donation", { variables: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" } });
    expect(donation.words()).toEqual(["DeeDeeBricks donated", "£5.00", '"for the nether fund"']);
    // Each line takes its direction from its own words, so a right-to-left name reads and is cut from its own end.
    expect(resub.root.find("ss-anim__words").every((e) => e.attributes.get("dir") === "auto")).toBe(true);
    // O-20: the Hype Train start alert has no small line of words under "All aboard!" when the note is blank.
    const hype = setup("marquee-hype-train", { variables: { train: "Hype Train", train_big: "All aboard!", train_note: "" } });
    expect(hype.words()).toEqual(["Hype Train", "All aboard!"]);
  });

  it("takes an alert's own lines (S-10) and hides a second line left empty", () => {
    const variables = { user: "alexplays", bits: "250", message: "for the creeper's funeral" };
    const own = setup("marquee-cheer", { variables, text: { "small-line": "{user} cheered {bits|# bit|# bits}", message: "{message}" } });
    expect(own.words()).toEqual(["alexplays cheered 250 bits", "alexplays", "for the creeper's funeral"]);
    const empty = setup("marquee-cheer", { variables, text: { message: "" } });
    expect(empty.words()).toEqual(["Cheered 250 bits", "alexplays"]);
    // A follow's card has a message line with no words of its own: hidden unless an alert gives it some.
    expect(setup("marquee-follow").words()).toEqual(["New follower", "mossy_owl"]);
    expect(setup("marquee-follow", { text: { message: "welcome in" } }).words()).toEqual(["New follower", "mossy_owl", "welcome in"]);
  });
});

/** A document of the streamer's own: their font file, a theme-coloured box and a short sound. */
function ownDocument(): AnimationDocument {
  const r = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "blocky-card",
    name: "Blocky card",
    stage: { width: 1920, height: 1080 },
    durationMs: 2000,
    layers: [
      {
        type: "text",
        id: "name",
        name: "Name",
        width: 800,
        height: 120,
        text: "{user}",
        font: { face: { kind: "asset", asset: "blockycraft.ttf", family: "BlockyCraft" } },
      },
      { type: "shape", id: "box", name: "Box", width: 100, height: 100, shape: "rect", fill: { kind: "solid", colour: { theme: "accent" } } },
      { type: "sound", id: "chime", name: "Chime", asset: "chime.ogg", start: 500, end: 1500 },
    ],
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

/** A page whose theme sets --ss-accent, with the FontFace API: `loads` settles each font file when told. */
function fontPage() {
  const doc = new FakeAnimDocument();
  const loads: { family: string; source: string; descriptors: unknown; settle: (ok: boolean) => void }[] = [];
  class FontFace {
    constructor(
      readonly family: string,
      readonly source: string,
      readonly descriptors?: unknown,
    ) {}
    load() {
      return new Promise<void>((resolve, reject) =>
        loads.push({
          family: this.family,
          source: this.source,
          descriptors: this.descriptors,
          settle: (ok) => (ok ? resolve() : reject(new Error("bad font"))),
        }),
      );
    }
  }
  Object.assign(doc, {
    defaultView: { FontFace, getComputedStyle: () => ({ getPropertyValue: (name: string) => (name === "--ss-accent" ? " #39F3FF" : "") }) },
    fonts: { add: () => {} },
  });
  return { doc, loads };
}

describe("the streamer's own animations: fonts, theme colours, sound while scrubbing", () => {
  it("keeps the stage hidden until its font file loads, then measures and plays; a font that will not load is reported and the next font shows", async () => {
    const { doc, loads } = fontPage();
    const timers = fakeTimers(0);
    const reports: string[] = [];
    const container = fakeContainer(1920, 1080, doc);
    const playback = playAnimation(container as unknown as HTMLElement, ownDocument(), {
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
      report: (m) => reports.push(m),
      variables: { user: "mossy_owl" },
    });
    const root = playback.element as unknown as FakeAnimElement;
    // With the fallback font (S-A13), in case this file will not load.
    expect(loads.map((l) => [l.family, l.source])).toEqual([
      ["ss-font-blockycraft.ttf", 'url("/assets/blockycraft.ttf")'],
      ["ss-builtin-nunito", 'url("/assets/nunito.ttf")'],
    ]);
    expect(root.styles.get("visibility")).toBe("hidden");
    expect(playback.loading()).toBe(true);
    expect(playback.state()).toBe("paused"); // asked to play; waits for the font
    expect(playback.layoutReport()).toBeNull();
    const words = root.find("ss-anim__text")[0];
    expect(words?.styles.get("font-family")).toMatch(/^"ss-font-blockycraft\.ttf", "BlockyCraft", "ss-builtin-nunito", "Nunito", "Segoe UI"/);
    // S-A05 "Match my theme": the box takes the page's accent.
    const box = root.all().find((e) => e.dataset.layer === "box")?.children[0] as FakeAnimElement | undefined;
    expect(box?.styles.get("background")).toBe("#39f3ff");

    for (const load of loads) load.settle(true);
    await playback.ready;
    expect(root.styles.has("visibility")).toBe(false);
    expect(playback.state()).toBe("playing");
    expect(playback.layoutReport()?.layers.map((l) => l.id)).toEqual(["name", "box"]);
    expect(reports).toEqual([]);

    // The same file again is not fetched twice; a file that fails is reported, and the stage shows anyway.
    const second = playAnimation(fakeContainer(1920, 1080, doc) as unknown as HTMLElement, ownDocument(), {
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
      report: (m) => reports.push(m),
    });
    expect(second.loading()).toBe(true);
    await second.ready;
    expect(loads).toHaveLength(2);
    const { doc: other, loads: failing } = fontPage();
    const broken = playAnimation(fakeContainer(1920, 1080, other) as unknown as HTMLElement, ownDocument(), {
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
      report: (m) => reports.push(m),
    });
    failing[0]?.settle(false);
    failing[1]?.settle(true);
    await broken.ready;
    expect(broken.state()).toBe("playing");
    expect(reports).toEqual(['The font "BlockyCraft" in "Blocky card" could not be loaded, so another font is shown.']);
    // A failure is not remembered: the next play asks for that file again (and only that one).
    playAnimation(fakeContainer(1920, 1080, other) as unknown as HTMLElement, ownDocument(), {
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
    });
    expect(failing.slice(2).map((l) => l.family)).toEqual(["ss-font-blockycraft.ttf"]);
  });

  it("loads the built-in fonts from their files: a variable font once for its whole weight range, and its italic file only for italic text; Bungee, with no italic, stays upright and leans only by its Slant", async () => {
    const { doc, loads } = fontPage();
    const text = (id: string, font: Record<string, unknown>) => ({ type: "text", id, name: id, width: 800, height: 120, text: "mossy_owl", font });
    const r = parseAnimationDocument({
      format: ANIMATION_FORMAT,
      version: ANIMATION_VERSION,
      id: "built-in-fonts",
      name: "Built-in fonts",
      stage: { width: 1920, height: 1080 },
      durationMs: 2000,
      layers: [
        text("title", { face: { kind: "built-in", id: "bungee" }, weight: 800, italic: true, slant: 14 }),
        text("light", { face: { kind: "built-in", id: "nunito" }, weight: 300 }),
        text("heavy", { face: { kind: "built-in", id: "nunito" }, weight: 900 }),
        text("aside", { face: { kind: "built-in", id: "nunito" }, weight: 600, italic: true }),
      ],
    });
    if (!r.ok) throw new Error(r.error);
    const playback = playAnimation(fakeContainer(1920, 1080, doc) as unknown as HTMLElement, r.value, {
      timers: fakeTimers(0),
      frames: () => () => {},
      animate: fakeAnimator().animate,
    });
    expect(loads.map((l) => [l.family, l.source, l.descriptors])).toEqual([
      ["ss-builtin-bungee", 'url("/assets/bungee.ttf")', { weight: "400", style: "normal" }],
      ["ss-builtin-nunito", 'url("/assets/nunito.ttf")', { weight: "200 1000", style: "normal" }],
      ["ss-builtin-nunito", 'url("/assets/nunito-italic.ttf")', { weight: "200 1000", style: "italic" }],
    ]);
    const texts = (playback.element as unknown as FakeAnimElement).find("ss-anim__text");
    expect(texts[1]?.styles.get("font-family")).toMatch(/^"ss-builtin-nunito", "Nunito", "Segoe UI"/);
    // Never a slanted copy: Bungee asked for italic is upright; Nunito's italic is its own file.
    const style = (family: string) => texts.filter((t) => t.styles.get("font-family")?.startsWith(`"${family}"`)).map((t) => t.styles.get("font-style"));
    expect(style("ss-builtin-bungee")).toEqual(["normal"]);
    expect(style("ss-builtin-nunito").sort()).toEqual(["italic", "normal", "normal"]);
    expect(texts.every((t) => t.styles.get("font-synthesis") === "weight")).toBe(true);
    // Slant is a real skew of the words alone (outline and shadow lean with them); the box, which the
    // editor measures and hit-tests, keeps its size. Text with no slant is not transformed.
    const words = (playback.element as unknown as FakeAnimElement).find("ss-anim__words");
    expect(words).toHaveLength(4);
    expect(words.flatMap((w) => w.styles.get("transform") ?? [])).toEqual(["skewX(-14deg)"]);
    expect(texts.every((t) => !t.styles.has("transform"))).toBe(true);
    for (const load of loads) load.settle(true);
    await playback.ready;
    expect(playback.state()).toBe("playing");
  });

  it("shows a missing font as the bundled Nunito (S-A13 'will see Nunito instead'): a font not on this computer, or a font file that is gone", async () => {
    const { doc, loads } = fontPage();
    const reports: string[] = [];
    const text = (id: string, face: Record<string, unknown>, italic = false) => ({
      type: "text",
      id,
      name: id,
      width: 800,
      height: 120,
      text: "mossy_owl",
      font: { face, italic },
    });
    const r = parseAnimationDocument({
      format: ANIMATION_FORMAT,
      version: ANIMATION_VERSION,
      id: "missing-fonts",
      name: "Missing fonts",
      stage: { width: 1920, height: 1080 },
      durationMs: 2000,
      layers: [
        text("computer", { kind: "system", family: "Segoe Print" }),
        text("computer-italic", { kind: "system", family: "Segoe Print" }, true),
        // A font file of the streamer's that is no longer in the media library.
        text("gone", { kind: "asset", asset: "gone.ttf", family: "Gone Sans" }),
      ],
    });
    if (!r.ok) throw new Error(r.error);
    const assetUrl = (asset: string) => (asset === "gone.ttf" ? null : `/assets/${asset}`);
    const playback = playAnimation(fakeContainer(1920, 1080, doc) as unknown as HTMLElement, r.value, {
      timers: fakeTimers(0),
      frames: () => () => {},
      animate: fakeAnimator().animate,
      assetUrl,
      report: (m) => reports.push(m),
    });
    // Nunito's files are loaded (once each), so the browser has it to fall back on, not its own default.
    expect(loads.map((l) => [l.family, l.source])).toEqual([
      ["ss-builtin-nunito", 'url("/assets/nunito.ttf")'],
      ["ss-builtin-nunito", 'url("/assets/nunito-italic.ttf")'],
    ]);
    const families = (playback.element as unknown as FakeAnimElement).find("ss-anim__text").map((e) => e.styles.get("font-family") ?? "");
    // The first family the page has is Nunito: the missing one is skipped by the browser.
    expect(families).toHaveLength(3);
    for (const family of families) expect(family).toMatch(/^("Segoe Print"|"ss-font-gone\.ttf", "Gone Sans"), "ss-builtin-nunito", "Nunito", /);
    for (const load of loads) load.settle(true);
    await playback.ready;
    expect(playback.state()).toBe("playing");
    expect(reports).toEqual(['The font "Gone Sans" in "Missing fonts" is not available, so another font is shown.']);

    // Nunito's own files failing to load are not reported (the next font in the list shows).
    const { doc: other, loads: failing } = fontPage();
    const quiet: string[] = [];
    const second = playAnimation(fakeContainer(1920, 1080, other) as unknown as HTMLElement, r.value, {
      timers: fakeTimers(0),
      frames: () => () => {},
      animate: fakeAnimator().animate,
      assetUrl,
      report: (m) => quiet.push(m),
    });
    for (const load of failing) load.settle(false);
    await second.ready;
    expect(quiet).toEqual(['The font "Gone Sans" in "Missing fonts" is not available, so another font is shown.']);
  });

  it("gives up waiting for a font after a while, and plays a short snippet of the sound under the playhead while scrubbing (S-A06)", () => {
    const { doc } = fontPage();
    const timers = fakeTimers(0);
    const reports: string[] = [];
    const playback = playAnimation(fakeContainer(1920, 1080, doc) as unknown as HTMLElement, ownDocument(), {
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
      report: (m) => reports.push(m),
      autoplay: false,
      scrubSound: true,
    });
    timers.advance(FONT_WAIT_MS);
    expect(playback.loading()).toBe(false);
    expect(reports).toEqual(['The fonts in "Blocky card" took too long to load, so other fonts are shown until they do.']);

    const audio = () => doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[];
    playback.seek(300); // before the sound starts
    expect(audio()).toHaveLength(0);
    playback.seek(800);
    expect(audio()).toHaveLength(1);
    expect(audio()[0]).toMatchObject({ src: "/assets/chime.ogg", currentTime: 0.3, paused: false });
    timers.advance(SCRUB_SNIPPET_MS);
    expect(audio()[0]?.paused).toBe(true);
    playback.seek(900);
    expect(audio()).toHaveLength(1); // one element per sound, reused
    expect(audio()[0]).toMatchObject({ currentTime: 0.4, paused: false });
    playback.stop();
    expect(audio()[0]?.paused).toBe(true);
    expect(timers.pending()).toBe(0);
  });
});

describe("cards that fit their words (O-01)", () => {
  /** Plays at t = 2 s with text measuring 50 px a character, and reads the boxes the layout gave. */
  function card(id: string, variables: Record<string, string>) {
    const doc = new FakeAnimDocument();
    doc.charWidth = 50;
    const container = fakeContainer(1920, 1080, doc);
    const timers = fakeTimers(0);
    const playback = playAnimation(container as unknown as HTMLElement, builtInLibrary().get(id)!, {
      variables,
      timers,
      frames: () => () => {},
      animate: fakeAnimator().animate,
      autoplay: false,
    });
    const root = playback.element as unknown as FakeAnimElement;
    const box = (layer: string) => {
      const outer = root.all().find((e) => e.dataset.layer === layer);
      const inner = outer?.children[0] as FakeAnimElement | undefined;
      return inner
        ? {
            width: Number.parseFloat(inner.styles.get("width") ?? ""),
            height: Number.parseFloat(inner.styles.get("height") ?? ""),
            at: outer?.styles.get("translate"),
          }
        : undefined;
    };
    return { box, root };
  }
  const pad = 2 * (88.32 + 3.84);

  it("is as wide as its widest line plus padding, as tall as its lines, with the bulbs 28.8 px outside", () => {
    const c = card("marquee-follow", { user: "mossy_owl" });
    // "New follower" (12 x 50 + icon 57.6) is wider than "mossy_owl" (9 x 50).
    expect(c.box("card")).toMatchObject({ width: 841.92, height: 223.68 });
    expect(c.box("card-face")).toMatchObject({ width: 841.92, height: 223.68, at: "420.96px 111.84px" });
    expect(c.box("bulbs")).toMatchObject({ width: 899.52, height: 281.28 });
    expect(c.box("name")).toMatchObject({ width: 657.6, height: 82.8 });
  });

  it("stops at 74% of the canvas and shrinks a longer name; closes up when the message is blank", () => {
    const long = card("marquee-resub", { user: "x".repeat(40), months: "7", message: "seven months of cosy builds" });
    expect(long.box("card")?.width).toBe(1420.8);
    const name = long.root
      .all()
      .find((e) => e.dataset.layer === "name")
      ?.find("ss-anim__words")[0];
    expect(Number.parseFloat(name?.styles.get("font-size") ?? "")).toBeCloseTo((72 * (1420.8 - pad)) / 2000, 1);
    expect(long.box("card")?.height).toBe(286.18); // two lines plus a message line
    expect(name?.styles.get("letter-spacing")).toMatch(/^[\d.-]+em$/); // of its own size, so it shrinks too
    expect(name?.classList.contains("ss-anim__words--ellipsis")).toBe(false);
    // So long that the smallest size is still too wide: cut with "…" rather than run off the card.
    const longest = card("marquee-resub", { user: "x".repeat(100), months: "7", message: "" });
    const cut = longest.root
      .all()
      .find((e) => e.dataset.layer === "name")
      ?.find("ss-anim__words")[0];
    expect(Number.parseFloat(cut?.styles.get("font-size") ?? "")).toBeCloseTo(72 * 0.3, 1);
    expect(cut?.classList.contains("ss-anim__words--ellipsis")).toBe(true);
    const blank = card("marquee-resub", { user: "Rookwood", months: "7", message: "" });
    expect(blank.box("card")?.height).toBe(223.68);
    expect(blank.box("message")).toBeUndefined();
  });

  it("gives a message that sets its own card's width a pixel to spare, so rounding never drops its last word onto a second line", () => {
    const own = card("clean-donation", { user: "Ada", amount: "£5.00", message: "x".repeat(20) });
    const chars = '"'.length * 2 + 20;
    expect(own.box("message")?.width).toBe(chars * 50 + 1);
  });

  it("slides a line the card places (S-A08): the offset track moves it from where the card puts it, which stays as it was", () => {
    const follow = builtInLibrary().get("marquee-follow")!;
    const card0 = follow.layers[0]!;
    if (card0.type !== "group") throw new Error("expected the card");
    const line = card0.children.find((c) => c.id === "small-line")!;
    if (line.type !== "text") throw new Error("expected a line of text");
    const slid = applyPreset(line, { kind: "entrance", preset: "slide", at: 450, durationMs: 300, from: "left", feel: "sharp" });
    expect(slid.tracks.position).toBeUndefined();
    expect(slid.tracks.offset).toEqual([
      { t: 450, value: [-120, 0], easing: "linear" },
      { t: 750, value: [0, 0], easing: "linear" },
    ]);
    const changed: AnimationDocument = {
      ...follow,
      layers: [{ ...card0, children: card0.children.map((c) => (c.id === line.id ? slid : c)) }, ...follow.layers.slice(1)],
    };
    expect(parseAnimationDocument(JSON.parse(JSON.stringify(changed)))).toEqual({ ok: true, value: changed });

    // On the page: the card places the line as before; its box carries the slide.
    const play = (d: AnimationDocument) => {
      const page = new FakeAnimDocument();
      page.charWidth = 50;
      const animator = fakeAnimator();
      const playback = playAnimation(fakeContainer(1920, 1080, page) as unknown as HTMLElement, d, {
        variables: { user: "mossy_owl" },
        timers: fakeTimers(0),
        frames: () => () => {},
        animate: animator.animate,
        autoplay: false,
      });
      const outer = (playback.element as unknown as FakeAnimElement).all().find((e) => e.dataset.layer === "small-line")!;
      return { animator, outer, box: outer.children[0] as FakeAnimElement };
    };
    const before = play(follow);
    const after = play(changed);
    expect(after.outer.styles.get("translate")).toBe(before.outer.styles.get("translate"));
    const moves = after.animator.all.filter((a) => a.element === after.box && a.keyframes.some((k) => "translate" in k));
    expect(moves).toHaveLength(1);
    expect(moves[0]!.keyframes.map((k) => [k.offset, k.translate])).toEqual([
      [0, "-120px 0px"],
      [450 / 6000, "-120px 0px"],
      [750 / 6000, "0px 0px"],
      [1, "0px 0px"],
    ]);
    expect(before.animator.all.some((a) => a.element === before.box && a.keyframes.some((k) => "translate" in k))).toBe(false);
    // Sampled the same way the editor and the checks read it.
    expect(sampleLayer(slid, 600, changed).offset).toEqual([-60, 0]);
    expect(sampleLayer(line, 600, follow).offset).toEqual([0, 0]);
  });
});

describe("animation stage widget", () => {
  const play = (h: ReturnType<typeof animationWidgetHarness>, id: string, animation: string, lane = "alerts") =>
    h.emit(ANIMATION_FEED_EVENTS.play, { id, animation, lane, variables: { user: `viewer ${id}` } });

  it("plays animations for its lane one at a time in arrival order, and is idle between them", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => [e.dataset.animation, e.dataset.play]);

    play(h, "a", "marquee-gift");
    play(h, "b", "marquee-follow");
    play(h, "c", "marquee-follow", "effects"); // another lane's
    play(h, "d", "no-such-animation");
    play(h, "a", "marquee-gift"); // the same play again
    expect(playing()).toEqual([["marquee-gift", "a"]]);

    h.timers.advance(5000);
    expect(playing()).toEqual([["marquee-follow", "b"]]);
    h.timers.advance(6000);
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    expect(h.reports).toEqual([]);
  });

  it("shows who started a play in a name tag on the chosen look while it plays (O-05, O-06), unless switched off", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
    h.place("effects", "animation-stage", { lane: "effects", look: "cosy" });
    const tags = () => h.root("effects").find("ss-anim-tag");
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "marquee-follow", lane: "effects", tag: { kind: "command", name: "<b>tom</b>", what: "!hype" } });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "b", animation: "marquee-follow", lane: "effects", tag: { kind: "reward", name: "Rookwood", what: "Hydrate!" } });
    const said = () => tags().map((t) => h.drawn.of(t)!);
    expect(said()).toMatchObject([
      { kind: "name-tag", theme: { look: "cosy" }, now: { texts: { name: "<b>tom</b>", verb: "used", what: "!hype" }, classes: ["command"], part: "tags" } },
    ]);
    h.timers.advance(builtInLibrary().get("marquee-follow")!.durationMs);
    expect(said()).toMatchObject([{ now: { texts: { name: "Rookwood", verb: "redeemed", what: "Hydrate!" }, classes: ["reward"] } }]);
    h.timers.advance(builtInLibrary().get("marquee-follow")!.durationMs);
    expect(tags()).toEqual([]);

    h.place("effects", "animation-stage", { lane: "effects", nameTag: false });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "c", animation: "marquee-follow", lane: "effects", tag: { kind: "command", name: "tom", what: "!gg" } });
    expect(h.root("effects").find("ss-anim")).toHaveLength(1);
    expect(tags()).toEqual([]);
  });

  it("stops the play on show early, drops a waiting one, and cleans up when removed", () => {
    const animator = fakeAnimator();
    const h = animationWidgetHarness([animationStage({ library: () => createAnimationLibrary([doc("marquee-cheer")]), animate: animator.animate })]);
    h.place("effects", "animation-stage", { lane: "effects" });
    const playing = () =>
      h
        .root("effects")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    play(h, "a", "marquee-cheer", "effects");
    play(h, "b", "marquee-cheer", "effects");
    play(h, "c", "marquee-cheer", "effects");
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "b" });
    h.timers.advance(1000);
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "a" });
    expect(playing()).toEqual(["c"]);
    expect(animator.all.filter((a) => a.cancelled).length).toBeGreaterThan(0);

    h.timers.advance(500); // sparkles on show: frames running
    expect(h.frames.running()).toBe(true);
    h.host.apply([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    expect(animator.live()).toEqual([]);
  });

  it("stays for a set time using the exit marker: shorter jumps to the exit, longer holds before it", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "short", animation: "marquee-follow", lane: "alerts", durationMs: 3000 });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "long", animation: "marquee-follow", lane: "alerts", durationMs: 9000 });
    h.timers.advance(2999);
    expect(playing()).toEqual(["short"]);
    h.timers.advance(1);
    expect(playing()).toEqual(["long"]);
    h.timers.advance(8999);
    expect(playing()).toEqual(["long"]);
    h.timers.advance(1);
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
  });

  it("holds an animation that stays until hidden at its exit marker and steps aside so the lane plays on; a hide plays it out; a hide drops a waiting one; a set time still wins", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    // S-A02's Lower third: 6 s, its exit marker at 5.5 s.
    const third = templateDocument("lower-third", { id: "my-lower-third", name: "My lower third", stage: TEMPLATE_STAGES[0] });
    const held = (id: string, extra: Record<string, unknown> = {}) =>
      h.emit(ANIMATION_FEED_EVENTS.play, { id, animation: third.id, document: third, lane: "alerts", ...extra });
    held("a");
    held("b");
    play(h, "f", "marquee-follow");
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "b" }); // waiting: dropped
    h.timers.advance(5500);
    expect(playing()).toEqual(["a", "f"]); // holding at its marker, aside; the follow plays beside it
    h.timers.advance(60_000);
    expect(playing()).toEqual(["a"]); // long after its own length, still on screen
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "a" });
    h.timers.advance(499);
    expect(playing()).toEqual(["a"]); // playing its way out from the marker
    h.timers.advance(1);
    expect(playing()).toEqual([]);
    held("c", { durationMs: 3000 });
    h.timers.advance(3000); // given a time: timed, not held
    expect(playing()).toEqual([]);
    // Hidden before it reached the marker: it jumps there and leaves. A stop takes one aside off at once.
    held("d");
    h.timers.advance(1000);
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "d" });
    h.timers.advance(500);
    expect(playing()).toEqual([]);
    held("e");
    h.timers.advance(6000);
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "e" });
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.reports).toEqual([]);
  });

  it("plays an alert's sound from the asset store through the page's audio graph, whole, and lets it go when the play ends", () => {
    /** A context that can take a media element, as a browser's AudioContext can. */
    class MediaContext extends FakeAudioContext {
      readonly sources: { element: FakeAnimElement; connections: object[]; disconnected: boolean }[] = [];
      createMediaElementSource(element: FakeAnimElement) {
        const source = {
          element,
          connections: [] as object[],
          disconnected: false,
          connect: (node: object) => source.connections.push(node),
          disconnect: () => void (source.disconnected = true),
        };
        this.sources.push(source);
        return source;
      }
    }
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const sounds = () => h.doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[];
    const asset = "0123456789abcdef0123456789abcdef.wav";
    // "Set a time" shorter than the animation: the picture jumps to its exit marker; the sound must not.
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "marquee-cheer", lane: "alerts", durationMs: 3000, sound: { asset, volume: 0.4 } });

    expect(sounds()).toHaveLength(1);
    const [element] = sounds();
    expect(element?.src).toBe(`/assets/${asset}`);
    expect(element?.paused).toBe(false);
    // element -> its own gain at the alert's volume -> the alerts bus.
    const source = context.sources[0];
    const gain = source?.connections[0] as FakeGain | undefined;
    expect(gain?.gain.at(context.currentTime)).toBe(0.4);
    expect(gain?.connections).toEqual([h.audio?.input("alerts")]);

    h.timers.advance(2000); // past the jump to the exit marker
    expect(sounds()).toHaveLength(1);
    expect(element?.paused).toBe(false);
    h.timers.advance(1000); // the play has ended
    expect(h.root("alerts").find("ss-anim")).toEqual([]);
    expect(element?.paused).toBe(true);
    expect(element?.attributes.has("src") ?? true).toBe(false);
    expect(source?.disconnected).toBe(true);
    expect(h.reports).toEqual([]);
  });

  it("plays a document sent with the play, puts a test ahead of anything waiting, and keeps quiet sounds silent while alerts are muted", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => new FakeAudioContext(), timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    const sounds = () => h.doc.created.filter((e) => e.tagName === "audio");
    h.audio?.applyState({ master: 1, buses: {}, ducks: [], alertsMuted: true });
    play(h, "a", "marquee-follow");
    play(h, "b", "marquee-cheer");
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "t", animation: "blocky-card", document: ownDocument(), first: true, test: true, lane: "alerts" });
    expect(playing()).toEqual(["a"]);
    h.timers.advance(6000);
    expect(playing()).toEqual(["t"]);
    expect(h.root("alerts").find("ss-anim")[0]?.dataset.test).toBe("true");
    h.timers.advance(1000); // the chime would start at 0.5 s; alerts are muted and it stays silent
    expect(sounds()).toHaveLength(0);
    h.timers.advance(1000);
    expect(playing()).toEqual(["b"]);
  });

  it("plays a lane set to Together (S-18) all at once, each play in its own layer with its own sound, stopped, hidden and muted on its own", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => new FakeAudioContext(), timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => [e.dataset.play, e.dataset.together ?? ""]);
    const sounds = () => h.doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[];
    const sound = (n: number) => ({ asset: `${String(n).repeat(32)}.wav`, volume: 0.5 });
    const third = templateDocument("lower-third", { id: "my-lower-third", name: "My lower third", stage: TEMPLATE_STAGES[0] });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "marquee-follow", lane: "alerts", together: true, sound: sound(1) });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "b", animation: "marquee-cheer", lane: "alerts", together: true, sound: sound(2) });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "c", animation: third.id, document: third, lane: "alerts", together: true });
    // One sent while the lane was one at a time is not held up by them.
    play(h, "q", "marquee-gift");
    expect(playing()).toEqual([
      ["a", "true"],
      ["b", "true"],
      ["c", "true"],
      ["q", ""],
    ]);
    expect(sounds().map((s) => s.paused)).toEqual([false, false]);
    expect(h.host.busy()).toBe(true);

    h.audio?.applyState({ master: 1, buses: {}, ducks: [], alertsMuted: true });
    expect(sounds().map((s) => s.paused)).toEqual([true, true]);
    h.audio?.applyState({ master: 1, buses: {}, ducks: [], alertsMuted: false });

    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "a" });
    expect(playing().map(([id]) => id)).toEqual(["b", "c", "q"]);
    h.timers.advance(5500); // the lower third holds at its marker, beside the others
    expect(playing().map(([id]) => id)).toContain("c");
    h.timers.advance(60_000);
    expect(playing()).toEqual([["c", "true"]]);
    expect(h.host.busy()).toBe(false); // only a held one is left
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "c" });
    h.timers.advance(500);
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.reports).toEqual([]);
  });

  it("refuses a lane it does not know", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary })]);
    h.place("x", "animation-stage", { lane: "music" });
    expect(h.reports.join(" ")).toContain("lane must be alerts or effects");
  });
});
