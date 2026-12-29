/**
 * The three tags an animation's HTML can have beside everything a widget's HTML can (decision 92): particles, sounds and
 * videos, which need no script because ShowSteward draws and plays them.
 *
 *   <ss-effect kind="sparks" from="bottom" count="90" at="0.4s" for="3s" speed="fast" spread="wide" colours="accent #ffd166"></ss-effect>
 *   <ss-sound name="coin-drop" at="0s" volume="0.8"></ss-sound>
 *   <ss-video asset="0f3c…e1.webm" at="0s" volume="1"></ss-video>
 *
 * In an animation, an effect and a video are drawn where the tag is: they fill it, and are in front of what comes before it
 * and behind what comes after. In an alert's HTML the card is all the HTML is, so an effect there is drawn over the whole
 * stage, behind the card, in the box it gives (`box="left top width height"`, in stage pixels).
 *
 * They are read from the text, for the checker, the Core and the sounds, and from the page's elements, for what is drawn;
 * both by the same rules here. Nothing here needs zod, as the exported theme page has the checker in it.
 */
import { THEME_COLOUR_ROLES, type ColourValue, type ThemeColourRole } from "./animation-look.js";
import { readHtml } from "./look-check/html-tokens.js";

export const PARTICLE_PRESETS = ["confetti", "sparks", "hearts", "snow", "fireworks", "streamers", "finale"] as const;
export type ParticlePreset = (typeof PARTICLE_PRESETS)[number];
/** Two that aren't particles: tickets that tumble down the screen, and a soft light that swells and fades behind a card. */
const MORE_EFFECTS = ["tickets", "light"] as const;
export const EFFECT_KINDS = [...PARTICLE_PRESETS, ...MORE_EFFECTS] as const;
export type EffectKind = (typeof EFFECT_KINDS)[number];
export const isParticles = (kind: EffectKind): kind is ParticlePreset => (PARTICLE_PRESETS as readonly string[]).includes(kind);

/** How many pieces each has when it isn't said. */
export const EFFECT_COUNTS: Readonly<Record<EffectKind, number>> = {
  fireworks: 300,
  streamers: 120,
  finale: 300,
  confetti: 150,
  sparks: 24,
  hearts: 40,
  snow: 120,
  tickets: 8,
  light: 1,
};
const MOST_PIECES = 400;
const MOST_COLOURS = 8;
/** All of an animation's tags together. */
export const MOST_TAGS = 40;
const LATEST_MS = 60_000;

export interface TagBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
interface TagTimes {
  /** When it starts, ms. */
  readonly at: number;
  /** How long it goes on, ms; null: to the end. */
  readonly for: number | null;
  readonly fadeIn: number;
  readonly fadeOut: number;
}
export interface EffectTag extends TagTimes {
  readonly kind: EffectKind;
  readonly from: "top" | "bottom" | "centre" | "corners";
  readonly count: number;
  readonly speed: "slow" | "medium" | "fast";
  readonly spread: "narrow" | "medium" | "wide";
  readonly size: "small" | "medium" | "large";
  readonly colours: readonly ColourValue[];
  /** The random choices, so it is the same every time. */
  readonly seed: number;
  /** Null: all of it. */
  readonly box: TagBox | null;
}
export type DuckLevel = "off" | "little" | "half" | "lot";
export interface SoundTag extends TagTimes {
  /** A built-in sound's file, or one of the streamer's own. */
  readonly asset: string;
  /** Which built-in sound it asked for; null for a file. */
  readonly name: string | null;
  readonly volume: number;
  readonly trimStart: number;
  /** Where in the file to stop; null: its end. */
  readonly trimEnd: number | null;
  /** How far music dips while it plays. */
  readonly duck: DuckLevel;
  readonly whenMuted: "silent" | "play";
  /** Which volume it counts as; null: the one of what plays it. */
  readonly bus: "alerts" | "effects" | null;
}
export interface VideoTag extends TagTimes {
  readonly asset: string;
  readonly volume: number;
  readonly loop: boolean;
  readonly fit: "contain" | "cover" | "fill";
  /** Where in the file it starts. */
  readonly trimStart: number;
  readonly duck: DuckLevel;
  readonly bus: "alerts" | "effects" | null;
}

