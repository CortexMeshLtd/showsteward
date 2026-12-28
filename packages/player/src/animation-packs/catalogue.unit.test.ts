import {
  ALERT_SET_VARIANTS,
  ALERT_CARD_LAYERS,
  ALERT_SETS,
  ALERT_TYPE_KEYS,
  allLayers,
  ANIMATION_TEMPLATES,
  animationTextVariables,
  BUILT_IN_ANIMATIONS,
  BUILT_IN_SOUNDS,
  builtInFont,
  EXIT_MARKER,
  OVERLAY_THEMES,
  parseAnimationDocument,
  setAnimationFor,
  takesTitle,
  TEMPLATE_STAGES,
  type AnimationDocument,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { checkFlashing } from "../animation/flashing.js";
import { playAnimation } from "../animation/player.js";
import { fakeAnimator, fakeContainer, FakeAnimDocument, FakeAnimElement } from "../animation/testing.js";
import { fakeTimers } from "../testing/fakes.js";
import { builtInAnimations } from "./index.js";
import { templateDocument } from "./templates.js";
import { themeSet } from "./theme-set.js";

const docs = builtInAnimations();
const docOf = (id: string): AnimationDocument => docs.find((d) => d.id === id)!;

/** Text that measures about as wide as real type: 0.6 em a letter (0.72 for capitals), plus letter spacing. */
class MeasuringElement extends FakeAnimElement {
  override get scrollWidth(): number {
    const box = this.parent as FakeAnimElement | null;
    const style = (name: string) => this.styles.get(name) ?? box?.styles.get(name) ?? "";
    const size = Number.parseFloat(style("font-size")) || 0;
    const spacing = Number.parseFloat(style("letter-spacing")) || 0;
    const wide = style("text-transform") === "uppercase" || style("font-family").includes("Bungee");
    return size * ((wide ? 0.72 : 0.6) + spacing) * this.textContent.length;
  }
}
class MeasuringDocument extends FakeAnimDocument {
  override createElement(tag: string): FakeAnimElement {
    const element = new MeasuringElement(tag.toLowerCase(), this);
    this.created.push(element);
    return element;
  }
}

describe("built-in animations (S-A01, S-09 to S-16)", () => {
  it("has one valid document per catalogue entry, with its name, place, length, words, variables and sound", () => {
    expect(docs.map((d) => d.id)).toEqual(BUILT_IN_ANIMATIONS.map((a) => a.id));
    const sounds = new Set(BUILT_IN_SOUNDS.map((s) => s.id));
    for (const entry of BUILT_IN_ANIMATIONS) {
      const doc = docOf(entry.id);
      // Saved and read back exactly as made.
      expect(parseAnimationDocument(JSON.parse(JSON.stringify(doc))), entry.id).toEqual({ ok: true, value: doc });
      expect({ name: doc.name, group: doc.group, set: doc.set ?? null, durationMs: doc.durationMs, footprint: doc.footprint }, entry.id).toEqual({
        name: entry.name,
        group: entry.group,
        set: entry.set,
        durationMs: entry.durationMs,
        footprint: entry.footprint,
      });
      const layers = allLayers(doc);
      const texts = layers.flatMap((l) => (l.type === "text" ? [l] : []));
      const text = (id: string | undefined) => texts.find((l) => l.id === id)?.text;
      expect(text(entry.lines.main?.layer), entry.id).toBe(entry.lines.main?.text);
      expect(text(entry.lines.second?.layer), entry.id).toBe(entry.lines.second?.text);
      const variables = [...new Set(texts.flatMap((l) => animationTextVariables(l.text)))];
      expect(variables.sort(), entry.id).toEqual([...entry.variables].sort());
      // Its preview sample has a value for every word it shows (blank where the line is meant to close up).
      for (const name of variables) expect(doc.samples[name], `${entry.id}: {${name}}`).toBeTypeOf("string");
      expect(
        doc.markers.some((m) => m.name === EXIT_MARKER),
        entry.id,
      ).toBe(entry.lengthAdjustable);
      expect(doc.untilHidden, entry.id).toBe(entry.untilHidden ?? false);
      if (entry.untilHidden) expect(doc.markers.find((m) => m.name === EXIT_MARKER)?.t, entry.id).toBe(entry.exitMs);
      if (entry.sound !== null) expect(sounds.has(entry.sound), entry.id).toBe(true);
      // Only shapes, text and particles: no files (the fonts are checked below).
      expect(
        layers.filter((l) => ["image", "animated-image", "video", "sound"].includes(l.type)),
        entry.id,
      ).toEqual([]);
    }
  });

  it("makes the whole set of a theme from its facts, for one that has nothing of its own here (decision 91)", () => {
    for (const { id } of OVERLAY_THEMES) {
      const { own, variations } = themeSet(id);
      const made = [...own, ...variations];
      const facts = ({ id, name, group, durationMs, footprint }: Pick<AnimationDocument, "id" | "name" | "group" | "durationMs" | "footprint">) => ({
        id,
        name,
        group,
        durationMs,
        footprint,
      });
      expect(made.map(facts)).toEqual(BUILT_IN_ANIMATIONS.filter((a) => a.set === id).map(facts));
      for (const doc of made) expect(parseAnimationDocument(JSON.parse(JSON.stringify(doc))), doc.id).toEqual({ ok: true, value: doc });
    }
  });

  it("gives every set an animation for every alert and S-11's variations, and has the mock-ups' named animations", () => {
    for (const set of ALERT_SETS) {
      for (const alert of ALERT_TYPE_KEYS)
        expect(setAnimationFor(set.id, alert), `${set.id} ${alert}`).toMatchObject({ set: set.id, forAlert: alert, variant: null });
      for (const v of ALERT_SET_VARIANTS)
        expect(
          BUILT_IN_ANIMATIONS.find((a) => a.id === `${set.id}-${v.key}`),
          `${set.id} ${v.key}`,
        ).toMatchObject({ forAlert: v.forAlert, footprint: v.footprint });
      // Decision record 60 (S-09): every set has a Big win, with Coin drop, which both big-win alerts play.
      expect(setAnimationFor(set.id, "slots-jackpot"), `${set.id} slots-jackpot`).toMatchObject({
        id: `${set.id}-big-win`,
        sound: "coin-drop",
        durationMs: 5000,
      });
      expect(setAnimationFor(set.id, "big-heist")?.id).toBe(`${set.id}-big-win`);
    }
    const named = (group: string) => BUILT_IN_ANIMATIONS.filter((a) => a.group === group).map((a) => a.name);
    expect(named("celebrations")).toEqual([
      "Confetti burst",
      "Fireworks",
      "Balloon rise",
      "Spotlight sweep",
      "Streamer cannons",
      "Gold rain",
      "Heart flood",
      "Grand finale",
      "Heart shower",
    ]);
    expect(named("command-reactions")).toEqual(["Hype burst", "GG stamp", "Lurk", "Water break", "Fail", "Clap", "Stand up", "Wave"]);
    expect(named("text-and-transitions")).toEqual([
      "Name pop",
      "Ticker",
      "Wipe",
      "Stinger",
      "Lower third",
      "Big headline",
      "Curtain wipe",
      "Ad starting",
      "Ad playing",
    ]);
    // S-09 and S-11's sounds for Marquee.
    const sound = (id: string) => BUILT_IN_ANIMATIONS.find((a) => a.id === id)?.sound;
    expect(
      ["follow", "subscriber", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train", "big-cheer", "small-cheer", "gift-tickets"].map((k) =>
        sound(`marquee-${k}`),
      ),
    ).toEqual([
      "soft-chime",
      "curtain-up",
      "curtain-up",
      "ticket-booth",
      "coin-drop",
      "crowd-arrives",
      "applause",
      "soft-chime",
      "whistle",
      "fanfare",
      "soft-chime",
      "ticket-booth",
    ]);
  });

  it("uses only fonts ShowSteward bundles, at weights their files have, so they look the same on Windows, Mac and in OBS", () => {
    const templates = ANIMATION_TEMPLATES.flatMap((t) =>
      TEMPLATE_STAGES.map((stage) =>
        templateDocument(t.key, {
          id: `my-${t.key}`,
          name: t.defaultName,
          stage,
          ...(t.needs ? { asset: `0123456789abcdef0123456789abcdef.${t.needs === "image" ? "png" : "webm"}` } : {}),
        }),
      ),
    );
    const problems: string[] = [];
    for (const doc of [...docs, ...templates]) {
      for (const layer of allLayers(doc)) {
        if (layer.type !== "text") continue;
        const where = `${doc.id} (${doc.stage.width} x ${doc.stage.height}): ${layer.id}`;
        const face = layer.font.face;
        // A font from the computer (Segoe UI is Windows-only) or a streamer's own file is not bundled.
        const font = face.kind === "built-in" ? builtInFont(face.id) : undefined;
        if (!font?.asset) {
          problems.push(`${where} uses ${JSON.stringify(face)}, which ShowSteward does not bundle`);
          continue;
        }
        // Bungee has one weight (400): asking it for more makes the browser fake a bold.
        const [low, high] = font.weightRange;
        if (layer.font.weight < low || layer.font.weight > high)
          problems.push(`${where} asks ${font.family} for weight ${layer.font.weight}; its files have ${low} to ${high}`);
        // Bungee has no italic: it would show upright, not as the document says.
        if (layer.font.italic && !font.italicAsset) problems.push(`${where} asks ${font.family} for italic; it has none`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("keeps the big line a play may replace (a membership's tier) in the layer the play names", () => {
    const taking = BUILT_IN_ANIMATIONS.filter(takesTitle);
    expect(taking.length).toBeGreaterThan(ALERT_SETS.length * 8);
    for (const { id, title } of taking) {
      const doc = docs.find((d) => d.id === id)!;
      expect(
        allLayers(doc).find((l) => l.id === ALERT_CARD_LAYERS.title),
        id,
      ).toMatchObject({ type: "text", text: title });
    }
  });

  it("finds no strong flashing in any of them", () => {
    for (const doc of docs) {
      const check = checkFlashing(doc);
      expect(check.ok, `${doc.id}: ${JSON.stringify(check.findings.filter((f) => f.strong))}`).toBe(true);
    }
  });

  it("lays every one out on a landscape and a portrait page: its words fit, and everything it shows is on the stage", () => {
    for (const [width, height] of [
      [1920, 1080],
      [1080, 1920],
    ] as const) {
      for (const doc of docs) {
        const container = fakeContainer(width, height, new MeasuringDocument());
        const playback = playAnimation(container as unknown as HTMLElement, doc, {
          variables: doc.samples,
          timers: fakeTimers(0),
          frames: () => () => {},
          animate: fakeAnimator().animate,
          autoplay: false,
        });
        const report = playback.layoutReport();
        expect(report, doc.id).not.toBeNull();
        for (const layer of report!.layers) {
          const where = `${doc.id} at ${width} x ${height}: ${layer.id}`;
          if (layer.type === "text") {
            expect(layer.overflowed, where).toBe(false);
            expect(layer.shrink ?? 1, where).toBeGreaterThanOrEqual(0.5);
          }
          const r = layer.reach;
          if (!r) continue;
          // Some of it is on the stage at some moment.
          expect(r.x < doc.stage.width && r.x + r.width > 0 && r.y < doc.stage.height && r.y + r.height > 0, where).toBe(true);
        }
        playback.stop();
      }
    }
  });
});
