/**
 * Text and transitions (S-A01, and S-10's Big headline and Curtain wipe): names, a ticker, a
 * headline, a lower third, scene-change wipes and the two ad break countdowns. The words each shows are its "words" layer (its
 * main line). Accents follow the overlay's theme; names are in the built-in Nunito, the Stinger
 * and the headline in Bungee.
 */
import type { AnimationDocument, AnimationLayerInput, Colour, Paint } from "@showsteward/protocol";
import { BUNGEE, builtInDocument, entryFor, FULL_STAGE, kf, lightBurst, particles, r2, THEME, themeAt, withPresets, type LeafInput } from "./kit.js";
import { FONT, READABLE } from "./words.js";

/** The theme's accents, so names, the ticker and the lower third follow the overlay's theme. */
const PINK: Colour = THEME.accent;
const CYAN: Colour = THEME.accent2;

const doc = (id: string, parts: { layers: AnimationLayerInput[]; samples?: Record<string, string>; exitAt?: number }): AnimationDocument =>
  builtInDocument(entryFor(id), { layers: parts.layers, samples: parts.samples ?? {}, ...(parts.exitAt !== undefined ? { exitAt: parts.exitAt } : {}) });

/** A name that pops in, holds and fades. Can stay for a set time. */
function namePop(): AnimationDocument {
  const exitAt = 2500;
  return doc("name-pop", {
    exitAt,
    samples: { user: "PixelWarden" },
    layers: [
      withPresets(
        {
          type: "text",
          id: "words",
          name: "Name",
          x: 960,
          y: 540,
          width: 1600,
          height: 160,
          text: "{user}",
          font: { face: FONT, size: 128, weight: 900, letterSpacing: 0.01, lineHeight: 1.15 },
          colour: "#ffffff",
          shadow: { colour: themeAt("accent", 0.7), blur: 28, offsetX: 0, offsetY: 0 },
        },
        [
          { kind: "entrance", preset: "pop", at: 100, durationMs: 520, feel: "springy" },
          { kind: "exit", preset: "fade", at: exitAt, durationMs: 500 },
        ],
      ),
      particles({
        preset: "sparks",
        colours: ["#ffffff", PINK],
        count: 14,
        start: 200,
        end: 3000,
        box: { x: 960, y: 540, width: 1400, height: 360 },
        seed: 301,
        size: "small",
      }),
      lightBurst({ x: 960, y: 540, width: 1400, height: 520, colours: ["#ffffff33", themeAt("accent", 0.1), themeAt("accent", 0)], from: 100, end: 1600 }),
    ],
  });
}

/**
 * A strip along the bottom with the words scrolling past twice. The words box is wide enough for
 * about 130 characters; the player has no loop, so it plays for 30 seconds.
 */