export interface TagFault {
  /** Where in the HTML. */
  readonly at: number;
  readonly severity: "error" | "warning";
  readonly short: string;
  readonly text: string;
}

const SEEN = ["at", "for", "fade", "fade-in"] as const;
/** What each can say. */
export const TAG_ATTRIBUTES = {
  "ss-effect": ["kind", "from", "count", ...SEEN, "speed", "spread", "colours", "size", "seed", "box"],
  "ss-sound": ["name", "asset", "volume", ...SEEN, "trim", "duck", "when-muted", "bus"],
  "ss-video": ["asset", "volume", ...SEEN, "loop", "fit", "trim", "duck", "bus"],
} as const;
export type TagName = keyof typeof TAG_ATTRIBUTES;
export const isTagName = (name: string): name is TagName => Object.hasOwn(TAG_ATTRIBUTES, name);
/** On these, as on any element: for the CSS and for people. */
const ANYWHERE = /^(?:id|class|style|title|lang|dir|role|aria-.*|data-.*)$/;

const FILE = /^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/;
const quoted = (value: string): string => `"${[...value].slice(0, 30).join("")}"`;
const listed = (words: readonly string[]): string => `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;

/** What an element says, by its attributes' names. */
export type Attributes = ReadonlyMap<string, string>;
type Tell = (attribute: string, text: string) => void;

/** "0.4s" or "400ms", in ms. */
export function tagTime(value: string): number | null {
  const [, number, unit] = /^\s*(\d{1,6}(?:\.\d{1,3})?)(ms|s)\s*$/.exec(value) ?? [];
  if (number === undefined) return null;
  const ms = Math.round(Number(number) * (unit === "s" ? 1000 : 1));
  return ms <= LATEST_MS ? ms : null;
}
/** As it is written: "0.4s". */
export const writeTagTime = (ms: number): string => `${Math.round(ms) / 1000}s`;

function colourOf(word: string): ColourValue | null {
  const text = word.toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${[...text.slice(1)].map((c) => c + c).join("")}`;
  if (/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/.test(text)) return text;
  // "accent/12": the theme's colour at 12%.
  const [, role, share] = /^([a-z0-9-]+?)(?:\/(\d{1,3}))?$/.exec(text) ?? [];
  if (!role || !(THEME_COLOUR_ROLES as readonly string[]).includes(role) || Number(share ?? 0) > 100) return null;
  return share === undefined ? { theme: role as ThemeColourRole } : { theme: role as ThemeColourRole, alpha: Number(share) / 100 };
}
/** Several, as a tag's `colours` has them. What isn't a colour is left out. */
export const readTagColours = (words: string): ColourValue[] =>
  words
    .split(/[\s,]+/)
    .map(colourOf)
    .filter((c) => c !== null);
export const writeTagColour = (colour: ColourValue): string =>
  typeof colour === "string" ? colour : `${colour.theme}${colour.alpha === undefined || colour.alpha >= 1 ? "" : `/${Math.round(colour.alpha * 100)}`}`;

