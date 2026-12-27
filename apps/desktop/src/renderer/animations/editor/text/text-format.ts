/**
 * Words, lists and small rules for S-A10, "Text and variables" (mock-up docs/v2/mockups/
 * animation.html #S-A10). Pure, so it is tested alone (text-format.unit.test.ts).
 *
 *   Variables   which chips "Click to add" offers and the sample table lists: the five the mock-up
 *               shows, what the alerts and commands that play the animation give, and anything the
 *               words or samples already use; with the mock-up's words for each.
 *   Warning     "This animation is used by the Follow alert. A follow has no amount or message, so
 *               those chips would be left blank there."
 *   Samples     the defaults "Reset" puts back, and "Try it with" (a very long name, emoji,
 *               right-to-left words).
 *   Fit         the stage's "Shrunk to 62% to fit the box", from the player's layout report.
 *   Counts      "{months|1 month|# months}": the forms a number variable reads in.
 *   Fonts       the weights a font has, fonts on this computer grouped by family, a font file's
 *               family name.
 */
import {
  ALERT_TYPES,
  ALERT_VARIABLE_WORDS,
  ANIMATION_LIMITS,
  animationTextVariables,
  variableNameSchema,
  type AnyAlertKey,
  type AnimationUserKind,
} from "@showsteward/protocol";
import { LONG_NAME } from "../../animations-format.js";

// ---------- variables ----------

/** The chips S-A10 shows, in its order, for any animation. */
export const BASE_VARIABLES = ["user", "amount", "message", "months", "reward"] as const;

/** S-A10's words for its five, then the alert editor's (S-10) and the command editor's (S-13). */
const WORDS: Readonly<Record<string, string>> = {
  user: "The viewer's name. Always there.",
  amount: "Donations, cheers and gifted subs.",
  message: "Their message, if they wrote one.",
  months: "Months subscribed. Subs only.",
  reward: "Name of the channel point reward.",
  login: "Their Twitch login name.",
  input: "What they typed after the command, or for the reward.",
  args: "What they typed after the command.",
  game: "Your current game.",
  uptime: "How long you have been live.",
  command: "The command's name.",
  commands: "A list of the commands that are switched on.",
  ad_left: "Seconds until an ad starts, or ends. It counts down on stream.",
  ad_in: "How long until the ad, in words.",
  ad_length: "How long the ad break is, in words.",
  song: "The track viewers can hear.",
  song_artist: "Who that track is by.",
  top_cheerer: "Who has cheered the most bits this stream.",
  top_gifter: "Who has gifted the most subs this stream.",
  top_donation: "The biggest donation this stream.",
  next_stream: "When your next stream is, from your Twitch schedule.",
  won: "What a slots jackpot paid, or everything a heist crew took home.",
  bet: "What was bet on the slots.",
  crew: "How many of a heist crew got away.",
  winners: "The names of those who got away from a heist.",
  "1": "The first word typed after the command. {2} to {9} are the next ones.",
};

/** What a variable is, for the sample table and the chips' tooltips. */
export function variableWords(name: string): string {
  const words = WORDS[name] ?? ALERT_VARIABLE_WORDS[name];
  if (words) return words.endsWith(".") ? words : `${words}.`;
  return "Filled in when the animation plays.";
}

/**
 * The variables S-A10 offers: its five, then what the animation's triggers give (`offered`, one list
 * per alert, command or reward that plays it), then what its words and samples already use. A
 * command's {2} to {9} are left to the words for {1}. At most ANIMATION_LIMITS.maxSamples.
 */
export function variableChoices(words: readonly string[], samples: readonly string[], offered: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  const add = (name: string): void => {
    if (!out.includes(name) && variableNameSchema.safeParse(name).success) out.push(name);
  };
  BASE_VARIABLES.forEach(add);
  for (const list of offered) for (const name of list) if (!/^[2-9]$/.test(name)) add(name);
  words.forEach(add);
  samples.forEach(add);
  return out.slice(0, ANIMATION_LIMITS.maxSamples);
}

