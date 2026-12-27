/** The small game on the theme page's telly (S-O50): Pip runs, jumps crates and catches coins, drawn in squares. Nothing in it is anybody else's. */
import { mix } from "./colours.js";

const W = 384;
const H = 216;
const FLOOR = 176;

interface Scene {
  readonly name: string;
  readonly sky: readonly [string, string, string, string];
  readonly sun: string | null;
  readonly far: string;
  readonly hill: string;
  readonly near: string;
  readonly top: string;
  readonly soil: string;
  readonly soilDark: string;
  readonly cloud: string | null;
}

const SCENES: readonly [Scene, Scene, Scene] = [
  {
    name: "Day",
    sky: ["#8ed8f7", "#a8e2f8", "#c4ecf7", "#e2f5ee"],
    sun: "#fff3b0",
    far: "#8dbfd6",
    hill: "#7cbf7a",
    near: "#4f9d5d",
    top: "#7ed16a",
    soil: "#8a5a3c",
    soilDark: "#73472e",
    cloud: "#ffffff",
  },
  {
    name: "Night",
    sky: ["#141a3f", "#1d2452", "#2b2f66", "#443d78"],
    sun: "#f4efd2",
    far: "#2b3566",
    hill: "#24476a",
    near: "#1b3a4f",
    top: "#3f8f86",
    soil: "#33294d",
    soilDark: "#281f3e",
    cloud: "#5a5f98",
  },
  {
    name: "Cave",
    sky: ["#1b1220", "#23172a", "#2c1d33", "#35233c"],
    sun: null,
    far: "#3d2a46",
    hill: "#4a3250",
    near: "#33223c",
    top: "#c26d3e",
    soil: "#5a3340",
    soilDark: "#472833",
    cloud: null,
  },
];

const PIP = [
  "....HHHHHHHH....",
  "...HhhhhhhhhH...",
  "...HHHHHHHHHH...",
  "...GGGGGGGGGG...",
  "...BBBBBBBBBB...",
  "..BBBBBBBBBBBB..",
  "..BBBWWBBBWWBB..",
  "..BBBWKBBBWKBB..",
  "..BBBWKBBBWKBB..",
  "..BBPBBBBBBBPB..",
  "..BBBBBKKKBBBB..",
  "..JJJJJJJJJJJJ..",
  ".JJJJJJGGJJJJJJ.",
  ".BJJJJJGGJJJJJB.",
  "..JJJJJJJJJJJJ..",
  "...jjjjjjjjjj...",
];
/** Standing, striding, and in the air. */
const FEET = [
  ["....KK....KK....", "....KK....KK...."],
  ["...KK......KK...", "..KK........KK.."],
  ["......KKKK......", "......KKKK......"],
] as const;

type Thing = { kind: "crate"; x: number } | { kind: "coin"; x: number; y: number; got?: boolean };

export interface GameHooks {
  /** Nothing may move by itself: "reduce motion" is on, or the page is a still picture. */
  calm(): boolean;
  /** So many coins of a hundred. */
  coins(n: number): void;
  goal(): void;
}

export interface Game {
  jump(): void;
  /** The theme's own two colours: Pip's hat, and the cave's crystals. */
  paint(hat: string, crystal: string): void;
  /** The next scene; its name. */
  channel(): string;
  /** A raid runs through. */
  raid(): void;
  /** Coins fall from the sky. */
  rain(): void;
  pause(on: boolean): void;
  readonly paused: boolean;
}