/** Reads the values of one tag, each once. What is wrong is told of, and has its usual value. */
function reader(attributes: Attributes, tell: Tell) {
  const get = (name: string): string | undefined => attributes.get(name)?.trim();
  const time = <F extends number | null>(name: string, otherwise: F): number | F => {
    const value = get(name);
    if (value === undefined) return otherwise;
    const ms = tagTime(value);
    if (ms === null) tell(name, `${name} must be a time up to 60 seconds, such as 0.4s or 400ms. It says ${quoted(value)}.`);
    return ms ?? otherwise;
  };
  const word = <W extends string>(name: string, words: readonly W[], otherwise: W): W => {
    const value = get(name)?.toLowerCase();
    if (value === undefined) return otherwise;
    const found = words.find((w) => w === (value === "center" ? "centre" : value));
    if (found === undefined) tell(name, `${name} must be ${listed(words)}. It says ${quoted(value)}.`);
    return found ?? otherwise;
  };
  const whole = (name: string, least: number, most: number, otherwise: number): number => {
    const value = get(name);
    if (value === undefined) return otherwise;
    const number = /^\d{1,10}$/.test(value) ? Number(value) : NaN;
    if (number >= least && number <= most) return number;
    tell(name, `${name} must be a whole number from ${least} to ${most}. It says ${quoted(value)}.`);
    return otherwise;
  };
  const volume = (): number => {
    const value = get("volume");
    if (value === undefined) return 1;
    const number = /^\d(?:\.\d{1,3})?$/.test(value) ? Number(value) : /^\d{1,3}%$/.test(value) ? Number(value.slice(0, -1)) / 100 : NaN;
    if (number >= 0 && number <= 1) return number;
    tell("volume", `volume must be from 0 to 1. It says ${quoted(value)}.`);
    return 1;
  };
  const file = (what: string): string => {
    const value = get("asset") ?? "";
    if (FILE.test(value)) return value;
    tell("asset", value === "" ? `This needs asset="…", the name of ${what}.` : `${quoted(value)} isn't the name of ${what} in the media library.`);
    return "";
  };
  const times = (): TagTimes => ({ at: time("at", 0), for: time("for", null), fadeIn: time("fade-in", 0), fadeOut: time("fade", 0) });
  /** "0.5s", or "0.5s 3s" for where to stop too. */
  const trim = (ends: boolean): { readonly trimStart: number; readonly trimEnd: number | null } => {
    const value = get("trim");
    if (value === undefined) return { trimStart: 0, trimEnd: null };
    const [start, end, ...more] = value.split(/\s+/).map(tagTime);
    if (typeof start === "number" && end !== null && more.length === 0 && (end === undefined || (ends && end > start)))
      return { trimStart: start, trimEnd: end ?? null };
    tell(
      "trim",
      `trim must be ${ends ? "where in the file to start and where to stop, such as 0.5s 3s" : "where in the file to start, such as 0.5s"}. It says ${quoted(value)}.`,
    );
    return { trimStart: 0, trimEnd: null };
  };
  const bus = (): "alerts" | "effects" | null => (get("bus") === undefined ? null : word("bus", ["alerts", "effects"], "alerts"));
  return { get, time, word, whole, volume, file, times, trim, bus };
}
const DUCKS = ["off", "little", "half", "lot"] as const;
const quiet: Tell = () => undefined;

export function effectOf(attributes: Attributes, tell: Tell = quiet): EffectTag | null {
  const read = reader(attributes, tell);
  const said = read.get("kind")?.toLowerCase();
  const kind = EFFECT_KINDS.find((k) => k === said);
  if (!kind) {
    tell("kind", said ? `There is no effect called ${quoted(said)}. kind can be ${listed(EFFECT_KINDS)}.` : `This needs kind="…": ${listed(EFFECT_KINDS)}.`);
    return null;
  }
  const words =
    read
      .get("colours")
      ?.split(/[\s,]+/)
      .filter(Boolean) ?? [];
  const colours = words.map(colourOf);
  const bad = words.find((_, i) => colours[i] === null);
  if (bad !== undefined) tell("colours", `colours must be colours such as #ff5fa8, or ${listed(THEME_COLOUR_ROLES)}. It says ${quoted(bad)}.`);
  if (words.length > MOST_COLOURS) tell("colours", `colours can have up to ${MOST_COLOURS}. It has ${words.length}.`);
  const fine = colours.filter((c) => c !== null).slice(0, MOST_COLOURS);
  const box = read.get("box");
  const sides = box?.split(/\s+/).map((n) => (/^-?\d{1,5}(?:\.\d{1,2})?$/.test(n) ? Number(n) : NaN));
  const [x = NaN, y = NaN, width = NaN, height = NaN] = sides ?? [];
  const boxed = sides?.length === 4 && [x, y].every((n) => Math.abs(n) <= 20_000) && [width, height].every((n) => n >= 1 && n <= 8_000);
  if (box !== undefined && !boxed) tell("box", `box must be left, top, width and height in pixels, such as 0 0 1920 1080. It says ${quoted(box)}.`);
  return {
    kind,
    from: read.word("from", ["top", "bottom", "centre", "corners"], "top"),
    count: read.whole("count", 1, MOST_PIECES, EFFECT_COUNTS[kind]),
    speed: read.word("speed", ["slow", "medium", "fast"], "medium"),
    spread: read.word("spread", ["narrow", "medium", "wide"], "wide"),
    size: read.word("size", ["small", "medium", "large"], "medium"),
    colours: fine.length > 0 ? fine : [{ theme: "accent" }, { theme: "accent-2" }, { theme: "text" }],
    seed: read.whole("seed", 0, 2_147_483_647, 1),
    box: boxed ? { x, y, width, height } : null,
    ...read.times(),
  };
}