/** "{user}" and "{count|a sub|# subs}" both name "user" and "count": the variables a text uses. */
export const textVariables = (text: string): string[] => animationTextVariables(text);

// ---------- the warning ----------

/** How S-A10 speaks of one event: "A follow has no amount or message". */
const EVENT_WORDS: Readonly<Record<AnyAlertKey, string>> = {
  follow: "A follow",
  subscription: "A new sub",
  resub: "A resub",
  gift: "A gift of subs",
  cheer: "A cheer",
  raid: "A raid",
  donation: "A donation",
  membership: "A membership",
  "shop-order": "A shop order",
  commission: "A commission",
  "chat-gift": "A gift to chat",
  reward: "A channel reward",
  "hype-train": "A Hype Train",
  "catch-up": "A catch-up",
  "watch-streak": "A watch streak",
  "sub-upgrade": "A sub upgrade",
  "pay-it-forward": "A gift paid forward",
  "bits-badge": "A bits badge",
  "mod-anniversary": "A mod anniversary",
  "slots-jackpot": "A slots jackpot",
  "big-heist": "A big heist",
  "twitch-reward": "One of Twitch's own rewards",
  "power-up": "A Power-up",
};

/** One alert, command or reward that plays the animation, and what its events give. */
export interface TextUser {
  readonly where: AnimationUserKind;
  readonly name: string;
  /** The alert type, for an alert. */
  readonly alertType?: AnyAlertKey | undefined;
  /** What its events give; null when not known. */
  readonly offered: readonly string[] | null;
}

/** Filled in whatever plays the animation: none of them comes from its event. */
const ALWAYS_GIVEN: ReadonlySet<string> = new Set(["game", "uptime", "song", "song_artist", "top_cheerer", "top_gifter", "top_donation", "next_stream"]);

/** "a", "a and b", "a, b and c" (or with "or"). */
export function andList(items: readonly string[], word = "and"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
}

/** "the Follow alert", "!hype", "the Hydrate reward". */
function userName(user: TextUser): string {
  if (user.where === "command") return user.name.startsWith("!") ? user.name : `!${user.name}`;
  return `the ${user.name}`;
}

/**
 * S-A10's warning: for each trigger, which of the offered chips its events do not give (they would
 * be left blank there). Null when every trigger gives them all, or nothing plays the animation.
 */
export function blankWarning(users: readonly TextUser[], chips: readonly string[]): string | null {
  const known = users.filter((u): u is TextUser & { offered: readonly string[] } => u.offered !== null);
  const lines: string[] = [];
  for (const user of known) {
    const missing = chips.filter((c) => !user.offered.includes(c) && !ALWAYS_GIVEN.has(c));
    if (missing.length === 0) continue;
    const who = user.alertType ? EVENT_WORDS[user.alertType] : userName(user).replace(/^the /, "The ");
    lines.push(`${who} has no ${andList(missing, "or")}, so ${missing.length === 1 ? "that chip" : "those chips"} would be left blank there.`);
  }
  if (lines.length === 0) return null;
  const names = andList(users.map(userName));
  const shown = lines.slice(0, 3);
  const more = lines.length > shown.length ? ` ${lines.length - shown.length} more would leave chips blank too.` : "";
  return `This animation is used by ${names}. ${shown.join(" ")}${more}`;
}

/** The alert type an alert rule is for, from its "alert:<type>" tag or its first trigger. */
export function alertTypeOf(tags: readonly string[], firstEvent: string | undefined): AnyAlertKey | undefined {
  const tag = tags.find((t) => t.startsWith("alert:"));
  return (ALERT_TYPES.find((t) => `alert:${t.key}` === tag) ?? ALERT_TYPES.find((t) => t.events.includes(firstEvent ?? "")))?.key;
}

// ---------- samples ----------