export function createGame(canvas: HTMLCanvasElement, hooks: GameHooks): Game {
  const g = canvas.getContext("2d")!;
  let scene = 0;
  let x = 0;
  let y = 0;
  let vy = 0;
  let step = 0;
  let coins = 46;
  let hat = "#ffd23f";
  let crystal = "#39f3ff";
  let things: Thing[] = [];
  let next = 120;
  let seed = 11;
  let raid: number | null = null;
  let falling: { x: number; y: number; v: number }[] = [];
  let sparks: { x: number; y: number; a: number; b: number; n: number }[] = [];
  let paused = false;
  let onScreen = true;
  let last = 0;

  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const box = (colour: string, left: number, top: number, w: number, h: number): void => {
    g.fillStyle = colour;
    g.fillRect(Math.round(left), Math.round(top), w, h);
  };
  /** Where something that comes round again is now. */
  const around = (at: number, by: number, slow: number, width: number): number => (((at * by - x * slow) % width) + width) % width;

  function person(left: number, top: number, feet: number, colour: string, dark: string, body = "#9be7d3"): void {
    const colours: Record<string, string> = {
      H: colour,
      h: mix(colour, "#ffffff", 0.35),
      G: "#ffe08a",
      B: body,
      W: "#ffffff",
      K: "#1d1626",
      P: "#ff9db4",
      J: colour,
      j: dark,
    };
    [...PIP, ...FEET[feet]!].forEach((row, r) => {
      for (let i = 0; i < 16; i++) if (row[i] !== ".") box(colours[row[i]!]!, left + i, top + r, 1, 1);
    });
  }

  function coin(left: number, top: number): void {
    const w = [6, 4, 2, 4][(step >> 3) % 4]!;
    box("#9a6a10", left + 4 - w / 2 - 1, top - 1, w + 2, 10);
    box("#ffd84d", left + 4 - w / 2, top, w, 8);
    box("#fff4bd", left + 4 - w / 2, top + 1, 1, 5);
  }

  function hills(colour: string, base: number, height: number, wave: number, slow: number): void {
    g.fillStyle = colour;
    for (let i = 0; i < W; i += 4) {
      const v = (i + Math.floor(x * slow)) / wave;
      const h = Math.round(((Math.sin(v) + Math.sin(v * 2.3) * 0.5) * height) / 4) * 4;
      g.fillRect(i, base - h, 4, H);
    }
  }

  function backdrop(s: Scene): void {
    s.sky.forEach((colour, i) => box(colour, 0, i * 44, W, 44));
    s.sky.slice(1).forEach((colour, i) => {
      for (let k = 0; k < W; k += 4) box(colour, k + (i % 2) * 2, (i + 1) * 44 - 2, 2, 2);
    });
    if (s.sun) {
      box(s.sun, 250, 34, 24, 32);
      box(s.sun, 246, 38, 32, 24);
      if (scene === 1) {
        box(s.sky[0], 262, 32, 18, 20);
        for (let i = 0; i < 26; i++) box("#dfe3ff", (i * 61) % W, (i * 37) % 96, 1, 1);
      }
    } else {
      for (let i = 0; i < 9; i++) {
        const at = around(i, 71, 0.3, W + 40) - 20;
        const h = 12 + ((i * 13) % 30);
        box(s.near, at, 0, 12, h);
        box(s.near, at + 3, h, 6, 8);
      }
    }
    if (s.cloud) {
      for (let i = 0; i < 4; i++) {
        const at = around(1, i * 120 + 40, 0.12, W + 70) - 50;
        const top = 26 + ((i * 29) % 46);
        box(s.cloud, at, top, 42, 8);
        box(s.cloud, at + 8, top - 6, 22, 8);
        box(s.cloud, at - 6, top + 4, 54, 5);
      }
    }
    hills(s.far, 126, 22, 70, 0.15);
    hills(s.hill, 150, 15, 46, 0.35);
    for (let i = 0; i < 9; i++) {
      const at = around(i, 58, 0.6, W + 60) - 30;
      const h = 26 + ((i * 17) % 20);
      if (scene === 2) {
        box(crystal, at + 4, FLOOR - h * 0.6, 4, h);
        box(mix(crystal, "#ffffff", 0.5), at + 5, FLOOR - h * 0.6, 1, h);
        box(crystal, at, FLOOR - h * 0.35, 3, h);
      } else {
        box(s.soilDark, at + 8, FLOOR - 16, 4, 20);
        box(s.near, at, FLOOR - h, 20, h - 12);
        box(s.near, at + 4, FLOOR - h - 6, 12, 8);
      }
    }
    box(s.soil, 0, FLOOR, W, H - FLOOR);
    box(s.top, 0, FLOOR, W, 5);
    for (let i = 0; i < W + 16; i += 16) {
      const at = i - (x % 16);
      box(s.top, at, FLOOR + 5, 5, 2);
      box(s.soilDark, at + 8, FLOOR + 12, 6, 4);
      box(s.soilDark, at + 1, FLOOR + 24, 8, 4);
      box(s.soilDark, at + 10, FLOOR + 34, 5, 3);
    }
  }

  function draw(): void {
    backdrop(SCENES[scene]!);
    for (const thing of things) {
      const at = thing.x - x;
      if (at < -20 || at > W + 20) continue;
      if (thing.kind === "crate") {
        box("#3a2417", at, FLOOR - 16, 16, 16);
        box("#c98b4a", at + 1, FLOOR - 15, 14, 14);
        box("#8a5a2c", at + 1, FLOOR - 9, 14, 2);
        box("#e5ac68", at + 3, FLOOR - 13, 10, 2);
      } else if (!thing.got) coin(at, thing.y);
    }
    falling.forEach((c) => coin(c.x, c.y));
    sparks.forEach((s) => box("#fff0a8", s.x, s.y, 2, 2));
    if (raid !== null) {
      for (let i = 0; i < 8; i++) {
        const at = raid - i * 25;
        const hop = Math.abs(Math.sin((raid + i * 9) / 11)) * 9;
        if (at <= -20 || at >= W + 20) continue;
        const colour = ["#ff7a59", "#5b8cff", "#b05cff", "#2fae66"][i % 4]!;
        person(at, FLOOR - 18 - hop, (step >> 3) % 2, colour, "#2a2036", ["#ffd9a0", "#ffc2dc", "#c9f08a", "#a9c8ff"][i % 4]);
      }
    }
    person(184, FLOOR - 18 - y, y > 0 ? 2 : (step >> 3) % 2, hat, mix(hat, "#000000", 0.4));
  }

  function got(n: number): void {
    coins += n;
    if (coins >= 100) {
      coins = 0;
      hooks.goal();
    }
    hooks.coins(coins);
  }

  const jump = (): void => {
    if (y === 0) vy = 5.1;
  };

  function moreAhead(): void {
    while (next < x + W + 60) {
      const at = next;
      if (random() < 0.5) {
        things.push({ kind: "crate", x: at });
        for (let i = 0; i < 3; i++) things.push({ kind: "coin", x: at - 18 + i * 18, y: FLOOR - (i === 1 ? 58 : 48) });
      } else for (let i = 0; i < 4; i++) things.push({ kind: "coin", x: at + i * 15, y: FLOOR - 16 });
      next += 130 + random() * 110;
    }
    things = things.filter((thing) => thing.x > x - 40);
  }

  function tick(): void {
    step++;
    x += 1.5;
    if (y > 0 || vy > 0) {
      y += vy;
      vy -= 0.26;
      if (y <= 0) {
        y = 0;
        vy = 0;
      }
    }
    moreAhead();
    for (const thing of things) {
      const at = thing.x - x;
      if (thing.kind === "crate") {
        if (at > 196 && at < 212) jump();
      } else if (!thing.got && at > 178 && at < 200 && thing.y > FLOOR - 26 - y && thing.y < FLOOR + 4 - y) {
        thing.got = true;
        for (let i = 0; i < 5; i++) sparks.push({ x: 192, y: thing.y, a: i - 2, b: -2 - random(), n: 16 });
        got(1);
      }
    }
    for (const s of sparks) {
      s.x += s.a;
      s.y += s.b;
      s.b += 0.2;
      s.n--;
    }
    sparks = sparks.filter((s) => s.n > 0);
    for (const c of falling) c.y += c.v;
    const landed = falling.filter((c) => c.y > FLOOR - 12).length;
    if (landed > 0) {
      falling = falling.filter((c) => c.y <= FLOOR - 12);
      got(landed);
    }
    if (raid !== null && (raid += 2.6) > W + 220) raid = null;
  }

  new IntersectionObserver((seen) => (onScreen = seen.at(-1)!.isIntersecting)).observe(canvas);
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    if (paused || !onScreen || hooks.calm() || now - last < 15) return;
    const steps = Math.min(3, Math.max(1, Math.round((now - last) / 16.7)));
    last = now;
    for (let i = 0; i < steps; i++) tick();
    draw();
  };
  requestAnimationFrame(loop);

  return {
    jump() {
      if (hooks.calm()) {
        y = y ? 0 : 44;
        draw();
      } else jump();
    },
    paint(newHat, newCrystal) {
      hat = newHat;
      crystal = newCrystal;
      moreAhead();
      draw();
      hooks.coins(coins);
    },
    channel() {
      scene = (scene + 1) % SCENES.length;
      draw();
      return SCENES[scene]!.name;
    },
    raid() {
      raid = -20;
      if (!hooks.calm()) return;
      raid = 330;
      draw();
      raid = null;
    },
    rain() {
      if (hooks.calm()) got(10);
      else falling = Array.from({ length: 10 }, (_, i) => ({ x: 90 + i * 21, y: -10 - ((i * 37) % 60), v: 2.2 }));
    },
    pause: (on) => void (paused = on),
    get paused() {
      return paused;
    },
  };
}
