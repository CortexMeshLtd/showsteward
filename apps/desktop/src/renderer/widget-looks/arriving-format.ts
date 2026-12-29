/**
 * The words for widgets' HTML on its way in and out of files (S-O38, S-O51 to S-O54, S-O78; decisions 72, 73 and 76). Pure,
 * so it is tested alone. What each kind is called is in LOOK_KIND_WORDS, so a new kind needs nothing here.
 */
import {
  isLookWidgetType,
  LOOK_LIMITS,
  LOOK_TYPES,
  type AlertsTried,
  type ArrivedLookInfo,
  type LeavingLook,
  type LookMoves,
  type LookReport,
  type LookType,
  type OwnTheme,
  type OwnThemeExportCheck,
  type PlayerTheme,
  type ThemeExportKind,
} from "@showsteward/protocol";
import { spell, spelt, type IconName } from "@showsteward/ui";
import { unseenRow } from "../alert-looks/alert-looks-format.js";
import { bytesWords } from "../assets/assets-format.js";
import { LOOK_KIND_WORDS } from "../overlays/look-routes.js";
import { drawnAsAll, dropsRow, undrawnWords, unusedSettings, usesStyle, type LookSource } from "../overlays/looks-format.js";

export const upperFirst = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
/** "for goal bars". What the file says it is for, when that is nothing known here. */
export const forKind = (look: { type: LookType | null; widget?: string }): string =>
  look.type ? `for ${LOOK_KIND_WORDS[look.type].many}` : look.widget ? `for "${look.widget}" widgets` : "for a kind of widget that isn't known here";

/** "2 widgets", "the alerts", "the alerts, the sound alert and 2 widgets". A kind that isn't known here is a widget's. */
export const whoseHtml = (types: readonly (LookType | null)[]): string => {
  const widgets = types.filter((type) => type === null || isLookWidgetType(type)).length;
  const others = LOOK_TYPES.filter((type) => !isLookWidgetType(type) && types.includes(type));
  return listOf([
    ...others.map((type) => (type === "alert" ? "the alerts" : `the ${LOOK_KIND_WORDS[type].each}`)),
    ...(widgets > 0 ? [`${widgets} widget${widgets === 1 ? "" : "s"}`] : []),
  ]);
};

