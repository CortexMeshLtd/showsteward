/**
 * The room round the telly on the theme page (S-O50): its colours, corners, borders, shadow, picture and fonts come from the
 * theme's values, and the page has none of its own. What is on the telly is drawn as on stream (widget-looks.ts).
 */
import { ownFontStack, type OwnThemeFont, type OwnThemePartStyle, type PlayerOwnLook } from "@showsteward/protocol";
import type { ThemePageValues } from "@showsteward/protocol/theme-page";
import { contrast, ink, mix } from "./colours.js";

/** The theme's own font file, whatever it is called, is the one in this file. */
const OWN_FONT: PlayerOwnLook["font"] = { asset: "own", family: "own" };
export const fontStack = (font: OwnThemeFont): string => ownFontStack(font, OWN_FONT);

/** A part's plain colour: the top of its gradient, or its background colour. */
export const solid = (s: OwnThemePartStyle): string => (s.fill === "gradient" ? s.top : s.colour);

/** The colours used in a theme, each once. */
export function coloursIn(parts: ThemePageValues["parts"]): string[] {
  const out = new Set<string>();
  for (const s of Object.values(parts)) {
    out.add(s.text).add(s.accent);
    if (s.borderWidth > 0) out.add(s.borderColour);
    if (s.fill === "colour" || s.fill === "picture") out.add(s.colour);
    if (s.fill === "gradient") out.add(s.top).add(s.bottom);
  }
  return [...new Set([...out].map((c) => c.toLowerCase()))];
}

function roomVars({ alerts: a, chat, widgets: w, tags, "now-playing": np }: ThemePageValues["parts"], picture: string): Record<string, string> {
  const paper = solid(a);
  const wall = picture ? paper : a.accent;
  const set = picture ? a.accent : solid(tags);
  const line = a.borderWidth > 0 && contrast(a.borderColour, set) > 1.7 ? a.borderColour : mix(set, "#000000", 0.62);
  const dot = mix(wall, "#000000", 0.14);
  const dots = `radial-gradient(circle, ${dot} 0 30%, transparent 32%)`;
  const knob = mix(set, "#ffffff", 0.35);
  const second = [w.accent, chat.accent, np.accent, tags.accent, w.borderColour, paper].find((c) => contrast(c, set) > 1.35) ?? paper;
  const shape = a.shadow === "none" ? "soft" : a.shadow;
  return {
    wall,
    wallpaper: picture ? `url("${picture}")` : `${dots}, ${dots}`,
    wallsize: !picture ? "22px 22px" : a.fit === "tile" ? "auto" : "cover",
    wallpos: "0 0, 11px 11px",
    paper,
    ink: ink(paper, a.text),
    set,
    "set-ink": ink(set, paper, a.text),
    "set-line": line,
    line: `${Math.max(3, Math.min(6, a.borderWidth || 4))}px`,
    rr: `${Math.min(a.corners, 52)}px`,
    knob,
    "knob-ink": ink(knob, line),
    ac2: second,
    "ac2-ink": ink(second, paper, a.text),
    tagline: tags.borderWidth > 0 ? tags.borderColour : solid(tags),
    tr: String(Math.min(tags.corners, 60)),
    sign: fontStack(a.font),
    signw: "800",
    body: fontStack(chat.font),
    mono: '"Cascadia Mono", Consolas, "SF Mono", Menlo, monospace',
    focus: ink(wall),
    focus2: ink(ink(wall)),
    "set-shadow": {
      hard: "12px 12px 0 #000000d9",
      glow: `0 0 0 3px ${paper}, 0 0 44px ${a.accent}8c`,
      soft: `0 14px 0 ${mix(line, "#000000", 0.12)}40, 0 26px 44px #0000004d`,
    }[shape],
    "key-shadow": {
      hard: "6px 6px 0 #000000d9",
      glow: `0 5px 0 ${line}, 0 0 20px ${a.accent}66`,
      soft: "0 6px 0 #0000003d, 0 12px 20px #00000029",
    }[shape],
    kx: shape === "hard" ? "6px" : "0px",
    "sign-fill": { hard: set, glow: a.text, soft: a.accent }[shape],
    "sign-line": { hard: line, glow: wall, soft: mix(paper, "#ffffff", 0.5) }[shape],
    "sign-shadow": {
      hard: [1, 2, 3, 4, 5, 6].map((i) => `${i * 0.022}em ${i * 0.022}em 0 ${line}`).join(","),
      glow: `0 0 .1em ${w.accent}, 0 0 .34em ${w.accent}, 0 0 .7em ${a.accent}`,
      soft: `0 .075em 0 ${mix(a.accent, "#000000", 0.34)}, 0 .2em .22em #0000004d`,
    }[shape],
  };
}

const setAll = (style: CSSStyleDeclaration, vars: Record<string, string>): void => {
  for (const [name, value] of Object.entries(vars)) style.setProperty(`--${name}`, value);
};

export function createLook(root: HTMLElement, keys: readonly HTMLElement[]): (values: ThemePageValues, picture: string) => void {
  return ({ parts }, picture) => {
    const room = roomVars(parts, picture);
    setAll(root.style, room);
    [parts.alerts, parts.chat, parts["now-playing"], parts.widgets].forEach((s, i) => {
      const back = solid(s) === room.set ? s.accent : solid(s);
      if (keys[i]) setAll(keys[i].style, { kb: back, kf: ink(back, s.accent, s.text), kl: s.borderWidth > 0 ? s.borderColour : room["set-line"]! });
    });
  };
}