export function soundOf(attributes: Attributes, tell: Tell = quiet): SoundTag | null {
  const read = reader(attributes, tell);
  const name = read.get("name");
  if (name !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) {
    tell("name", `${quoted(name)} isn't one of ShowSteward's sounds. Its names are such as coin-drop.`);
    return null;
  }
  const asset = name === undefined ? read.file("a sound") : `${name}.ogg`;
  if (asset === "") return null;
  return {
    asset,
    name: name ?? null,
    volume: read.volume(),
    ...read.trim(true),
    duck: read.word("duck", DUCKS, "half"),
    whenMuted: read.word("when-muted", ["silent", "play"], "silent"),
    bus: read.bus(),
    ...read.times(),
  };
}

export function videoOf(attributes: Attributes, tell: Tell = quiet): VideoTag | null {
  const read = reader(attributes, tell);
  const asset = read.file("a video");
  if (asset === "") return null;
  return {
    asset,
    volume: read.volume(),
    loop: attributes.has("loop") && read.get("loop") !== "false",
    fit: read.word("fit", ["contain", "cover", "fill"], "contain"),
    trimStart: read.trim(false).trimStart,
    duck: read.word("duck", DUCKS, "off"),
    bus: read.bus(),
    ...read.times(),
  };
}

export interface AnimationTags {
  readonly effects: readonly EffectTag[];
  readonly sounds: readonly SoundTag[];
  readonly videos: readonly VideoTag[];
  readonly faults: readonly TagFault[];
}
const NONE: AnimationTags = { effects: [], sounds: [], videos: [], faults: [] };

/** The last few read: a play, its sounds and its card all ask about the same HTML. */
const kept = new Map<string, AnimationTags>();
const KEEP = 60;

export function readAnimationTags(html: string): AnimationTags {
  if (!/<ss-(?:effect|sound|video)/i.test(html)) return NONE;
  const known = kept.get(html);
  if (known) return known;
  const effects: EffectTag[] = [];
  const sounds: SoundTag[] = [];
  const videos: VideoTag[] = [];
  const faults: TagFault[] = [];
  let tags = 0;
  for (const token of readHtml(html)) {
    if (token.kind !== "open" || !isTagName(token.name)) continue;
    const { name, attributes, at: start } = token;
    if (++tags > MOST_TAGS) {
      faults.push({ at: start, severity: "error", short: "Too many", text: `An animation can have up to ${MOST_TAGS} effects, sounds and videos.` });
      break;
    }
    const known = TAG_ATTRIBUTES[name] as readonly string[];
    // A browser keeps the first of two with one name.
    const values = new Map<string, string>();
    const places = new Map<string, number>();
    for (const { name: attribute, value, at } of attributes) {
      if (values.has(attribute)) continue;
      values.set(attribute, value);
      places.set(attribute, at);
      if (!known.includes(attribute) && !ANYWHERE.test(attribute))
        faults.push({
          at,
          severity: "warning",
          short: `${attribute.slice(0, 40)} does nothing`,
          text: `<${name}> has no ${attribute.slice(0, 40)}. It can have ${known.join(", ")}.`,
        });
    }
    const tell: Tell = (attribute, text) => void faults.push({ at: places.get(attribute) ?? start, severity: "error", short: `Check ${attribute}`, text });
    if (name === "ss-effect") {
      const effect = effectOf(values, tell);
      if (effect) effects.push(effect);
    } else if (name === "ss-sound") {
      const sound = soundOf(values, tell);
      if (sound) sounds.push(sound);
    } else {
      const video = videoOf(values, tell);
      if (video) videos.push(video);
    }
  }
  const read = { effects, sounds, videos, faults };
  if (kept.size >= KEEP) kept.delete(kept.keys().next().value!);
  kept.set(html, read);
  return read;
}

