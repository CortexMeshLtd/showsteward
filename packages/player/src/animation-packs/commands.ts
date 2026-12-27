/**
 * Command reactions (S-A01, O-05, O-06; S-14's Stand up, S-16's Wave): short reactions for chat
 * commands and rewards. The words each shows are its "words" layer (its main line), so a command
 * can change them. The big shouted words (HYPE, GG, FAIL, CLAP) are in the built-in Bungee, the
 * friendly ones in Nunito; HYPE's coloured copies, the party colours and Wave's card follow the
 * overlay's theme.
 */
import type { AnimationDocument, AnimationLayerInput, Colour } from "@showsteward/protocol";
import {
  BUNGEE,
  builtInDocument,
  CQW,
  entryFor,
  fadeInOut,
  FULL_STAGE,
  kf,
  lightBurst,
  particles,
  r2,
  THEME,
  themeAt,
  withPresets,
  type LeafInput,
} from "./kit.js";
import { FONT } from "./words.js";

const PARTY: Colour[] = [THEME.accent, THEME.accent2, "#ffd166", "#7dff9a", "#b388ff", "#ffffff"];

const doc = (id: string, layers: AnimationLayerInput[], samples: Record<string, string> = {}): AnimationDocument =>
  builtInDocument(entryFor(id), { layers, samples });

/** O-05: a huge HYPE, slanted as O-05 draws it (Bungee has no italic), with a pink and a cyan copy behind it, light rays and confetti. */
function hypeBurst(): AnimationDocument {
  const size = r2(16 * CQW);
  const hype = (id: string, name: string, colour: Colour, dx: number, dy: number, glow: Colour | null) =>
    withPresets(
      {
        type: "text",
        id,
        name,
        x: 960 + dx,
        y: 450 + dy,
        width: 1700,
        // O-05 tilts the word up a little.
        rotation: -4,
        height: r2(size * 1.1),
        text: "HYPE",
        font: { face: BUNGEE, size, weight: 400, italic: false, slant: 14, letterSpacing: 0.02, lineHeight: 1.1 },
        colour,
        ...(glow ? { shadow: { colour: glow, blur: r2(1.6 * CQW), offsetX: 0, offsetY: 0 } } : {}),
      },
      [
        { kind: "entrance", preset: "pop", at: 120, durationMs: 520, feel: "springy" },
        { kind: "emphasis", preset: "shake", at: 900, durationMs: 600, feel: "springy" },
        { kind: "exit", preset: "pop", at: 3400, durationMs: 600 },
      ],
    );
  const rays: LeafInput[] = Array.from({ length: 8 }, (_, i) => ({
    type: "shape",
    id: `ray-${i + 1}`,
    name: `Ray ${i + 1}`,
    shape: "rect",
    x: 1100,
    y: 1100,
    width: 2200,
    height: i % 2 === 0 ? 70 : 40,
    rotation: i * 22.5,
    fill: {
      kind: "linear",
      angle: 90,
      stops: [
        { colour: "#ffffff00", at: 0 },
        { colour: "#ffe6f447", at: 0.32 },
        { colour: "#ffffff00", at: 0.5 },
        { colour: "#e6fdff47", at: 0.68 },
        { colour: "#ffffff00", at: 1 },
      ],
    },
  }));
  return doc("hype-burst", [
    hype("hype", "HYPE", "#ffffff", 0, 0, "#ffffffb3"),
    hype("hype-pink", "HYPE accent", THEME.accent, r2(0.5 * CQW), r2(0.5 * CQW), null),
    hype("hype-cyan", "HYPE second accent", THEME.accent2, r2(1 * CQW), r2(1 * CQW), themeAt("accent-2", 0.6)),
    particles({
      preset: "confetti",
      id: "confetti",
      colours: PARTY,
      count: 220,
      start: 200,
      end: 4000,
      box: FULL_STAGE,
      from: "centre",
      seed: 201,
      fadeOutMs: 600,
    }),
    lightBurst({ x: 960, y: 450, width: 1700, height: 900, colours: ["#ffffff59", "#ff5fa82e", "#ff5fa800"], from: 150, end: 3600 }),
    {
      type: "group",
      id: "rays",
      name: "Light rays",
      x: 960,
      y: 450,
      width: 2200,
      height: 2200,
      tracks: {
        rotation: [kf(0, 0), kf(4000, 70)],
        opacity: fadeInOut(100, 500, 4000, 700, 0.9),
        scale: [kf(100, [0.6, 0.6]), kf(700, [1, 1], "ease-out")],
      },
      children: rays,
    },
  ]);
}