function ticker(): AnimationDocument {
  const Y = 1022;
  const H = 76;
  const WORDS_W = 2400;
  const tab = 210;
  const pass = 15_000;
  const startX = 1940;
  const endX = tab - WORDS_W - 20;
  const scroll = [kf(400, [startX, Y]), kf(400 + pass - 400, [endX, Y]), kf(400 + pass - 399, [startX, Y]), kf(400 + 2 * pass - 800, [endX, Y])];
  const strip = { position: [kf(0, [960, Y + 140]), kf(400, [960, Y], "ease-out"), kf(29_500, [960, Y]), kf(30_000, [960, Y + 140], "ease-in-out")] };
  return doc("ticker", {
    layers: [
      {
        type: "group",
        id: "tab",
        name: "Tab",
        x: tab / 2,
        y: Y,
        width: tab,
        height: H,
        tracks: {
          position: [kf(0, [tab / 2, Y + 140]), kf(400, [tab / 2, Y], "ease-out"), kf(29_500, [tab / 2, Y]), kf(30_000, [tab / 2, Y + 140], "ease-in-out")],
        },
        children: [
          {
            type: "text",
            id: "tab-label",
            name: "Tab label",
            x: tab / 2,
            y: H / 2,
            width: tab - 20,
            height: H,
            text: "Info",
            font: { face: FONT, size: 30, weight: 800, letterSpacing: 0.18, lineHeight: 1.2 },
            colour: "#1a0a14",
            case: "upper",
            icon: { name: "sparkle", size: 28, gap: 10 },
          },
          {
            type: "shape",
            id: "tab-face",
            name: "Tab",
            shape: "rect",
            x: tab / 2,
            y: H / 2,
            width: tab,
            height: H,
            fill: {
              kind: "linear",
              angle: 90,
              stops: [
                { colour: PINK, at: 0 },
                { colour: "#ff8fc4", at: 1 },
              ],
            },
            glow: { colour: themeAt("accent", 0.5), blur: 16 },
          },
        ],
      },
      {
        type: "text",
        id: "words",
        name: "Words",
        x: startX,
        y: Y,
        width: WORDS_W,
        height: H,
        anchor: [0, 0.5],
        align: "left",
        text: "Back in five minutes · !mods for the mod list · Thanks for watching",
        font: { face: FONT, size: 36, weight: 600, lineHeight: 1.2 },
        colour: "#ffffff",
        tracks: { position: scroll },
      },
      {
        type: "shape",
        id: "edge",
        name: "Top edge",
        shape: "rect",
        x: 960,
        y: r2(Y - H / 2),
        width: 1920,
        height: 4,
        fill: {
          kind: "linear",
          angle: 90,
          stops: [
            { colour: PINK, at: 0 },
            { colour: CYAN, at: 1 },
          ],
        },
        tracks: {
          position: [
            kf(0, [960, r2(Y - H / 2 + 140)]),
            kf(400, [960, r2(Y - H / 2)], "ease-out"),
            kf(29_500, [960, r2(Y - H / 2)]),
            kf(30_000, [960, r2(Y - H / 2 + 140)], "ease-in-out"),
          ],
        },
      },
      {
        type: "shape",
        id: "strip",
        name: "Strip",
        shape: "rect",
        x: 960,
        y: Y,
        width: 1920,
        height: H,
        fill: {
          kind: "linear",
          angle: 180,
          stops: [
            { colour: "#1a1224eb", at: 0 },
            { colour: "#0c0a14f2", at: 1 },
          ],
        },
        tracks: strip,
      },
    ],
  });
}

/** A bright band that sweeps across and covers the whole screen at its middle, for scene changes. */
function wipe(): AnimationDocument {
  const band = (id: string, name: string, width: number, fill: Paint, lead: number, glow: { colour: Colour; blur: number } | null): AnimationLayerInput => ({
    type: "shape",
    id,
    name,
    shape: "rect",
    x: -1600,
    y: 540,
    width,
    height: 1700,
    rotation: 12,
    fill,
    ...(glow ? { glow } : {}),
    tracks: { position: [kf(0, [-1600 + lead, 540]), kf(1000, [3520 + lead, 540], "ease-in-out")] },
  });
  return doc("wipe", {
    layers: [
      band("edge-front", "Front edge", 36, { kind: "solid", colour: "#ffffff" }, 1340, { colour: themeAt("accent-2", 0.8), blur: 30 }),
      band("edge-back", "Back edge", 36, { kind: "solid", colour: "#ffffff" }, -1340, { colour: themeAt("accent", 0.8), blur: 30 }),
      band(
        "band",
        "Band",
        2700,
        {
          kind: "linear",
          angle: 90,
          stops: [
            { colour: themeAt("accent", 0), at: 0 },
            { colour: THEME.accent, at: 0.08 },
            { colour: "#8a5cff", at: 0.5 },
            { colour: THEME.accent2, at: 0.92 },
            { colour: themeAt("accent-2", 0), at: 1 },
          ],
        },
        0,
        null,
      ),
    ],
  });
}