/** What "Reset" puts back (S-A10's table, with S-A05's short sample name). */
export const DEFAULT_SAMPLES: Readonly<Record<string, string>> = {
  user: "mossy_owl",
  amount: "£5.00",
  message: "love the stream, keep it up",
  months: "14",
  reward: "Hydrate",
  bits: "500",
  count: "5",
  viewers: "42",
  tier: "Tier 1",
  currency: "GBP",
  recipient: "Rookwood",
  input: "time for a drink",
  level: "3",
  login: "mossy_owl",
  game: "Minecraft",
  uptime: "2 hours 14 minutes",
  song: "Paperweight Waltz",
  song_artist: "Hold Music Heroes",
  top_cheerer: "PixelPanda (2,500 bits)",
  top_gifter: "Wren (10 subs)",
  top_donation: "Oakley (£25.00)",
  next_stream: "Wednesday 6 January at 19:00 UK time",
  service: "Ko-fi",
  charity: "SpecialEffect",
  joined: "became a member",
  items: "2",
  won: "1,000",
  bet: "50",
  crew: "3",
  winners: "alexplays, mossy_owl, Rookwood",
};

/** The samples after "Reset": the defaults for the variables shown, and nothing else. */
export function resetSamples(names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = DEFAULT_SAMPLES[name];
    if (value !== undefined) out[name] = value;
  }
  return out;
}

/**
 * The words the preview uses: the animation's own samples, with the usual sample for any
 * variable that has none yet. A sample cleared on purpose ("") stays blank.
 */
export function previewSamples(samples: Readonly<Record<string, string>>, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = { ...samples };
  for (const name of names) {
    const value = DEFAULT_SAMPLES[name];
    if (out[name] === undefined && value !== undefined) out[name] = value;
  }
  return out;
}

/** "Try it with": sample words that test how the text copes. */
export interface TextTry {
  readonly label: string;
  /** Spoken with the button. */
  readonly hint: string;
  readonly values: Readonly<Record<string, string>>;
}

export const TEXT_TRIES: readonly TextTry[] = [
  {
    label: "A very long name",
    hint: "A 35-letter name, as long as display names get",
    values: { user: LONG_NAME },
  },
  {
    label: "Emoji",
    hint: "A name and a message with emoji in them",
    values: { user: "✨StarDust✨", message: "GG 🎉🔥 that was amazing 😂" },
  },
  {
    label: "Right-to-left",
    hint: "A name and a message in Arabic, which reads right to left",
    values: { user: "ليلى_تلعب", message: "بث رائع، شكرا جزيلا" },
  },
];

// ---------- fit ----------

/** What the player's layout report says about one text layer. */
export interface TextFit {
  readonly shrink: number | null;
  readonly overflowed: boolean;
  readonly clippedLines: number;
}

/** The stage's chip under the text box (S-A10 "Shrunk to 62% to fit the box"); null when the words fit as they are. */
export function fitWords(fit: TextFit | null, overflow: "shrink" | "wrap" | "ellipsis", maxLines: number): { text: string; tone: "warn" | "bad" } | null {
  if (!fit) return null;
  const pct = Math.round((fit.shrink ?? 1) * 100);
  if (overflow === "shrink") {
    if (fit.overflowed)
      return {
        text: `Still too long at ${pct}%: the end is cut off`,
        tone: "bad",
      };
    return pct < 100 ? { text: `Shrunk to ${pct}% to fit the box`, tone: "warn" } : null;
  }
  if (overflow === "wrap") {
    if (fit.clippedLines > 0)
      return {
        text: `${fit.clippedLines} more ${fit.clippedLines === 1 ? "line" : "lines"} left out: it shows ${maxLines} at most`,
        tone: "warn",
      };
    return null;
  }
  return fit.overflowed ? { text: 'Cut off with "…" to fit the box', tone: "warn" } : null;
}

/** The radio's sample for "Cut it off with …": "xX_TheLegend…". */
export function cutSample(words: string, letters = 12): string {
  const chars = [...words];
  return chars.length <= letters ? words : `${chars.slice(0, letters).join("")}…`;
}

// ---------- counts ----------

/** Variables that hold a number, so their words can change with it ("1 month", "14 months"). */
export const NUMBER_VARIABLES = ["count", "months", "bits", "viewers", "level"] as const;

const TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})(?:\|([^{}|]*)\|([^{}|]*))?\}/g;