/** O-05: a mint GG stamp that slams down in the top right, tilted 8°. */
function ggStamp(): AnimationDocument {
  const MINT = "#b8ffcf";
  const x = 1920 * 0.95;
  const y = 1080 * 0.09;
  return doc("gg-stamp", [
    {
      type: "group",
      id: "stamp",
      name: "Stamp",
      x,
      y,
      width: 360,
      height: 220,
      anchor: [1, 0],
      rotation: 8,
      fit: { padding: { top: r2(0.6 * CQW), bottom: r2(0.6 * CQW), left: r2(2 * CQW), right: r2(2 * CQW) }, maxWidth: 1100 },
      tracks: {
        scale: [kf(0, [2.6, 2.6]), kf(240, [1, 1], "ease-out"), kf(300, [0.94, 0.94], "ease-out"), kf(420, [1, 1], "ease-out")],
        opacity: [kf(0, 0), kf(120, 1), kf(2050, 1), kf(2500, 0, "ease-in-out")],
        rotation: [kf(240, 8), kf(320, 4, "ease-out"), kf(420, 10, "ease-in-out"), kf(540, 8, "ease-in-out")],
      },
      children: [
        {
          type: "text",
          id: "words",
          name: "Words",
          x: 0,
          y: 0,
          width: 300,
          height: r2(9 * CQW),
          flow: true,
          text: "GG",
          font: { face: BUNGEE, size: r2(9 * CQW), weight: 400, lineHeight: 1 },
          colour: MINT,
          case: "upper",
          shadow: { colour: "#5fd38dcc", blur: r2(1.2 * CQW), offsetX: 0, offsetY: 0 },
        },
        {
          type: "shape",
          id: "ring",
          name: "Impact ring",
          shape: "rect",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          attach: { to: "group", inset: -6 },
          radius: r2(1.8 * CQW),
          stroke: { colour: "#b8ffcfb3", width: 4, dash: "solid" },
          tracks: { scale: [kf(240, [1, 1]), kf(800, [1.35, 1.5], "ease-out")], opacity: [kf(0, 0), kf(239, 0), kf(240, 0.9), kf(800, 0, "ease-out")] },
        },
        {
          type: "shape",
          id: "frame",
          name: "Frame",
          shape: "rect",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          attach: { to: "group", inset: 0 },
          radius: r2(1.4 * CQW),
          fill: { kind: "solid", colour: "#0b2a1a40" },
          stroke: { colour: MINT, width: r2(0.6 * CQW), dash: "solid" },
          glow: { colour: "#5fd38d99", blur: r2(1.6 * CQW) },
        },
      ],
    },
    particles({
      preset: "sparks",
      colours: [MINT, "#ffffff"],
      count: 10,
      start: 250,
      end: 2400,
      box: { x: 1640, y: 200, width: 560, height: 340 },
      seed: 211,
      size: "small",
    }),
  ]);
}