/** Your name zooms through with light, over a soft cover at the middle for the scene change. */
function stinger(): AnimationDocument {
  const streak = (i: number): AnimationLayerInput => {
    const y = 140 + i * 115;
    const at = 120 + (i % 4) * 90;
    const left = i % 2 === 0;
    return {
      type: "shape",
      id: `streak-${i + 1}`,
      name: `Streak ${i + 1}`,
      shape: "rect",
      x: 0,
      y,
      width: 700,
      height: i % 3 === 0 ? 8 : 4,
      radius: 4,
      start: at,
      end: at + 700,
      fill: {
        kind: "linear",
        angle: left ? 90 : 270,
        stops: [
          { colour: "#ffffff00", at: 0 },
          { colour: i % 2 === 0 ? "#ffe6f4" : "#e6fdff", at: 1 },
        ],
      },
      glow: { colour: i % 2 === 0 ? themeAt("accent", 0.7) : themeAt("accent-2", 0.7), blur: 12 },
      tracks: { position: [kf(at, [left ? -400 : 2320, y]), kf(at + 700, [left ? 2320 : -400, y], "ease-in-out")] },
    };
  };
  return doc("stinger", {
    layers: [
      {
        type: "text",
        id: "words",
        name: "Words",
        x: 960,
        y: 540,
        width: 1700,
        height: 240,
        text: "SHOWSTEWARD",
        font: { face: BUNGEE, size: 170, weight: 400, italic: false, slant: 14, letterSpacing: 0.06, lineHeight: 1.15 },
        colour: "#ffffff",
        case: "upper",
        shadow: { colour: themeAt("accent", 0.9), blur: 36, offsetX: 0, offsetY: 0 },
        tracks: {
          scale: [kf(0, [0.25, 0.25]), kf(380, [1, 1], "ease-out"), kf(1100, [1.12, 1.12]), kf(1500, [3.2, 3.2], "ease-in-out")],
          opacity: [kf(0, 0), kf(200, 1, "ease-out"), kf(1200, 1), kf(1500, 0, "ease-in-out")],
        },
      },
      ...Array.from({ length: 8 }, (_, i) => streak(i)),
      lightBurst({ x: 960, y: 540, width: 2000, height: 1000, colours: ["#ffffff59", themeAt("accent", 0.2), themeAt("accent", 0)], from: 150, end: 1300 }),
      {
        type: "shape",
        id: "cover",
        name: "Cover",
        ...FULL_STAGE,
        shape: "rect",
        fill: {
          kind: "linear",
          angle: 120,
          stops: [
            { colour: "#2a0b2e", at: 0 },
            { colour: "#16092a", at: 0.5 },
            { colour: "#06223a", at: 1 },
          ],
        },
        tracks: { opacity: [kf(250, 0), kf(600, 0.94, "ease-out"), kf(950, 0.94), kf(1350, 0, "ease-in-out")] },
      },
    ],
  });
}

/** A name bar that slides in at the bottom left. Can stay for a set time. */
function lowerThird(): AnimationDocument {
  const exitAt = 5400;
  return doc("lower-third", {
    exitAt,
    samples: { user: "comedymonkey", message: "Speedrunning the whole trilogy" },
    layers: [
      {
        type: "group",
        id: "bar",
        name: "Name bar",
        x: 96,
        y: 960,
        width: 600,
        height: 110,
        anchor: [0, 1],
        fit: { padding: { top: 18, bottom: 20, left: 44, right: 48 }, minWidth: 420, maxWidth: 1200 },
        tracks: {
          position: [kf(0, [-1300, 960]), kf(650, [96, 960], "ease-out"), kf(exitAt, [96, 960]), kf(6000, [-1300, 960], "ease-in-out")],
          opacity: [kf(0, 0), kf(250, 1), kf(5800, 1), kf(6000, 0)],
        },
        children: [
          {
            type: "text",
            id: "words",
            name: "Name",
            x: 0,
            y: 0,
            width: 600,
            height: 70,
            flow: true,
            align: "left",
            text: "{user}",
            font: { face: FONT, size: 58, weight: 800, lineHeight: 1.15 },
            colour: "#ffffff",
          },
          withPresets(
            {
              type: "text",
              id: "message",
              name: "Message",
              x: 0,
              y: 0,
              width: 600,
              height: 40,
              flow: true,
              align: "left",
              spaceAbove: 2,
              text: "",
              font: { face: FONT, size: 30, weight: 500, lineHeight: 1.3 },
              colour: "#ffd6ea",
              overflow: "ellipsis",
              hideWhenBlank: true,
            },
            [{ kind: "entrance", preset: "fade", at: 650, durationMs: 400 }],
          ),
          {
            type: "shape",
            id: "accent",
            name: "Accent",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            anchor: [0, 0.5],
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: PINK, at: 0 },
                { colour: "#b388ff", at: 1 },
              ],
            },
            tracks: { scale: [kf(400, [0.022, 0]), kf(800, [0.022, 1], "ease-out")] },
          },
          {
            type: "shape",
            id: "bar-face",
            name: "Bar",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            radius: 10,
            fill: {
              kind: "linear",
              angle: 90,
              stops: [
                { colour: "#1c1226f2", at: 0 },
                { colour: "#0e0c16e6", at: 1 },
              ],
            },
            glow: { colour: "#00000080", blur: 20 },
          },
        ],
      },
    ],
  });
}

/**
 * S-10's Big headline ("Centre screen"): big words in the middle of the screen with an accent rule
 * drawn out under them and a smaller line below. Can stay for a set time.
 */