/** A number variable in the words, and how it reads now (null: as the plain number). */
export interface CountUse {
  readonly name: string;
  readonly forms: { readonly one: string; readonly other: string } | null;
}

/** The number variables a text uses, each once, with the forms its first use has. */
export function countUses(text: string): CountUse[] {
  const out: CountUse[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const name = match[1];
    if (name === undefined || !(NUMBER_VARIABLES as readonly string[]).includes(name) || out.some((u) => u.name === name)) continue;
    out.push({
      name,
      forms: match[2] !== undefined && match[3] !== undefined ? { one: match[2], other: match[3] } : null,
    });
  }
  return out;
}

/** A form as the document can hold it: no braces or bars, one line, not too long. */
export const cleanForm = (form: string): string => form.replace(/[{}|]/g, "").replace(/\s+/g, " ").slice(0, 60);

/** Suggested forms for a variable: "1 month" and "# months". */
export function suggestedForms(name: string): { one: string; other: string } {
  const noun: Readonly<Record<string, [string, string]>> = {
    count: ["sub", "subs"],
    months: ["month", "months"],
    bits: ["bit", "bits"],
    viewers: ["viewer", "viewers"],
    level: ["level", "levels"],
  };
  const [one, many] = noun[name] ?? ["", ""];
  return name === "level" ? { one: "level #", other: "level #" } : { one: `# ${one}`.trim(), other: `# ${many}`.trim() };
}

/**
 * The words with every use of `name` reading in these forms ("{months|# month|# months}"), or as
 * the plain number again (null). Nothing else changes; a result too long for a text layer is
 * refused (null).
 */
export function withCountForms(text: string, name: string, forms: { one: string; other: string } | null): string | null {
  const next = text.replace(TOKEN, (token: string, found: string | undefined) => {
    if (found !== name) return token;
    return forms ? `{${name}|${cleanForm(forms.one)}|${cleanForm(forms.other)}}` : `{${name}}`;
  });
  return next.length > ANIMATION_LIMITS.maxTextLength ? null : next;
}

/** How a count reads for a value, for the editor's example ("1 month · 14 months"). */
export function countExample(forms: { one: string; other: string }, value: string): string {
  return (value.trim() === "1" ? forms.one : forms.other).replaceAll("#", value);
}

// ---------- fonts ----------

export const WEIGHT_WORDS: Readonly<Record<number, string>> = {
  100: "Thin",
  200: "Extra light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semibold",
  700: "Bold",
  800: "Extra bold",
  900: "Black",
};

export const weightWords = (weight: number): string => WEIGHT_WORDS[weight] ?? String(weight);

/** A slant as words, for a screen reader: "Upright", "Leans right 14 degrees", "Leans left 6 degrees". */
export const slantWords = (degrees: number): string =>
  degrees === 0 ? "Upright" : `Leans ${degrees > 0 ? "right" : "left"} ${Math.abs(degrees)} degree${Math.abs(degrees) === 1 ? "" : "s"}`;

/** The weight a style name means ("Bold Italic" 700, "SemiLight" 350 rounded to 300, "Regular" 400). */
export function styleWeight(style: string): number {
  const s = style.toLowerCase().replace(/[\s_-]+/g, "");
  const table: [RegExp, number][] = [
    [/hairline|thin/, 100],
    [/(extra|ultra)light/, 200],
    [/(semi|demi)light/, 300],
    [/light/, 300],
    [/medium/, 500],
    [/(semi|demi)bold/, 600],
    [/(extra|ultra)bold/, 800],
    [/bold/, 700],
    [/black|heavy/, 900],
  ];
  return table.find(([re]) => re.test(s))?.[1] ?? 400;
}

/** One face the Local Font Access API reports (FontData). */
export interface LocalFace {
  readonly family: string;
  readonly style: string;
}

/** A font family on this computer: the weights it has, and whether it has italics of its own. */
export interface LocalFamily {
  readonly family: string;
  readonly weights: readonly number[];
  readonly italic: boolean;
}

/** A family name a document can hold (animation.ts: letters, digits, spaces, "-" and "_"). */
export const isStorableFamily = (family: string): boolean => /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/.test(family);