/** A pair of eyes on a mound that peeks up in the bottom-left corner, blinks and looks at the words. */
function lurk(): AnimationDocument {
  const eye = (id: string, x: number): LeafInput => ({
    type: "shape",
    id,
    name: "Eye",
    shape: "ellipse",
    x,
    y: 108,
    width: 62,
    height: 78,
    fill: { kind: "solid", colour: "#ffffff" },
    tracks: {
      scale: [
        kf(1500, [1, 1]),
        kf(1580, [1, 0.1], "ease-in-out"),
        kf(1680, [1, 1], "ease-in-out"),
        kf(2900, [1, 1]),
        kf(2980, [1, 0.1], "ease-in-out"),
        kf(3080, [1, 1], "ease-in-out"),
      ],
    },
  });
  const pupil = (id: string, x: number): LeafInput => ({
    type: "shape",
    id,
    name: "Pupil",
    shape: "ellipse",
    x,
    y: 116,
    width: 28,
    height: 34,
    fill: { kind: "solid", colour: "#14100c" },
    tracks: {
      position: [
        kf(600, [x - 10, 116]),
        kf(900, [x + 12, 112], "ease-in-out"),
        kf(2100, [x + 12, 112]),
        kf(2400, [x - 8, 118], "ease-in-out"),
        kf(2800, [x + 12, 112], "ease-in-out"),
      ],
      scale: [
        kf(1500, [1, 1]),
        kf(1580, [1, 0.1], "ease-in-out"),
        kf(1680, [1, 1], "ease-in-out"),
        kf(2900, [1, 1]),
        kf(2980, [1, 0.1], "ease-in-out"),
        kf(3080, [1, 1], "ease-in-out"),
      ],
    },
  });
  const leaf = (id: string, x: number, y: number, rotation: number, colour: string): LeafInput => ({
    type: "shape",
    id,
    name: "Leaf",
    shape: "ellipse",
    x,
    y,
    width: 110,
    height: 60,
    rotation,
    fill: { kind: "solid", colour },
  });
  const home: [number, number] = [190, 1100];
  const down: [number, number] = [190, 1380];
  return doc(
    "lurk",
    [
      {
        type: "group",
        id: "pill",
        name: "Words",
        x: 360,
        y: 990,
        width: 600,
        height: 80,
        anchor: [0, 0.5],
        fit: { padding: { top: 16, bottom: 16, left: 30, right: 30 }, maxWidth: 1400 },
        tracks: {
          opacity: [kf(900, 0), kf(1200, 1, "ease-out"), kf(3400, 1), kf(3800, 0, "ease-in-out")],
          scale: [kf(900, [0.85, 0.85]), kf(1250, [1, 1], "ease-out")],
        },
        children: [
          {
            type: "text",
            id: "words",
            name: "Words",
            x: 0,
            y: 0,
            width: 600,
            height: 50,
            flow: true,
            text: "{user} is lurking",
            font: { face: FONT, size: 40, weight: 700, lineHeight: 1.2 },
            colour: "#ffffff",
          },
          {
            type: "shape",
            id: "pill-face",
            name: "Pill",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            radius: 40,
            fill: { kind: "solid", colour: "#101814e0" },
            stroke: { colour: "#7dd69a99", width: 3, dash: "solid" },
            glow: { colour: "#00000066", blur: 18 },
          },
        ],
      },
      {
        type: "group",
        id: "peeker",
        name: "Peeking eyes",
        x: home[0],
        y: home[1],
        width: 380,
        height: 260,
        anchor: [0.5, 1],
        tracks: { position: [kf(0, down), kf(600, home, "ease-out"), kf(3400, home), kf(4000, down, "ease-in-out")] },
        children: [
          pupil("pupil-left", 158),
          pupil("pupil-right", 230),
          eye("eye-left", 158),
          eye("eye-right", 230),
          leaf("leaf-1", 70, 150, -30, "#3f7a4c"),
          leaf("leaf-2", 310, 150, 30, "#3f7a4c"),
          {
            type: "shape",
            id: "mound",
            name: "Bush",
            shape: "ellipse",
            x: 190,
            y: 200,
            width: 380,
            height: 240,
            fill: {
              kind: "radial",
              stops: [
                { colour: "#2f6a3c", at: 0 },
                { colour: "#245431", at: 0.7 },
                { colour: "#173a22", at: 1 },
              ],
            },
            glow: { colour: "#00000066", blur: 20 },
          },
        ],
      },
    ],
    { user: "mossy_owl" },
  );
}

