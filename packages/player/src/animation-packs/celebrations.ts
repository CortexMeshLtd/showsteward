/**
 * Celebrations (S-A01's eight, and S-10's Heart shower): full-screen effects with a name in the
 * middle. Each has the alert card's three lines (a small line, the name, a message), the small line
 * and message empty and hidden until an alert or command gives them words, so any celebration can
 * play for an alert. Party colours and the light behind the name use the theme's accents, so they
 * follow the overlay's theme (S-A05 "Match my theme"); the name is in the built-in Nunito.
 */
import type { AnimationDocument, AnimationLayerInput, Colour } from "@showsteward/protocol";
import { builtInDocument, entryFor, fadeInOut, FULL_STAGE, kf, lightBurst, mix, particles, r2, THEME, themeAt } from "./kit.js";
import { centreWords } from "./words.js";

/** Party colours: the theme's two accents with gold, green, violet and white. */
const PARTY: Colour[] = [THEME.accent, THEME.accent2, "#ffd166", "#7dff9a", "#b388ff", "#ffffff"];
const VOLLEY: Colour[] = ["#ffd166", THEME.accent, THEME.accent2, "#ffffff"];
/** A soft light in the theme's accent. */
const ACCENT_BURST: [Colour, Colour, Colour] = ["#ffffff40", themeAt("accent", 0.12), themeAt("accent", 0)];
const GOLD = ["#ffd166", "#ffe6a3", "#f5b942", "#fff4d6", "#e0a526"];
const HEARTS = ["#ff5f8f", "#ff8fb1", "#ff3d6e", "#ffc2d4", "#e8456b"];
const SAMPLES = { user: "PixelWarden" };

const doc = (id: string, layers: AnimationLayerInput[]): AnimationDocument => builtInDocument(entryFor(id), { layers, samples: SAMPLES });

function confettiBurst(): AnimationDocument {
  return doc("confetti-burst", [
    centreWords({ title: "{user}", at: 250, out: 3800 }),
    particles({
      preset: "confetti",
      id: "confetti",
      colours: PARTY,
      count: 300,
      start: 150,
      end: 3000,
      box: FULL_STAGE,
      from: "corners",
      size: "large",
      seed: 101,
      fadeOutMs: 500,
    }),
    particles({
      preset: "confetti",
      id: "confetti-2",
      name: "Second burst",
      colours: PARTY,
      count: 220,
      start: 1300,
      end: 4000,
      box: FULL_STAGE,
      from: "bottom",
      seed: 103,
      fadeOutMs: 600,
    }),
    particles({
      preset: "sparks",
      colours: ["#ffffff", "#ffd166"],
      count: 18,
      start: 400,
      end: 3700,
      box: { x: 960, y: 520, width: 1300, height: 420 },
      seed: 102,
      size: "small",
    }),
    lightBurst({ x: 960, y: 520, width: 1500, height: 700, colours: ACCENT_BURST, from: 200, end: 2600 }),
  ]);
}

function fireworks(): AnimationDocument {
  return doc("fireworks", [
    centreWords({ title: "{user}", at: 700, out: 6200, emphasis: [{ kind: "emphasis", preset: "pop", at: 2900, durationMs: 500 }] }),
    // A volley is over in about two seconds, so four overlap to fill the time.
    particles({ preset: "fireworks", id: "fireworks", colours: PARTY, count: 300, start: 0, end: 2600, box: FULL_STAGE, seed: 111 }),
    particles({
      preset: "fireworks",
      id: "fireworks-2",
      name: "Second volley",
      colours: VOLLEY,
      count: 220,
      start: 1500,
      end: 4000,
      box: FULL_STAGE,
      seed: 112,
    }),
    particles({ preset: "fireworks", id: "fireworks-3", name: "Third volley", colours: PARTY, count: 260, start: 3000, end: 5500, box: FULL_STAGE, seed: 113 }),
    particles({
      preset: "fireworks",
      id: "fireworks-4",
      name: "Last volley",
      colours: ["#ffd166", "#ffffff", THEME.accent],
      count: 300,
      start: 4300,
      end: 6500,
      box: FULL_STAGE,
      seed: 114,
      fadeOutMs: 300,
    }),
    lightBurst({ x: 960, y: 520, width: 1600, height: 760, colours: ["#ffffff33", "#b388ff1a", "#b388ff00"], from: 700, end: 3400 }),
  ]);
}