function bigHeadline(): AnimationDocument {
  const exitAt = 3500;
  const D = 4000;
  return doc("big-headline", {
    exitAt,
    samples: { user: "PixelWarden" },
    layers: [
      {
        type: "group",
        id: "headline",
        name: "Headline",
        x: 960,
        y: 540,
        width: 1200,
        height: 260,
        anchor: [0.5, 0.5],
        fit: { padding: { top: 24, bottom: 24, left: 40, right: 40 }, maxWidth: 1760 },
        tracks: {
          opacity: [kf(0, 0), kf(300, 1, "ease-out"), kf(exitAt, 1), kf(D, 0, "ease-in-out")],
          scale: [kf(0, [0.86, 0.86]), kf(450, [1, 1], "ease-out"), kf(exitAt, [1, 1]), kf(D, [1.04, 1.04], "ease-in-out")],
        },
        children: [
          {
            type: "text",
            id: "words",
            name: "Headline",
            x: 0,
            y: 0,
            width: 1100,
            height: 170,
            flow: true,
            text: "Big news",
            font: { face: BUNGEE, size: 150, weight: 400, letterSpacing: 0.02, lineHeight: 1.1 },
            colour: THEME.text,
            case: "upper",
            shadow: { colour: "#000000b3", blur: 26, offsetX: 0, offsetY: 6 },
          },
          withPresets(
            {
              type: "text",
              id: "message",
              name: "Line under it",
              x: 0,
              y: 0,
              width: 1100,
              height: 60,
              flow: true,
              spaceAbove: 34,
              text: "{user}",
              font: { face: FONT, size: 48, weight: 700, letterSpacing: 0.04, lineHeight: 1.25 },
              colour: THEME.accent2,
              shadow: READABLE,
              overflow: "ellipsis",
            },
            [{ kind: "entrance", preset: "fade", at: 500, durationMs: 400 }],
          ),
          {
            type: "shape",
            id: "rule",
            name: "Rule",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            // A band across the group's middle: under the headline, above the line under it.
            attach: { to: "group", inset: 0 },
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: themeAt("accent", 0), at: 0.66 },
                { colour: THEME.accent, at: 0.66 },
                { colour: THEME.accent, at: 0.685 },
                { colour: themeAt("accent", 0), at: 0.685 },
              ],
            },
            glow: { colour: themeAt("accent", 0.5), blur: 12 },
            tracks: { scale: [kf(250, [0, 1]), kf(750, [1, 1], "ease-out")] },
          },
        ],
      },
      lightBurst({ x: 960, y: 540, width: 1600, height: 700, colours: ["#ffffff26", themeAt("accent", 0.1), themeAt("accent", 0)], from: 100, end: 2400 }),
    ],
  });
}

/** One cinema curtain: four folds and a gold hem, closing from one side. */
function curtain(id: string, side: "left" | "right"): AnimationLayerInput {
  const W = 1000;
  const H = 1120;
  const fold = (i: number): LeafInput => ({
    type: "shape",
    id: `${id}-fold-${i + 1}`,
    name: `Fold ${i + 1}`,
    shape: "rect",
    x: r2(W / 8 + (i * W) / 4),
    y: H / 2,
    width: W / 4 + 2,
    height: H,
    fill: {
      kind: "linear",
      angle: 90,
      stops: [
        { colour: "#4a0812", at: 0 },
        { colour: "#9c1a2c", at: 0.3 },
        { colour: "#c9303f", at: 0.5 },
        { colour: "#9c1a2c", at: 0.7 },
        { colour: "#4a0812", at: 1 },
      ],
    },
  });
  const closed = side === "left" ? -20 : 940;
  const open = side === "left" ? -W - 20 : 1940;
  return {
    type: "group",
    id,
    name: side === "left" ? "Left curtain" : "Right curtain",
    x: closed,
    y: -20,
    width: W,
    height: H,
    anchor: [0, 0],
    tracks: {
      position: [kf(0, [open, -20]), kf(850, [closed, -20], "ease-in-out"), kf(1550, [closed, -20]), kf(2400, [open, -20], "ease-in-out")],
      scale: [kf(0, [0.9, 1]), kf(850, [1, 1], "ease-in-out"), kf(1550, [1, 1]), kf(2400, [0.9, 1], "ease-in-out")],
    },
    children: [
      {
        type: "shape",
        id: `${id}-hem`,
        name: "Hem",
        shape: "rect",
        x: W / 2,
        y: H - 16,
        width: W,
        height: 14,
        fill: {
          kind: "linear",
          angle: 180,
          stops: [
            { colour: "#ffe6a3", at: 0 },
            { colour: "#c9932a", at: 1 },
          ],
        },
      },
      fold(0),
      fold(1),
      fold(2),
      fold(3),
    ],
  };
}