/** O-06: water rises up the screen, a drop bounces in, and a reminder to drink. */
function waterBreak(): AnimationDocument {
  const waterTop = 1080 - 432;
  const wave = (i: number): LeafInput => {
    const x0 = 200 + i * 520;
    return {
      type: "shape",
      id: `wave-${i + 1}`,
      name: "Wave",
      shape: "ellipse",
      x: x0,
      y: 26,
      width: 380,
      height: 26,
      fill: {
        kind: "radial",
        stops: [
          { colour: "#e6f8ff66", at: 0 },
          { colour: "#e6f8ff00", at: 1 },
        ],
      },
      tracks: { position: [kf(0, [x0, 26]), kf(5000, [x0 + (i % 2 === 0 ? 260 : -260), 26], "linear")] },
    };
  };
  const dropGradient = (angle: number, from: string, to: string) => ({
    kind: "linear" as const,
    angle,
    stops: [
      { colour: from, at: 0 },
      { colour: to, at: 1 },
    ],
  });
  return doc(
    "water-break",
    [
      {
        type: "group",
        id: "titles",
        name: "Words",
        x: 960,
        y: r2(1080 * 0.42),
        width: 1200,
        height: 200,
        anchor: [0.5, 0],
        fit: { padding: { top: 0, bottom: 0, left: 0, right: 0 }, maxWidth: 1700 },
        tracks: {
          opacity: [kf(500, 0), kf(900, 1, "ease-out"), kf(4300, 1), kf(4800, 0, "ease-in-out")],
          scale: [kf(500, [0.9, 0.9]), kf(950, [1, 1], "ease-out")],
        },
        children: [
          {
            type: "text",
            id: "words",
            name: "Words",
            x: 0,
            y: 0,
            width: 1200,
            height: 100,
            flow: true,
            text: "Time for a drink",
            font: { face: FONT, size: r2(4.6 * CQW), weight: 800, lineHeight: 1.15 },
            colour: "#ffffff",
            shadow: { colour: "#001e50cc", blur: r2(1.4 * CQW), offsetX: 0, offsetY: r2(0.3 * CQW) },
          },
          withPresets(
            {
              type: "text",
              id: "message",
              name: "Message",
              x: 0,
              y: 0,
              width: 1200,
              height: 50,
              flow: true,
              spaceAbove: 8,
              text: "Courtesy of {user}",
              font: { face: FONT, size: r2(2 * CQW), weight: 600, lineHeight: 1.3 },
              colour: "#e6f8ff",
              shadow: { colour: "#001e50cc", blur: r2(1 * CQW), offsetX: 0, offsetY: r2(0.2 * CQW) },
              hideWhenBlank: true,
            },
            [{ kind: "entrance", preset: "fade", at: 1100, durationMs: 400 }],
          ),
        ],
      },
      {
        type: "group",
        id: "drop",
        name: "Drop",
        x: 960,
        y: r2(1080 * 0.16),
        width: 180,
        height: 200,
        anchor: [0.5, 0],
        tracks: {
          position: [
            kf(0, [960, -260]),
            kf(700, [960, r2(1080 * 0.16)], "bounce"),
            kf(3900, [960, r2(1080 * 0.16)]),
            kf(4500, [960, waterTop - 40], "ease-in-out"),
          ],
          opacity: [kf(4300, 1), kf(4500, 0, "ease-in-out")],
          rotation: [kf(900, 0), kf(1900, 4, "ease-in-out"), kf(2900, -4, "ease-in-out"), kf(3900, 0, "ease-in-out")],
        },
        children: [
          {
            type: "shape",
            id: "drop-shine",
            name: "Shine",
            shape: "ellipse",
            x: 64,
            y: 128,
            width: 24,
            height: 44,
            rotation: 20,
            fill: { kind: "solid", colour: "#ffffffaa" },
          },
          {
            type: "shape",
            id: "drop-tip",
            name: "Drop tip",
            shape: "rect",
            // A square as wide as the drop's radius, turned 45° with its lowest corner at the
            // circle's centre: its sides meet the circle as tangents, so the two make a teardrop.
            x: 90,
            y: r2(126 - 71 / Math.SQRT2),
            width: 71,
            height: 71,
            radius: 6,
            rotation: 45,
            fill: dropGradient(135, "#d6f5ff", "#7cc4ff"),
            glow: { colour: "#4aa8ff59", blur: 20 },
          },
          {
            type: "shape",
            id: "drop-body",
            name: "Drop",
            shape: "ellipse",
            x: 90,
            y: 126,
            width: 142,
            height: 142,
            fill: dropGradient(180, "#9fdcff", "#4aa8ff"),
            glow: { colour: "#4aa8ff59", blur: 20 },
          },
        ],
      },
      particles({
        preset: "sparks",
        colours: ["#bfefff", "#ffffff"],
        count: 22,
        start: 400,
        end: 4900,
        box: { x: 960, y: 420, width: 1800, height: 760 },
        seed: 221,
      }),
      {
        type: "group",
        id: "water",
        name: "Water",
        x: 960,
        y: 1080,
        width: 2000,
        height: 440,
        anchor: [0.5, 1],
        tracks: {
          position: [
            kf(0, [960, 1530]),
            kf(900, [960, 1080], "ease-out"),
            kf(1900, [960, 1092], "ease-in-out"),
            kf(2900, [960, 1076], "ease-in-out"),
            kf(3900, [960, 1088], "ease-in-out"),
            kf(4300, [960, 1080], "ease-in-out"),
            kf(5000, [960, 1530], "ease-in-out"),
          ],
        },
        children: [
          wave(0),
          wave(1),
          wave(2),
          wave(3),
          {
            type: "shape",
            id: "surface",
            name: "Surface",
            shape: "line",
            x: 1000,
            y: 8,
            width: 2000,
            height: 16,
            stroke: { colour: "#beebff8c", width: r2(0.3 * CQW), dash: "solid" },
            glow: { colour: "#beebff66", blur: 10 },
          },
          {
            type: "shape",
            id: "water-body",
            name: "Water",
            shape: "rect",
            x: 1000,
            y: 228,
            width: 2000,
            height: 440,
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: "#78d2ff00", at: 0 },
                { colour: "#46a0ff99", at: 1 },
              ],
            },
          },
        ],
      },
    ],
    { user: "PixelWarden" },
  );
}