/** A balloon on a string: a shaded body, a shine and a string, rising past the name. */
function balloon(i: number, x: number, delay: number, rise: number, colour: string): AnimationLayerInput {
  const W = 150;
  const drift = (i % 2 === 0 ? 1 : -1) * (30 + (i % 3) * 20);
  const top = 1180;
  const gone = -460;
  const sway = Array.from({ length: Math.floor(rise / 1000) + 1 }, (_, n) => kf(delay + n * 1000, n % 2 === 0 ? -5 : 5, "ease-in-out"));
  return {
    type: "group",
    id: `balloon-${i + 1}`,
    name: `Balloon ${i + 1}`,
    x,
    y: top,
    width: W,
    height: 430,
    anchor: [0.5, 0],
    tracks: {
      position: [kf(delay, [x, top]), kf(delay + rise * 0.5, [x + drift, r2((top + gone) / 2)], "linear"), kf(delay + rise, [x, gone], "linear")],
      rotation: sway,
    },
    children: [
      {
        type: "shape",
        id: `shine-${i + 1}`,
        name: "Shine",
        shape: "ellipse",
        x: 50,
        y: 52,
        width: 28,
        height: 46,
        rotation: 25,
        fill: { kind: "solid", colour: "#ffffff70" },
      },
      {
        type: "shape",
        id: `body-${i + 1}`,
        name: "Balloon",
        shape: "ellipse",
        x: W / 2,
        y: 90,
        width: 140,
        height: 172,
        fill: {
          kind: "radial",
          stops: [
            { colour: mix(colour, "#ffffff", 0.35), at: 0 },
            { colour, at: 0.65 },
            { colour: mix(colour, "#000000", 0.25), at: 1 },
          ],
        },
        glow: { colour: "#00000040", blur: 14 },
      },
      {
        type: "shape",
        id: `string-${i + 1}`,
        name: "String",
        shape: "line",
        x: W / 2,
        y: 176,
        width: 250,
        height: 6,
        anchor: [0, 0.5],
        rotation: 90,
        stroke: { colour: "#ffffffb3", width: 2, dash: "solid" },
      },
    ],
  };
}

function balloonRise(): AnimationDocument {
  const xs = [190, 430, 650, 870, 1070, 1290, 1510, 1740];
  const delays = [600, 0, 1300, 300, 900, 150, 1600, 450];
  const rises = [4700, 5000, 4500, 4900, 4600, 5100, 4400, 4800];
  const colours = ["#ff5fa8", "#5ff3ff", "#ffd166", "#7dff9a", "#b388ff", "#ff8a5c", "#ff5fa8", "#5ff3ff"];
  return doc("balloon-rise", [
    centreWords({ title: "{user}", at: 900, out: 6700 }),
    ...xs.map((x, i) => balloon(i, x, delays[i] ?? 0, rises[i] ?? 4800, colours[i] ?? "#ff5fa8")),
    particles({
      preset: "sparks",
      colours: ["#ffffff", "#ffd166"],
      count: 16,
      start: 900,
      end: 6600,
      box: { x: 960, y: 520, width: 1300, height: 420 },
      seed: 121,
      size: "small",
    }),
  ]);
}

/** A spotlight beam hanging from (x, y), swept by its rotation track. */
function beam(id: string, x: number, sweep: readonly [number, number, number]): AnimationLayerInput {
  return {
    type: "shape",
    id,
    name: "Spotlight",
    shape: "rect",
    x,
    y: -80,
    width: 240,
    height: 1150,
    anchor: [0.5, 0],
    // Brightest just before the name, fading out at the tip so the beam has no hard end.
    fill: {
      kind: "linear",
      angle: 180,
      stops: [
        { colour: "#fff6d81a", at: 0 },
        { colour: "#fff6d84d", at: 0.65 },
        { colour: "#fff6d840", at: 0.85 },
        { colour: "#fff6d800", at: 1 },
      ],
    },
    glow: { colour: "#fff6d840", blur: 40 },
    tracks: {
      rotation: [kf(0, sweep[0]), kf(1000, sweep[1], "ease-in-out"), kf(1900, sweep[2], "ease-in-out")],
      opacity: [kf(0, 0), kf(300, 1, "ease-out"), kf(2900, 1), kf(3400, 0, "ease-in-out")],
    },
  };
}