export const listOf = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)!}` : (words[0] ?? ""));
const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const numberWord = (n: number): string => NUMBERS[n] ?? String(n);

// ---------------------------------------------------------------- one, looked at (S-O38, S-O53)

export interface InsideRow {
  readonly tone: "good" | "info" | "warn" | "bad" | "wait";
  readonly title: string;
  readonly text: string;
}

interface Whole {
  readonly bytes: number;
  readonly files: readonly { readonly name: string; readonly kind: "picture" | "font" }[];
  readonly source: LookSource;
}

function filesRow(files: Whole["files"]): InsideRow {
  const net = "Nothing is loaded from the internet";
  if (files.length === 0) return { tone: "good", title: "No pictures of its own", text: net };
  const names = files.map((f) => f.name).join(", ");
  const kinds = new Set(files.map((f) => f.kind));
  const what = kinds.size > 1 ? "file" : files[0]!.kind;
  return {
    tone: "good",
    title: files.length === 1 ? `One ${what}, ${names}` : `${numberWord(files.length)} ${what}s, ${names}`,
    text: `${files.length === 1 ? "Comes" : "They come"} with the file. ${net}`,
  };
}

function themeRow(type: LookType, source: LookSource): InsideRow {
  const font = usesStyle(source, "--ss-font");
  const colours = ["--ss-accent", "--ss-card", "--ss-card-text"].some((name) => usesStyle(source, name));
  const align = unusedSettings(type, source).align ? ", and Text position isn't used" : "";
  if (font && colours)
    return { tone: "info", title: spell("Uses your theme's font and colours"), text: align ? "Text position isn't used" : "Both change when your theme does" };
  if (font) return { tone: "info", title: "Uses your theme's font", text: spelt`Its colours are its own${align}` };
  if (colours) return { tone: "info", title: spell("Uses your theme's colours"), text: `Its font is its own${align}` };
  return { tone: "info", title: spell("Its font and colours are its own"), text: `It looks the same in every theme${align}` };
}

export interface Drawn {
  /** The picture has been drawn, and how quickly is known: it has been seen as it is. */
  readonly seen: boolean;
  /** Why it can't be kept, once it has been drawn or couldn't be. */
  readonly cant: "undrawn" | "stuck" | null;
  readonly row: InsideRow;
  /** The kinds of alert it doesn't show the words of. */
  readonly unseen: InsideRow | null;
}

/** How its picture is doing. Nothing is kept before it has been drawn, and HTML for alerts as every kind of alert. */
export function drawnState(
  drawn: { state: LookReport["state"]; why?: LookReport["why"]; file?: string; ms?: number; moves?: LookMoves; alerts?: AlertsTried } | null | undefined,
  type: LookType | null = null,
): Drawn {
  const { changes, bestMs, mostMs } = LOOK_LIMITS.draw;
  const back = "ShowSteward goes back to the built-in one if it slows your stream";
  const tested = `Tested with ${changes} changes in a row`;
  const failed = undrawnWords(drawn);
  const stuck = drawn?.state === "stuck" || Boolean(drawn?.alerts?.stuck);
  if (failed && stuck)
    return {
      seen: false,
      cant: "stuck",
      row: { tone: "bad", title: failed, text: "Your viewers would wait for it, so it can't be used" },
      unseen: null,
    };
  if (failed) return { seen: false, cant: "undrawn", row: { tone: "bad", title: "It couldn't be drawn", text: failed }, unseen: null };
  const ms = drawn?.ms;
  if (drawn?.state !== "shown" || ms === undefined)
    return { seen: false, cant: null, row: { tone: "wait", title: "Drawing it", text: "It can be kept once you have seen it" }, unseen: null };
  if (type === "alert" && !drawnAsAll(type, drawn))
    return {
      seen: false,
      cant: null,
      row: { tone: "wait", title: "Drawing it as every kind of alert", text: "It can be kept once that is done" },
      unseen: null,
    };
  const drops = dropsRow(drawn.moves);
  return {
    seen: true,
    cant: null,
    row:
      ms > mostMs
        ? { tone: "warn", title: "Slow to draw", text: `${ms.toFixed(1)} ms a change on this PC. ${back}` }
        : drops
          ? { tone: "warn", title: drops.title, text: `${drops.text}. ${back}` }
          : ms > bestMs
            ? { tone: "warn", title: "A little slow to draw", text: `${tested}. ${back}` }
            : { tone: "good", title: "Quick to draw", text: tested },
    unseen: unseenRow(drawn.alerts?.blank ?? []),
  };
}

/** S-O70: what HTML for alerts can't do is what matters most of it. */
const forAlerts = (whole: Whole, draw: InsideRow, unseen: InsideRow | null): InsideRow[] => [
  { tone: "good", title: "Nothing in it can run as a program", text: `No scripts, and nothing from the internet. HTML and CSS, ${bytesWords(whole.bytes)}` },
  { tone: "good", title: "It can't see your alerts", text: "It is only given the words for the alert that is playing" },
  { tone: "good", title: "It can't change when an alert plays", text: "Nor how long, how loud, or what comes next" },
  ...(whole.files.length > 0 ? [filesRow(whole.files)] : []),
  draw,
  ...(unseen ? [unseen] : []),
];

/** S-O53 "What's inside". */
export const insideRows = (type: LookType, whole: Whole, draw: InsideRow, unseen: InsideRow | null = null): InsideRow[] =>
  type === "alert" ? forAlerts(whole, draw, unseen) : forWidgets(type, whole, draw);
const forWidgets = (type: LookType, { bytes, files, source }: Whole, draw: InsideRow): InsideRow[] => [
  { tone: "good", title: `HTML and CSS, ${bytesWords(bytes)}`, text: "Nothing in it can run as a program" },
  filesRow(files),
  draw,
  themeRow(type, source),
];

// ---------------------------------------------------------------- what is wrong with one

/** "Two things in it aren't allowed in a widget." */
export const notAllowed = (errors: number, type: LookType | null = null): string =>
  `${numberWord(errors)} ${errors === 1 ? "thing in it isn't" : "things in it aren't"} allowed in ${inWhat(type)}.`;
/** "an alert", "a name tag"; "a widget" for all that is put on a layout by itself. */
export function inWhat(type: LookType | null): string {
  if (type === null || isLookWidgetType(type)) return "a widget";
  const { each } = LOOK_KIND_WORDS[type];
  return `${/^[aeiou]/.test(each) ? "an" : "a"} ${each}`;
}

type Arrived = Pick<ArrivedLookInfo, "state" | "type" | "name" | "widget" | "hash" | "errors">;
/** The kinds that already have HTML in the theme "Replace mine" replaces: what isn't added leaves that as it is. */
export type Stays = ReadonlySet<LookType>;
const NONE_STAYS: Stays = new Set();

/** What the streamer said of one: kept, left out, or it turned out not to be fit to keep. */
export type LookAnswer = "kept" | "left" | NonNullable<Drawn["cant"]>;

export type LookStanding =
  | "ask"
  | "kept"
  | "left"
  | "bad"
  /** Only an update helps. */
  | "newer";

export function standing(look: Arrived, answer: LookAnswer | undefined): LookStanding {
  if (look.state === "newer") return "newer";
  if (look.state === "problems" || answer === "undrawn" || answer === "stuck") return "bad";
  return answer === "kept" ? "kept" : answer === "left" ? "left" : "ask";
}

/** The line under its name in S-O52's list. */
export function standingLine(look: Arrived, answer: LookAnswer | undefined, stays: Stays = NONE_STAYS): string {
  const kind = upperFirst(forKind(look));
  switch (standing(look, answer)) {
    case "ask":
      return `${kind} · passed every check`;
    case "kept":
      return kind;
    case "left":
      return look.type && stays.has(look.type) ? "Left out. The one you have stays" : "Left out. The built-in one is used there";
    case "newer":
      return `${kind} · made by a newer ShowSteward`;
    case "bad":
      if (answer === "stuck") return `${kind} · it never finishes drawing`;
      if (answer === "undrawn") return `${kind} · it couldn't be drawn`;
      return `${kind} · ${look.errors === 1 ? "1 line isn't" : `${look.errors} lines aren't`} allowed in ${inWhat(look.type)}`;
  }
}