/** A big red FAIL that drops in, shakes, and drops away. */
function fail(): AnimationDocument {
  const RED = "#ff3b4a";
  return doc("fail", [
    {
      type: "group",
      id: "stamp",
      name: "Stamp",
      x: 960,
      y: 520,
      width: 700,
      height: 260,
      rotation: -6,
      fit: { padding: { top: 6, bottom: 6, left: 48, right: 48 }, maxWidth: 1700 },
      tracks: {
        position: [kf(0, [960, -260]), kf(500, [960, 520], "bounce"), kf(1600, [960, 520]), kf(2000, [960, 760], "ease-in-out")],
        opacity: [kf(0, 0), kf(120, 1), kf(1600, 1), kf(2000, 0, "ease-in-out")],
        rotation: [
          kf(520, -6),
          kf(600, 0, "ease-in-out"),
          kf(680, -11, "ease-in-out"),
          kf(760, -2, "ease-in-out"),
          kf(840, -9, "ease-in-out"),
          kf(920, -6, "ease-in-out"),
          kf(1700, -6),
          kf(2000, 8, "ease-in-out"),
        ],
      },
      children: [
        {
          type: "text",
          id: "words",
          name: "Words",
          x: 0,
          y: 0,
          width: 600,
          height: 220,
          flow: true,
          text: "FAIL",
          font: { face: BUNGEE, size: 210, weight: 400, letterSpacing: 0.04, lineHeight: 1.05 },
          colour: RED,
          case: "upper",
          outline: { colour: "#ffffff", width: 6 },
          shadow: { colour: "#4a0008cc", blur: 24, offsetX: 0, offsetY: 8 },
        },
        {
          type: "shape",
          id: "frame",
          name: "Frame",
          shape: "rect",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          attach: { to: "group", inset: 0 },
          radius: 24,
          stroke: { colour: RED, width: 12, dash: "solid" },
          fill: { kind: "solid", colour: "#1a050859" },
          glow: { colour: "#ff3b4a66", blur: 22 },
        },
      ],
    },
    {
      type: "shape",
      id: "edges",
      name: "Red edges",
      ...FULL_STAGE,
      shape: "rect",
      fill: {
        kind: "radial",
        stops: [
          { colour: "#ff1f3000", at: 0 },
          { colour: "#ff1f3000", at: 0.7 },
          { colour: "#ff1f3024", at: 1 },
        ],
      },
      tracks: { opacity: fadeInOut(300, 350, 1900, 500) },
    },
  ]);
}