/** The fonts on this computer, one entry per family, A to Z; families a document cannot name are left out. */
export function localFamilies(faces: readonly LocalFace[]): LocalFamily[] {
  const byFamily = new Map<string, { weights: Set<number>; italic: boolean }>();
  for (const face of faces) {
    const family = face.family.trim();
    if (!isStorableFamily(family)) continue;
    const entry = byFamily.get(family) ?? {
      weights: new Set<number>(),
      italic: false,
    };
    const italic = /italic|oblique/i.test(face.style);
    entry.weights.add(styleWeight(face.style));
    entry.italic ||= italic;
    byFamily.set(family, entry);
  }
  return [...byFamily.entries()]
    .map(([family, e]) => ({
      family,
      weights: [...e.weights].sort((a, b) => a - b),
      italic: e.italic,
    }))
    .sort((a, b) => a.family.localeCompare(b.family, "en", { sensitivity: "base" }));
}

/** A font file's family name for the document, from its name in the media library: "BlockyCraft.ttf" -> "BlockyCraft". */
export function assetFamily(name: string): string {
  const base = name.replace(/\.(ttf|otf|woff2?)$/i, "");
  const clean = base
    .replace(/[^A-Za-z0-9 _-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64)
    .trim();
  return clean === "" ? "My font" : clean;
}

/** OpenType name ids: 16 the typographic family ("Rocket" for every weight), 1 the family ("Rocket Black"). */
const NAME_TYPOGRAPHIC_FAMILY = 16;
const NAME_FAMILY = 1;

/**
 * The family a TrueType or OpenType file names itself by, from its "name" table (UX-142): so a font
 * of the streamer's own is called "Rocket", as the font itself and S-A14 say, not
 * "rocket-display-heavy" from its file name. The typographic family first, then the family; the
 * Windows English record first. Null for anything else (a WOFF2 file, whose tables are packed, or
 * a file this cannot read): the file name is used then. Never throws.
 */
export function sfntFamily(bytes: Uint8Array): string | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = view.getUint32(0);
    if (version !== 0x00010000 && version !== 0x4f54544f /* OTTO */ && version !== 0x74727565 /* true */) return null;
    const tables = view.getUint16(4);
    let table = -1;
    for (let i = 0; i < tables && 12 + i * 16 + 16 <= bytes.byteLength; i++) {
      const at = 12 + i * 16;
      if (String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!) === "name") table = view.getUint32(at + 8);
    }
    if (table < 0) return null;
    const count = view.getUint16(table + 2);
    const strings = table + view.getUint16(table + 4);
    const found: { rank: number; text: string }[] = [];
    for (let i = 0; i < count; i++) {
      const at = table + 6 + i * 12;
      const [platform, encoding, language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => view.getUint16(at + o)) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      if (id !== NAME_TYPOGRAPHIC_FAMILY && id !== NAME_FAMILY) continue;
      const raw = bytes.subarray(strings + offset, strings + offset + length);
      let text: string;
      if (platform === 3 || platform === 0) {
        let s = "";
        for (let c = 0; c + 1 < raw.length; c += 2) s += String.fromCharCode((raw[c]! << 8) | raw[c + 1]!);
        text = s;
      } else if (platform === 1 && encoding === 0) text = String.fromCharCode(...raw);
      else continue;
      const english = platform === 3 ? language === 0x409 : platform === 1 ? language === 0 : true;
      found.push({ rank: (id === NAME_TYPOGRAPHIC_FAMILY ? 0 : 4) + (platform === 3 ? 0 : 2) + (english ? 0 : 1), text: text.trim() });
    }
    const best = found.filter((f) => f.text !== "").sort((a, b) => a.rank - b.rank)[0];
    if (!best) return null;
    const family = assetFamily(best.text);
    return family === "My font" ? null : family;
  } catch {
    return null;
  }
}

/** The weight closest to `weight` among those a font has (the lighter one on a tie). */
export function nearestWeight(weights: readonly number[], weight: number): number {
  if (weights.length === 0) return weight;
  return weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), weights[0]!);
}