function spotlightSweep(): AnimationDocument {
  // Each beam ends pointing at the name (960, 560) from its lamp, 80 px above a top corner.
  const aim = r2((Math.atan2(660, 640) * 180) / Math.PI);
  return doc("spotlight-sweep", [
    centreWords({ title: "{user}", at: 1800, out: 3400, nameColour: "#fff6d8" }),
    particles({
      preset: "sparks",
      colours: ["#fff6d8", "#ffd166"],
      count: 16,
      start: 1900,
      end: 3400,
      box: { x: 960, y: 540, width: 1100, height: 380 },
      seed: 131,
      size: "small",
    }),
    {
      type: "shape",
      id: "pool",
      name: "Pool of light",
      shape: "ellipse",
      x: 960,
      y: 600,
      width: 1100,
      height: 420,
      fill: {
        kind: "radial",
        stops: [
          { colour: "#fff6d859", at: 0 },
          { colour: "#fff6d81f", at: 0.55 },
          { colour: "#fff6d800", at: 1 },
        ],
      },
      tracks: { opacity: fadeInOut(1700, 500, 3400, 500), scale: [kf(1700, [0.7, 0.7]), kf(2300, [1, 1], "ease-out")] },
    },
    beam("beam-left", 300, [35, -20, -aim]),
    beam("beam-right", 1620, [-35, 20, aim]),
  ]);
}

/** A party cannon in a bottom corner, pointing in. */
function cannon(id: string, x: number, angle: number): AnimationLayerInput {
  const off = x < 960 ? -260 : 260;
  return {
    type: "group",
    id,
    name: "Cannon",
    x,
    y: 1030,
    width: 240,
    height: 110,
    rotation: angle,
    tracks: {
      position: [kf(0, [x + off, 1130]), kf(350, [x, 1030], "ease-out"), kf(4400, [x, 1030]), kf(5000, [x + off, 1130], "ease-in-out")],
      scale: [
        kf(380, [1, 1]),
        kf(450, [0.88, 1.08], "ease-out"),
        kf(700, [1, 1], "elastic"),
        kf(2380, [1, 1]),
        kf(2450, [0.88, 1.08], "ease-out"),
        kf(2700, [1, 1], "elastic"),
      ],
    },
    children: [
      {
        type: "shape",
        id: `${id}-rim`,
        name: "Rim",
        shape: "ellipse",
        x: x < 960 ? 222 : 18,
        y: 55,
        width: 34,
        height: 104,
        fill: { kind: "solid", colour: "#2a1830" },
        stroke: { colour: "#ffd166", width: 5, dash: "solid" },
      },
      {
        type: "shape",
        id: `${id}-barrel`,
        name: "Barrel",
        shape: "rect",
        x: 120,
        y: 55,
        width: 220,
        height: 92,
        radius: 30,
        fill: {
          kind: "linear",
          angle: 180,
          stops: [
            { colour: "#ff8fc4", at: 0 },
            { colour: "#ff5fa8", at: 0.45 },
            { colour: "#a8346c", at: 1 },
          ],
        },
        stroke: { colour: "#ffd166", width: 4, dash: "solid" },
        glow: { colour: "#00000066", blur: 16 },
      },
    ],
  };
}

function streamerCannons(): AnimationDocument {
  return doc("streamer-cannons", [
    centreWords({ title: "{user}", at: 700, out: 4800 }),
    cannon("cannon-left", 120, -38),
    cannon("cannon-right", 1800, 38),
    particles({ preset: "streamers", id: "streamers", colours: PARTY, count: 140, start: 400, end: 3200, box: FULL_STAGE, seed: 141, fadeOutMs: 400 }),
    particles({
      preset: "streamers",
      id: "streamers-2",
      name: "Second volley",
      colours: PARTY,
      count: 140,
      start: 2400,
      end: 5000,
      box: FULL_STAGE,
      seed: 143,
      fadeOutMs: 500,
    }),
    particles({
      preset: "confetti",
      id: "confetti",
      colours: PARTY,
      count: 180,
      start: 420,
      end: 5000,
      box: FULL_STAGE,
      from: "corners",
      seed: 142,
      fadeOutMs: 600,
    }),
  ]);
}