/** CLAP pulses three times, each with a ring of light and a burst of lines. */
function clap(): AnimationDocument {
  const GOLD = "#ffd166";
  const beats = [300, 1000, 1700];
  const ring = (i: number, at: number): AnimationLayerInput => ({
    type: "shape",
    id: `ring-${i + 1}`,
    name: `Ring ${i + 1}`,
    shape: "ellipse",
    x: 960,
    y: 540,
    width: 560,
    height: 560,
    start: at,
    end: at + 800,
    stroke: { colour: GOLD, width: 8, dash: "solid" },
    glow: { colour: "#ffd16699", blur: 18 },
    tracks: { scale: [kf(at, [0.5, 0.5]), kf(at + 800, [2.2, 2.2], "ease-out")], opacity: [kf(at, 0.9), kf(at + 800, 0, "ease-out")] },
  });
  const lines: LeafInput[] = Array.from({ length: 8 }, (_, i) => {
    const a = (i * 45 + 22.5) * (Math.PI / 180);
    return {
      type: "shape",
      id: `line-${i + 1}`,
      name: `Line ${i + 1}`,
      shape: "line",
      x: r2(450 + Math.cos(a) * 400),
      y: r2(300 + Math.sin(a) * 240),
      width: 110,
      height: 12,
      rotation: r2((Math.atan2(Math.sin(a) * 240, Math.cos(a) * 400) * 180) / Math.PI),
      stroke: { colour: "#ffffff", width: 7, dash: "solid" },
      glow: { colour: "#ffd166b3", blur: 10 },
    };
  });
  const pulse = (k: number) =>
    beats.flatMap((at, i) => (i === 0 ? [] : [kf(at - 1, [1, 1]), kf(at + 90, [k, k], "ease-out"), kf(at + 300, [1, 1], "ease-in-out")]));
  return doc("clap", [
    withPresets(
      {
        type: "text",
        id: "words",
        name: "Words",
        x: 960,
        y: 540,
        width: 1400,
        height: 230,
        text: "CLAP",
        font: { face: BUNGEE, size: 190, weight: 400, italic: false, slant: 14, letterSpacing: 0.06, lineHeight: 1.1 },
        colour: GOLD,
        case: "upper",
        shadow: { colour: "#ff8a1fb3", blur: 30, offsetX: 0, offsetY: 0 },
        tracks: {
          scale: [
            kf(beats[0]! - 300, [0.3, 0.3]),
            kf(beats[0]! + 90, [1.18, 1.18], "ease-out"),
            kf(beats[0]! + 300, [1, 1], "ease-in-out"),
            ...pulse(1.18),
            kf(2600, [1, 1]),
            kf(3000, [1.25, 1.25], "ease-out"),
          ],
        },
      },
      [
        { kind: "entrance", preset: "fade", at: 0, durationMs: 250 },
        { kind: "exit", preset: "fade", at: 2600, durationMs: 400 },
      ],
    ),
    {
      type: "group",
      id: "burst-lines",
      name: "Burst lines",
      x: 960,
      y: 540,
      width: 900,
      height: 600,
      tracks: {
        opacity: beats.flatMap((at) => [kf(at - 1, 0), kf(at + 60, 1, "ease-out"), kf(at + 420, 0, "ease-out")]),
        scale: beats.flatMap((at) => [kf(at - 1, [0.85, 0.85]), kf(at + 420, [1.15, 1.15], "ease-out")]),
      },
      children: lines,
    },
    ...beats.map((at, i) => ring(i, at)),
    particles({
      preset: "sparks",
      colours: [GOLD, "#ffffff"],
      count: 18,
      start: 250,
      end: 2900,
      box: { x: 960, y: 540, width: 1300, height: 600 },
      seed: 231,
      size: "small",
    }),
  ]);
}