/** S-O54's line under "The rest of the theme is fine", for those that can't come in. */
export function restIsFine(looks: readonly Arrived[], answers: ReadonlyMap<string, LookAnswer>, stays: Stays = NONE_STAYS): string {
  const of = (which: LookStanding) => looks.filter((l) => standing(l, answers.get(l.hash ?? "")) === which);
  const bad = [...new Set(of("bad").flatMap((l) => (l.type ? [l.type] : [])))];
  const many = (types: readonly LookType[]): string => upperFirst(listOf(types.map((type) => LOOK_KIND_WORDS[type].many)));
  const kept = bad.filter((type) => stays.has(type));
  const builtIn = bad.filter((type) => !stays.has(type));
  const newer = of("newer");
  return [
    builtIn.length > 0 && spelt`${many(builtIn)} will use the built-in HTML, in this theme's colours.`,
    kept.length > 0 && `${many(kept)} keep the HTML you have.`,
    ...newer.map((l) => (l.type ? `${upperFirst(LOOK_KIND_WORDS[l.type].many)} will look the way this theme draws it now.` : null)),
    newer.length > 0 && `After an update, import the file again to get ${listOf(newer.map((l) => l.name))}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

// ---------------------------------------------------------------- what an import did

/** "Photocopy Punk added to Your themes, without some of its HTML": which is in the line under it. */
export const withoutWords = (leftOut: number, inFile: number): string =>
  leftOut === 0 ? "" : leftOut === inFile ? ", without its HTML" : ", without some of its HTML";
/** The toast's second line: which were left out, by name. */
export const leftOutText = (names: readonly string[]): string | undefined =>
  names.length === 0
    ? undefined
    : `Left out: ${listOf(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)}. Import the file again to get ${names.length === 1 ? "it" : "them"}.`;

// ---------------------------------------------------------------- a theme's HTML (S-O51, S-O58)

/** A theme as the preview is asked to draw in it. */
export const lookTheme = (
  theme: Pick<OwnTheme, "look" | "parts"> & Partial<Pick<OwnTheme, "knobs">> & { picture?: string | null; font?: { asset: string; family: string } | null },
): PlayerTheme => ({
  look: theme.look,
  accent: null,
  font: "theme",
  own: { parts: theme.parts, ...(theme.knobs ? { knobs: theme.knobs } : {}), picture: theme.picture ?? null, font: theme.font ?? null },
});

/** S-O51: "It says "rookwood" on line 8 of its HTML. Anyone you send the file to can read it." Null when it says no such thing. */
export function saysWords(look: Pick<LeavingLook, "says">, what = "the file"): string | null {
  const [first, ...more] = look.says;
  if (!first) return null;
  const rest = more.length === 0 ? "" : more.length === 1 ? ", and in one more place" : `, and in ${more.length} more places`;
  return `It says "${first.word}" on line ${first.line} of its ${first.part.toUpperCase()}${rest}. Anyone you send ${what} to can read it.`;
}

/** Whether what is ticked fits in a page: too many pictures and fonts make one too big, never a file. */
export function pageTooBig(check: Pick<OwnThemeExportCheck, "looks" | "lookRoomBytes">, ticked: ReadonlySet<string>): string | null {
  const wanted = (check.looks ?? []).filter((l) => ticked.has(l.id)).reduce((sum, l) => sum + l.pageBytes, 0);
  if (check.lookRoomBytes === undefined || wanted <= check.lookRoomBytes) return null;
  return "The pictures and fonts in its HTML are too big for a page. Untick one, or export the theme file.";
}

/** The HTML in "In it": "the HTML and CSS of the alerts and 2 widgets". */
export const looksInIt = (types: readonly LookType[]): string | null => (types.length === 0 ? null : `the HTML and CSS of ${whoseHtml(types)}`);

/** Under each one that can go: "HTML and CSS, 2 KB", "HTML, CSS and 2 files, 40 KB". */
export const leavingLine = ({ bytes, files }: Pick<LeavingLook, "bytes" | "files">): string =>
  `${files.length === 0 ? "HTML and CSS" : `HTML, CSS and ${files.length === 1 ? "1 file" : `${files.length} files`}`}, ${bytesWords(bytes)}`;

/** Decision 76: HTML for one widget or alert is about the streamer's own layouts and alerts, so it never goes with a theme. */
export const onesLeftOut = (ones: number): string | null =>
  ones === 0 ? null : `Left out: the HTML that ${ones === 1 ? "1 widget or alert has for itself" : `${ones} widgets or alerts have for themselves`}.`;

/** S-O51's line for what stays behind. A channel's name typed in what is ticked goes with it, so it isn't promised then. */
export const notInIt = (named: boolean): string => `Not in it: your ${named ? "" : "channel, "}viewers, goal amounts, sign-ins, layouts or folders.`;

export const sayKind = (kind: ThemeExportKind): string => (kind === "page" ? "the page" : "the file");
export const SAMPLE_ICONS: Readonly<Record<InsideRow["tone"], IconName>> = { good: "check", info: "info", warn: "alert", bad: "x", wait: "clock" };