/** The files these name. */
export const tagAssets = (html: string): string[] => {
  const { sounds, videos } = readAnimationTags(html);
  return [...new Set([...sounds, ...videos].map((t) => t.asset))];
};

const time = (name: string, ms: number, usual = 0): string => (ms === usual ? "" : ` ${name}="${writeTagTime(ms)}"`);
const said = (name: string, value: string | number, usual: string | number): string => (value === usual ? "" : ` ${name}="${value}"`);
const whenOf = (tag: TagTimes): string =>
  ` at="${writeTagTime(tag.at)}"${tag.for === null ? "" : ` for="${writeTagTime(tag.for)}"`}${time("fade-in", tag.fadeIn)}${time("fade", tag.fadeOut)}`;
const trimmed = (start: number, end: number | null): string =>
  start === 0 && end === null ? "" : ` trim="${writeTagTime(start)}${end === null ? "" : ` ${writeTagTime(end)}`}"`;

/** What isn't said has its usual value. */
export type Loose<T> = Partial<T>;
export function writeEffect(kind: EffectKind, more: Loose<EffectTag> = {}): string {
  const { box, colours, ...rest } = more;
  const e: EffectTag = { ...effectOf(new Map([["kind", kind]]))!, ...rest };
  return (
    `<ss-effect kind="${kind}"${said("from", e.from, "top")}${isParticles(kind) ? ` count="${e.count}"` : ""}${whenOf(e)}` +
    `${said("speed", e.speed, "medium")}${said("spread", e.spread, "wide")}${said("size", e.size, "medium")}` +
    `${colours ? ` colours="${colours.map(writeTagColour).join(" ")}"` : ""}${box ? ` box="${[box.x, box.y, box.width, box.height].join(" ")}"` : ""}` +
    `${said("seed", e.seed, 1)}></ss-effect>`
  );
}
/** A volume as it is read back: three decimals at most. */
const heard = (volume: number): number => Math.round(volume * 1000) / 1000;
export function writeSound(from: { readonly name: string } | { readonly asset: string }, more: Loose<SoundTag> = {}): string {
  const s: SoundTag = { ...soundOf(new Map([["asset", "a"]]))!, ...more };
  return (
    `<ss-sound ${"name" in from ? `name="${from.name}"` : `asset="${from.asset}"`}${whenOf(s)}${said("volume", heard(s.volume), 1)}${trimmed(s.trimStart, s.trimEnd)}` +
    `${said("duck", s.duck, "half")}${said("when-muted", s.whenMuted, "silent")}${s.bus === null ? "" : ` bus="${s.bus}"`}></ss-sound>`
  );
}
export function writeVideo(asset: string, more: Loose<VideoTag> = {}): string {
  const v: VideoTag = { ...videoOf(new Map([["asset", "a"]]))!, ...more };
  return (
    `<ss-video asset="${asset}"${whenOf(v)}${said("volume", heard(v.volume), 1)}${v.loop ? " loop" : ""}${said("fit", v.fit, "contain")}${trimmed(v.trimStart, null)}` +
    `${said("duck", v.duck, "off")}${v.bus === null ? "" : ` bus="${v.bus}"`}></ss-video>`
  );
}

/** The longest a look's own tags are, written by standInTags. */
export const STAND_IN_TAGS_MAX = 12_000;
/** The effects and sounds of an alert's HTML, which stand in for the alert's own, by themselves. "": it has none, and the alert keeps its own. */
export function standInTags(html: string): string {
  const { effects, sounds } = readAnimationTags(html);
  const written = [
    ...effects.map(({ kind, ...effect }) => writeEffect(kind, effect)),
    ...sounds.map(({ name, asset, ...sound }) => writeSound(name === null ? { asset } : { name }, sound)),
  ].join("");
  return written.length > STAND_IN_TAGS_MAX ? "" : written;
}