/** A stick figure stretches above a card reminding everyone to stand up. */
function standUp(): AnimationDocument {
  const GREEN = "#7dff9a";
  const limb = (id: string, name: string, x: number, y: number, length: number, anchor: [number, number], frames: [number, number][]): LeafInput => ({
    type: "shape",
    id,
    name,
    shape: "line",
    x,
    y,
    width: length,
    height: 14,
    anchor,
    rotation: frames[0]![1],
    stroke: { colour: "#ffffff", width: 11, dash: "solid" },
    glow: { colour: "#7dff9a99", blur: 12 },
    tracks: { rotation: frames.map(([t, v], i) => kf(t, v, i === 0 ? "linear" : "ease-in-out")) },
  });
  // Arms start down and out, then reach up and sway (a left arm turns one way, a right arm the other).
  const sway = (base: number, k: number): [number, number][] => [
    [800, base],
    [1400, base + 100 * k],
    [2100, base + 88 * k],
    [2700, base + 106 * k],
    [3300, base + 88 * k],
    [3900, base + 100 * k],
  ];
  return doc(
    "stand-up",
    [
      {
        type: "group",
        id: "card",
        name: "Card",
        x: 960,
        y: 690,
        width: 900,
        height: 200,
        anchor: [0.5, 0],
        fit: { padding: { top: 30, bottom: 32, left: 56, right: 56 }, maxWidth: 1500 },
        tracks: {
          position: [kf(0, [960, 1200]), kf(700, [960, 690], "ease-out"), kf(4400, [960, 690]), kf(5000, [960, 1200], "ease-in-out")],
          opacity: [kf(0, 0), kf(300, 1), kf(4600, 1), kf(5000, 0)],
        },
        children: [
          {
            type: "text",
            id: "words",
            name: "Words",
            x: 0,
            y: 0,
            width: 800,
            height: 80,
            flow: true,
            text: "Stand up and stretch",
            font: { face: FONT, size: 70, weight: 800, lineHeight: 1.15 },
            colour: "#ffffff",
          },
          {
            type: "text",
            id: "message",
            name: "Message",
            x: 0,
            y: 0,
            width: 800,
            height: 50,
            flow: true,
            spaceAbove: 8,
            text: "Thanks, {user}",
            font: { face: FONT, size: 36, weight: 600, lineHeight: 1.3 },
            colour: "#c9ffd6",
            overflow: "wrap",
            maxLines: 2,
            hideWhenBlank: true,
          },
          {
            type: "shape",
            id: "card-face",
            name: "Card",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            radius: 36,
            fill: {
              kind: "linear",
              angle: 180,
              stops: [
                { colour: "#13261bf0", at: 0 },
                { colour: "#0b1711f0", at: 1 },
              ],
            },
            stroke: { colour: GREEN, width: 4, dash: "solid" },
            glow: { colour: "#7dff9a59", blur: 28 },
          },
        ],
      },
      {
        type: "group",
        id: "figure",
        name: "Stretching figure",
        x: 960,
        y: 660,
        width: 240,
        height: 300,
        anchor: [0.5, 1],
        tracks: {
          position: [kf(200, [960, 1200]), kf(900, [960, 660], "ease-out"), kf(4400, [960, 660]), kf(5000, [960, 1200], "ease-in-out")],
          rotation: [kf(1400, 0), kf(2100, -6, "ease-in-out"), kf(2700, 6, "ease-in-out"), kf(3300, -6, "ease-in-out"), kf(3900, 0, "ease-in-out")],
          opacity: [kf(200, 0), kf(500, 1), kf(4600, 1), kf(5000, 0)],
        },
        children: [
          {
            type: "shape",
            id: "head",
            name: "Head",
            shape: "ellipse",
            x: 120,
            y: 50,
            width: 60,
            height: 60,
            fill: { kind: "solid", colour: "#ffffff" },
            glow: { colour: "#7dff9a99", blur: 12 },
          },
          limb("body", "Body", 120, 86, 120, [0, 0.5], [[0, 90]]),
          limb("arm-left", "Arm", 120, 104, 92, [0, 0.5], sway(150, 1)),
          limb("arm-right", "Arm", 120, 104, 92, [0, 0.5], sway(30, -1)),
          limb("leg-left", "Leg", 120, 204, 100, [0, 0.5], [[0, 115]]),
          limb("leg-right", "Leg", 120, 204, 100, [0, 0.5], [[0, 65]]),
        ],
      },
      particles({
        preset: "sparks",
        colours: [GREEN, "#ffffff"],
        count: 14,
        start: 900,
        end: 4800,
        box: { x: 960, y: 640, width: 1300, height: 600 },
        seed: 241,
        size: "small",
      }),
    ],
    { user: "PixelWarden" },
  );
}

