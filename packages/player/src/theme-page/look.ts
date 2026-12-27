/**
 * Puts a theme on the theme page (S-O50). Its five parts are drawn as the overlay draws them
 * (ownThemeCssVars in the protocol and page/player.css; sizes are pixels on a 1920 × 1080 stream), and
 * the room round them takes its colours, corners, borders, shadow, picture and fonts from the same
 * values: the page has none of its own.
 */
import type { OwnThemeFont, OwnThemePart, OwnThemePartStyle } from "@showsteward/protocol";
import type { ThemePageValues } from "@showsteward/protocol/theme-page";
import { contrast, ink, mix } from "./colours.js";

/** Each part's class in theme-page.css. */
export const PART_CLASS: Readonly<Record<OwnThemePart, string>> = { alerts: "alerts", chat: "chat", "now-playing": "np", widgets: "widgets", tags: "tags" };

export const FONT_STACK: Readonly<Record<OwnThemeFont, string>> = {
  nunito: '"page-nunito", "Nunito", "Segoe UI", sans-serif',
  bungee: '"page-bungee", "Bungee", "Segoe UI", sans-serif',
  system: 'system-ui, "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "page-nunito", "Nunito", sans-serif',
  condensed: '"Bahnschrift SemiCondensed", "Bahnschrift Condensed", "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif',
  typewriter: '"American Typewriter", "Courier Prime", "Courier New", ui-monospace, monospace',
  own: '"theme-own", "page-nunito", "Nunito", "Segoe UI", sans-serif',
};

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

function partVars(s: OwnThemePartStyle, picture: string, u = (n: number): string => `calc(${n} * var(--u))`): Record<string, string> {
  const glow = s.borderWidth > 0 ? s.borderColour : s.accent;
  const boxed = s.fill !== "none";
  const boxShadow = { none: "none", soft: `0 ${u(8)} ${u(30)} #00000073`, glow: `0 0 ${u(46)} ${glow}99`, hard: `${u(12)} ${u(12)} 0 #00000073` };
  // With no card behind the words, the shadow falls on the words themselves.
  const wordShadow = {
    none: "none",
    soft: `0 ${u(4)} ${u(10)} #000000e6, 0 0 ${u(31)} #00000099`,
    glow: `0 0 ${u(19)} ${glow}`,
    hard: `${u(4)} ${u(4)} 0 #000000b3`,
  };
  const background = {
    none: "none",
    colour: s.colour,
    gradient: `linear-gradient(180deg, ${s.top}, ${s.bottom})`,
    picture: !picture ? s.colour : `url("${picture}") ${s.fit === "tile" ? "0 0 / auto repeat" : "center / cover no-repeat"}, ${s.colour}`,
  };
  return {
    fg: s.text,
    ac: s.accent,
    font: FONT_STACK[s.font],
    scale: String(s.size / 100),
    r: String(s.corners),
    bw: String(s.borderWidth),
    bc: s.borderColour,
    sh: boxed ? boxShadow[s.shadow] : "none",
    tsh: boxed ? "none" : wordShadow[s.shadow],
    op: String(s.opacity / 100),
    bg: background[s.fill],
  };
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
    sign: FONT_STACK[a.font],
    signw: "800",
    body: FONT_STACK[chat.font],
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

/** What a widget's own look is told of the theme, as the overlay tells it (LOOK_STYLE_VARS; ../looks/frames.ts). */
export function lookStyleOf(s: OwnThemePartStyle): Record<string, string> {
  const share = Math.round((s.opacity / 100) * 255)
    .toString(16)
    .padStart(2, "0");
  const { sh, tsh } = partVars(s, "", (n) => `${n}px`);
  // A picture is never a look's to have: the part's plain colour stands in.
  const card = { none: "none", colour: s.colour, picture: s.colour, gradient: `linear-gradient(180deg, ${s.top}, ${s.bottom})` }[s.fill];
  return {
    "--ss-accent": s.accent,
    "--ss-font": FONT_STACK[s.font],
    "--ss-card": card.replace(/#[0-9a-f]{6}\b/gi, (hex) => hex + share),
    "--ss-card-text": s.text,
    "--ss-size": String(s.size / 100),
    "--ss-align": "left",
    "--ss-border": s.borderWidth > 0 ? `${s.borderWidth}px solid ${s.borderColour}` : "0 solid transparent",
    "--ss-corners": `${s.corners}px`,
    "--ss-shadow": sh!,
    "--ss-text-shadow": tsh!,
  };
}

/** One rule for each part, in the page's own style sheet. */
export function createLook(sheet: CSSStyleSheet, root: HTMLElement, keys: readonly HTMLElement[]): (values: ThemePageValues, picture: string) => void {
  const rules = {} as Record<OwnThemePart, CSSStyleDeclaration>;
  for (const [part, name] of Object.entries(PART_CLASS) as [OwnThemePart, string][]) {
    const at = sheet.insertRule(`.k-${name} {}`, sheet.cssRules.length);
    rules[part] = (sheet.cssRules[at] as CSSStyleRule).style;
  }
  return ({ parts }, picture) => {
    for (const part of Object.keys(rules) as OwnThemePart[]) setAll(rules[part], partVars(parts[part], picture));
    const room = roomVars(parts, picture);
    setAll(root.style, room);
    [parts.alerts, parts.chat, parts["now-playing"], parts.widgets].forEach((s, i) => {
      const back = solid(s) === room.set ? s.accent : solid(s);
      if (keys[i]) setAll(keys[i].style, { kb: back, kf: ink(back, s.accent, s.text), kl: s.borderWidth > 0 ? s.borderColour : room["set-line"]! });
    });
  };
}
