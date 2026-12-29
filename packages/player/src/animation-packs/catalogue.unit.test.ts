import {
  ALERT_SET_VARIANTS,
  ALERT_SETS,
  ALERT_TYPE_KEYS,
  animationFaults,
  animationText,
  animationTextVariables,
  animationWords,
  BUILT_IN_ANIMATIONS,
  BUILT_IN_SOUNDS,
  parseAnimationDocument,
  readAnimationTags,
  setAnimationFor,
  type AnimationDocument,
  type HtmlAnimation,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { checkFlashing } from "../animation/flashing.js";
import { isOurs } from "../animation/library.js";
import { themeHtml } from "../themes/index.js";
import { builtInAnimations } from "./index.js";
import { tidyCss, tidyHtml } from "./tidy.js";

const docs = builtInAnimations();
const docOf = (id: string): AnimationDocument => docs.find((d) => d.id === id)!;

describe("built-in animations (S-A01, S-09 to S-16)", () => {
  it("has one valid document per catalogue entry, with its name, place, length, words, variables and sound", () => {
    expect(docs.map((d) => d.id)).toEqual(BUILT_IN_ANIMATIONS.map((a) => a.id));
    const sounds = new Set(BUILT_IN_SOUNDS.map((s) => s.id));
    for (const entry of BUILT_IN_ANIMATIONS) {
      const doc = docOf(entry.id);
      // Saved and read back exactly as made, and drawn straight on the page only as it was made here.
      const back = parseAnimationDocument(JSON.parse(JSON.stringify(doc)));
      expect(back, entry.id).toEqual({ ok: true, value: doc });
      expect([isOurs(doc), back.ok && isOurs(back.value)], entry.id).toEqual([true, false]);
      expect(doc, entry.id).toMatchObject({
        name: entry.name,
        group: entry.group,
        durationMs: entry.durationMs,
        footprint: entry.footprint,
        untilHidden: entry.untilHidden ?? false,
      });
      expect(doc.set ?? null, entry.id).toBe(entry.set);
      const words = animationWords(doc);
      expect([words.lines.main, words.lines.second, words.hasCard], entry.id).toEqual([entry.lines.main?.text, entry.lines.second?.text, entry.hasCard]);
      if (entry.hasCard) expect(words.lines.title, entry.id).toBe(entry.title);
      // Its preview sample has a value for every word it shows (blank where the line is meant to close up).
      for (const name of entry.variables) expect(doc.samples[name], `${entry.id}: {${name}}`).toBeTypeOf("string");
      if (entry.set === null) expect([...words.variables].sort(), entry.id).toEqual([...entry.variables].sort());
      expect(doc.leavesAt !== null, entry.id).toBe(entry.lengthAdjustable);
      if (entry.untilHidden) expect(doc.leavesAt, entry.id).toBe(entry.exitMs);
      if (entry.sound !== null) expect(sounds.has(entry.sound), entry.id).toBe(true);
    }
  });

  it("is HTML the checker has nothing against, with no file in it and no strong flashing", () => {
    for (const doc of docs) {
      expect(animationFaults(animationText(doc)), doc.id).toEqual([]);
      expect(/url\((?!["']?(?:data:|#))|<img|<ss-video|<ss-sound/.test((doc as HtmlAnimation).html + (doc as HtmlAnimation).css), doc.id).toBe(false);
      const check = checkFlashing(doc);
      expect(check.ok, `${doc.id}: ${JSON.stringify(check.findings.filter((f) => f.strong))}`).toBe(true);
    }
  });

  it("makes a theme's alerts from the theme's own HTML, with the effects as tags after it", () => {
    for (const { id } of ALERT_SETS) {
      const { html, css } = themeHtml(id, "alert");
      for (const doc of docs.filter((d) => d.set === id)) {
        const text = animationText(doc);
        expect(text.html.startsWith(tidyHtml(html)), doc.id).toBe(true);
        expect(text.css.startsWith(tidyCss(css)), doc.id).toBe(true);
        expect(readAnimationTags(text.html).effects.length, doc.id).toBeGreaterThan(0);
        // Every value in it is one it is given.
        for (const name of animationTextVariables(Object.values((doc as HtmlAnimation).lines).join(" "))) expect(doc.samples, doc.id).toHaveProperty(name);
      }
    }
    // As the first of the four older sets has them: sparks round the card, and a light behind it.
    expect(readAnimationTags((docOf("marquee-follow") as HtmlAnimation).html).effects).toMatchObject([
      { kind: "light", at: 200, for: 2200, box: { x: 110, y: -122.24, width: 1700, height: 760 } },
      { kind: "sparks", count: 24, seed: 11, at: 300, for: 2200, box: { x: 80, y: -22.24, width: 1760, height: 560 } },
    ]);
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
});