/** S-16's Wave: a hand waves hello beside a card with the viewer's name, in the bottom-left corner. */
function wave(): AnimationDocument {
  const SKIN = "#ffcf4d";
  const SHADE = "#f0b52e";
  const y = 1000;
  const cardX = 214;
  const handX = 120;
  const slide = (x: number) => [kf(0, [x - 760, y]), kf(600, [x, y], "ease-out"), kf(3400, [x, y]), kf(4000, [x - 1500, y], "ease-in-out")];
  const finger = (i: number, x: number, height: number): LeafInput => ({
    type: "shape",
    id: `finger-${i + 1}`,
    name: `Finger ${i + 1}`,
    shape: "rect",
    x,
    y: r2(112 - height / 2),
    width: 28,
    height,
    radius: 14,
    fill: { kind: "solid", colour: i % 2 === 0 ? SKIN : SHADE },
  });
  // Swings from the wrist: five quick waves, then rests.
  const swing = [
    kf(500, 0),
    ...[0, 1, 2, 3, 4].flatMap((n) => [kf(700 + n * 420, 18, "ease-in-out"), kf(910 + n * 420, -12, "ease-in-out")]),
    kf(3100, 0, "ease-in-out"),
  ];
  return doc(
    "wave",
    [
      {
        type: "group",
        id: "hand",
        name: "Waving hand",
        x: handX,
        y,
        width: 170,
        height: 210,
        anchor: [0.5, 1],
        tracks: { position: slide(handX), rotation: swing, opacity: [kf(0, 0), kf(250, 1), kf(3700, 1), kf(4000, 0)] },
        children: [
          finger(0, 44, 92),
          finger(1, 74, 108),
          finger(2, 104, 104),
          finger(3, 134, 86),
          {
            type: "shape",
            id: "thumb",
            name: "Thumb",
            shape: "rect",
            x: 26,
            y: 150,
            width: 30,
            height: 78,
            radius: 15,
            rotation: -38,
            fill: { kind: "solid", colour: SKIN },
          },
          {
            type: "shape",
            id: "palm",
            name: "Palm",
            shape: "rect",
            x: 90,
            y: 158,
            width: 124,
            height: 104,
            radius: 44,
            fill: { kind: "solid", colour: SKIN },
            glow: { colour: "#00000066", blur: 16 },
          },
        ],
      },
      {
        type: "group",
        id: "card",
        name: "Card",
        x: cardX,
        y,
        width: 700,
        height: 100,
        anchor: [0, 1],
        fit: { padding: { top: 20, bottom: 20, left: 32, right: 40 }, maxWidth: 1300 },
        tracks: { position: slide(cardX), opacity: [kf(0, 0), kf(250, 1), kf(3700, 1), kf(4000, 0)] },
        children: [
          {
            type: "text",
            id: "words",
            name: "Words",
            x: 0,
            y: 0,
            width: 600,
            height: 60,
            flow: true,
            text: "Hi {user}, welcome in",
            font: { face: FONT, size: 46, weight: 700, lineHeight: 1.25 },
            colour: THEME.text,
          },
          {
            type: "shape",
            id: "card-face",
            name: "Card",
            shape: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            attach: { to: "group", inset: 0 },
            radius: 28,
            fill: { kind: "solid", colour: themeAt("card", 0.92) },
            stroke: { colour: THEME.accent, width: 3, dash: "solid" },
            glow: { colour: "#00000080", blur: 22 },
          },
        ],
      },
      particles({
        preset: "sparks",
        colours: [SKIN, "#ffffff", THEME.accent],
        count: 10,
        start: 500,
        end: 3800,
        box: { x: 480, y: 940, width: 900, height: 220 },
        seed: 251,
        size: "small",
      }),
    ],
    { user: "PixelWarden" },
  );
}

let cache: AnimationDocument[] | null = null;

/** The Command reactions group, in the catalogue's order. */
export function commandAnimations(): AnimationDocument[] {
  cache ??= [hypeBurst(), ggStamp(), lurk(), waterBreak(), fail(), clap(), standUp(), wave()];
  return cache;
}