/** Cinema curtains close across the screen and open again, for scene changes. */
function curtainWipe(): AnimationDocument {
  return doc("curtain-wipe", {
    layers: [
      {
        type: "group",
        id: "valance",
        name: "Valance",
        x: 960,
        y: 0,
        width: 1940,
        height: 130,
        anchor: [0.5, 0],
        tracks: { position: [kf(0, [960, -150]), kf(400, [960, 0], "ease-out"), kf(2100, [960, 0]), kf(2500, [960, -150], "ease-in-out")] },
        children: [
          {
            type: "shape",
            id: "fringe",
            name: "Fringe",
            shape: "line",
            x: 970,
            y: 118,
            width: 1940,
            height: 16,
            stroke: { colour: "#ffd166", width: 10, dash: "dotted" },
            glow: { colour: "#ffd16699", blur: 8 },
          },
          {
            type: "shape",
            id: "valance-face",
            name: "Valance",
            shape: "rect",
            x: 970,
            y: 58,
            width: 1940,
            height: 116,
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: "#5a0a16", at: 0 },
                { colour: "#a3182c", at: 0.7 },
                { colour: "#7a1020", at: 1 },
              ],
            },
            glow: { colour: "#00000099", blur: 24 },
          },
        ],
      },
      curtain("curtain-left", "left"),
      curtain("curtain-right", "right"),
    ],
  });
}

/**
 * Decision record 49's two for ad breaks: a bar that flies in from the right at the bottom of the
 * screen, counts down (the page ticks {ad_left}), and flies off the same way at zero.
 */
function adBar(id: "ad-starting" | "ad-playing", seconds: string): AnimationDocument {
  const entry = entryFor(id);
  const exitAt = entry.exitMs!;
  const [right, off, y] = [1824, 2840, 960];
  const line = { x: 0, y: 0, width: 600, flow: true, align: "left" as const };
  return doc(id, {
    exitAt,
    samples: { ad_left: seconds },
    layers: [
      {
        type: "group",
        id: "bar",
        name: "Bar",
        x: right,
        y,
        width: 600,
        height: 100,
        anchor: [1, 1],
        fit: { padding: { top: 20, bottom: 22, left: 46, right: 46 }, minWidth: 360, maxWidth: 900 },
        tracks: { position: [kf(0, [off, y]), kf(650, [right, y], "ease-out"), kf(exitAt, [right, y]), kf(entry.durationMs, [off, y], "ease-in-out")] },
        children: [
          {
            type: "text",
            id: "words",
            name: "Words",
            ...line,
            height: 60,
            text: entry.lines.main!.text,
            font: { face: FONT, size: 46, weight: 800, lineHeight: 1.2 },
            colour: "#ffffff",
          },
          {
            type: "text",
            id: "message",
            name: "Line under it",
            ...line,
            height: 38,
            spaceAbove: 2,
            text: "",
            font: { face: FONT, size: 28, weight: 500, lineHeight: 1.3 },
            colour: "#ffd6ea",
            overflow: "ellipsis",
            hideWhenBlank: true,
          },
          {
            type: "shape",
            id: "accent",
            name: "Accent",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            anchor: [0, 0.5],
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: PINK, at: 0 },
                { colour: CYAN, at: 1 },
              ],
            },
            tracks: { scale: [kf(400, [0.022, 0]), kf(800, [0.022, 1], "ease-out")] },
          },
          {
            type: "shape",
            id: "bar-face",
            name: "Bar face",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            radius: 10,
            fill: {
              kind: "linear",
              angle: 90,
              stops: [
                { colour: "#1c1226f2", at: 0 },
                { colour: "#0e0c16e6", at: 1 },
              ],
            },
            glow: { colour: "#00000080", blur: 20 },
          },
        ],
      },
    ],
  });
}

let cache: AnimationDocument[] | null = null;

/** The Text and transitions group, in the catalogue's order. */
export function textAndTransitionAnimations(): AnimationDocument[] {
  cache ??= [namePop(), ticker(), wipe(), stinger(), lowerThird(), bigHeadline(), curtainWipe(), adBar("ad-starting", "10"), adBar("ad-playing", "123")];
  return cache;
}