function goldRain(): AnimationDocument {
  return doc("gold-rain", [
    centreWords({ title: "{user}", at: 300, out: 4300, nameColour: "#ffd166", labelColour: "#ffe6a3", shadow: { colour: "#3a2400cc", blur: 18, offsetY: 4 } }),
    particles({
      preset: "confetti",
      id: "gold-rain",
      name: "Gold rain",
      colours: GOLD,
      count: 260,
      start: 0,
      end: 4500,
      box: FULL_STAGE,
      from: "top",
      seed: 151,
      fadeOutMs: 700,
    }),
    particles({ preset: "sparks", colours: ["#fff4d6", "#ffd166"], count: 26, start: 300, end: 4400, box: FULL_STAGE, seed: 152 }),
    lightBurst({ x: 960, y: 520, width: 1500, height: 700, colours: ["#ffd16640", "#f5b9421f", "#f5b94200"], from: 250, end: 3200 }),
  ]);
}

function heartFlood(): AnimationDocument {
  return doc("heart-flood", [
    centreWords({ title: "{user}", at: 400, out: 3800, nameColour: "#ffffff", labelColour: "#ffc2d4", shadow: { colour: "#5a0020b3", blur: 18, offsetY: 4 } }),
    particles({
      preset: "hearts",
      id: "hearts",
      colours: HEARTS,
      count: 140,
      start: 0,
      end: 4000,
      box: FULL_STAGE,
      from: "bottom",
      speed: "fast",
      seed: 161,
      fadeOutMs: 600,
    }),
    lightBurst({ x: 960, y: 540, width: 1600, height: 760, colours: ["#ff8fb140", "#ff5f8f1f", "#ff5f8f00"], from: 300, end: 3400 }),
  ]);
}

function grandFinale(): AnimationDocument {
  return doc("grand-finale", [
    centreWords({ title: "{user}", at: 500, out: 8700, emphasis: [{ kind: "emphasis", preset: "pop", at: 3000, durationMs: 500 }] }),
    particles({ preset: "finale", id: "finale", colours: PARTY, count: 300, start: 0, end: 3800, box: FULL_STAGE, seed: 171 }),
    particles({ preset: "fireworks", id: "fireworks", colours: VOLLEY, count: 300, start: 1800, end: 4400, box: FULL_STAGE, seed: 172 }),
    particles({ preset: "streamers", id: "streamers", colours: PARTY, count: 120, start: 3600, end: 6400, box: FULL_STAGE, seed: 173, fadeOutMs: 500 }),
    particles({ preset: "fireworks", id: "fireworks-2", name: "Last volley", colours: PARTY, count: 300, start: 5200, end: 7600, box: FULL_STAGE, seed: 175 }),
    particles({
      preset: "confetti",
      id: "confetti",
      colours: PARTY,
      count: 260,
      start: 5600,
      end: 9000,
      box: FULL_STAGE,
      from: "top",
      seed: 174,
      fadeOutMs: 800,
    }),
    lightBurst({ x: 960, y: 520, width: 1700, height: 800, colours: ACCENT_BURST, from: 500, end: 3600 }),
  ]);
}

/** S-10's Heart shower: hearts fall gently from the top over the name ("Falls from the top"). */
function heartShower(): AnimationDocument {
  return doc("heart-shower", [
    centreWords({ title: "{user}", at: 500, out: 4300, labelColour: "#ffc2d4", shadow: { colour: "#5a0020b3", blur: 18, offsetY: 4 } }),
    particles({
      preset: "hearts",
      id: "hearts",
      colours: HEARTS,
      count: 90,
      start: 0,
      end: 4500,
      box: FULL_STAGE,
      from: "top",
      size: "large",
      speed: "slow",
      seed: 181,
      fadeOutMs: 700,
    }),
    particles({
      preset: "hearts",
      id: "hearts-far",
      name: "Hearts far away",
      colours: HEARTS,
      count: 70,
      start: 300,
      end: 4500,
      box: FULL_STAGE,
      from: "top",
      size: "small",
      speed: "slow",
      seed: 182,
      fadeOutMs: 700,
    }),
    lightBurst({ x: 960, y: 520, width: 1500, height: 700, colours: ["#ffc2d433", "#ff8fb114", "#ff8fb100"], from: 400, end: 3600 }),
  ]);
}

let cache: AnimationDocument[] | null = null;

/** The Celebrations group, in the catalogue's order. */
export function celebrationAnimations(): AnimationDocument[] {
  cache ??= [confettiBurst(), fireworks(), balloonRise(), spotlightSweep(), streamerCannons(), goldRain(), heartFlood(), grandFinale(), heartShower()];
  return cache;
}
