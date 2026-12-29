/**
 * Draws what an <ss-effect> tag asks for, in the element it is given: particles on a canvas (particles.ts), tickets that
 * tumble down, and a soft light that swells and fades. Each is only there while it is on show, and is the same at the same
 * moment every time, so it can be put anywhere in its time.
 */
import { isParticles, resolveColour, type EffectTag, type ThemeColours } from "@showsteward/protocol";
import { createParticleSystem, type Canvas2D } from "./particles.js";
import { createSvgCanvas } from "./svg-canvas.js";

export interface EffectDrawing {
  /** As it is `ms` after it starts. */
  step(ms: number): void;
  remove(): void;
}
/** `scripts`: false inside a closed frame, where a canvas isn't drawn. */
export interface EffectPlace {
  readonly host: HTMLElement;
  readonly theme: ThemeColours;
  /** How long it is on show, ms. */
  readonly lengthMs: number;
  readonly scripts: boolean;
}

const FILLS = { position: "absolute", inset: "0", width: "100%", height: "100%" };
type Styles = Readonly<Record<string, string>>;
const set = (element: HTMLElement | SVGElement, styles: Styles): void => {
  for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value);
};
const share = (value: number): number => Math.min(1, Math.max(0, value));
const easeOut = (p: number): number => 1 - (1 - share(p)) ** 2;
const easeInOut = (p: number): number => (share(p) < 0.5 ? 2 * share(p) ** 2 : 1 - (-2 * share(p) + 2) ** 2 / 2);
const pick = (colours: readonly string[], i: number): string => colours[i] ?? colours.at(-1)!;

type Draw = (box: HTMLElement, tag: EffectTag, colours: readonly string[], place: EffectPlace) => (ms: number) => void;

const particles: Draw = (box, tag, colours, { host, lengthMs, scripts }) => {
  if (!isParticles(tag.kind)) return () => undefined;
  const { ownerDocument: doc } = host;
  const size = { width: Math.max(1, Math.round(host.offsetWidth)), height: Math.max(1, Math.round(host.offsetHeight)) };
  const system = createParticleSystem({ ...tag, preset: tag.kind, colours }, size, lengthMs);
  if (!scripts) {
    const canvas = createSvgCanvas(doc, size.width, size.height);
    set(canvas.element, { ...FILLS, display: "block" });
    box.append(canvas.element);
    return (ms) => {
      system.stepTo(ms);
      canvas.paint((on) => system.draw(on, 1));
    };
  }
  const canvas = doc.createElement("canvas");
  Object.assign(canvas, size);
  set(canvas, FILLS);
  box.append(canvas);
  const on = canvas.getContext("2d") as Canvas2D | null;
  return (ms) => {
    system.stepTo(ms);
    if (on) system.draw(on, 1);
  };
};

/** Where each comes in, as a share of the width; how long after the first; and how it is turned. */
const TICKETS = [
  [0.109, 0, -18],
  [0.885, 260, 22],
  [0.245, 620, 12],
  [0.755, 900, -26],
  [0.0625, 1250, 30],
  [0.948, 1500, -14],
  [0.333, 1800, -32],
  [0.656, 2100, 16],
] as const;
/** Its colours: the top and the bottom of a ticket, its edge, the line it is torn along, and its glow. */
const tickets: Draw = (box, tag, colours, { host }) => {
  const [width, height] = [host.offsetWidth, host.offsetHeight];
  const [top, bottom, edge, tear, glow] = [0, 1, 2, 3, 4].map((i) => pick(colours, i));
  const all = TICKETS.slice(0, tag.count).map(([across, after, turn], i) => {
    const [ticket, line] = [host.ownerDocument.createElement("i"), host.ownerDocument.createElement("i")];
    set(ticket, {
      ...{ position: "absolute", left: "-84px", top: "-39px", width: "168px", height: "78px", "box-sizing": "border-box", "border-radius": "10px" },
      background: `linear-gradient(${top}, ${bottom})`,
      border: `3px solid ${edge}`,
      filter: `drop-shadow(0 0 12px ${glow})`,
    });
    set(line, { position: "absolute", left: "121px", top: "4px", height: "64px", "border-left": `3px dashed ${tear}` });
    ticket.append(line);
    box.append(ticket);
    return {
      ticket,
      x: across * width,
      after,
      turn,
      fall: 2_600 + ((i * 37 + tag.seed) % 5) * 180,
      drift: (i % 2 === 0 ? 1 : -1) * (60 + ((i * 53) % 70)),
      spin: turn * (6 + (i % 3) * 2),
    };
  });
  return (ms) => {
    for (const { ticket, x, after, turn, fall, drift, spin } of all) {
      const since = ms - after;
      const p = share(since / fall);
      set(ticket, {
        opacity: String(since < 0 || since >= fall ? 0 : Math.min(easeOut(since / 200), share((fall - since) / 300))),
        translate: `${x + drift * p}px ${-90 + (height + 180) * p}px`,
        rotate: `${turn + spin * p}deg`,
      });
    }
  };
};

/** Its colours, from the middle out. */
const light: Draw = (box, _tag, colours, { lengthMs }) => {
  const glow = box.ownerDocument.createElement("i");
  set(glow, {
    ...FILLS,
    background: `radial-gradient(closest-side, ${pick(colours, 0)}, ${pick(colours, 1)} 45%, ${pick(colours, 2)})`,
  });
  box.append(glow);
  const comes = Math.min(300, lengthMs / 2);
  return (ms) =>
    set(glow, {
      opacity: String(ms < comes ? easeOut(ms / comes) : 1 - easeInOut((ms - comes) / Math.max(1, lengthMs - comes))),
      scale: String(0.55 + 0.6 * easeOut(ms / lengthMs)),
    });
};

export function drawEffect(tag: EffectTag, place: EffectPlace): EffectDrawing {
  const box = place.host.ownerDocument.createElement("div");
  set(box, FILLS);
  place.host.append(box);
  const colours = tag.colours.map((c) => resolveColour(c, place.theme));
  const step = (tag.kind === "tickets" ? tickets : tag.kind === "light" ? light : particles)(box, tag, colours, place);
  const { fadeIn, fadeOut } = tag;
  return {
    step(ms) {
      step(ms);
      if (fadeIn > 0 || fadeOut > 0)
        set(box, { opacity: String(Math.min(fadeIn > 0 ? share(ms / fadeIn) : 1, fadeOut > 0 ? easeInOut((place.lengthMs - ms) / fadeOut) : 1)) });
    },
    remove: () => box.remove(),
  };
}
