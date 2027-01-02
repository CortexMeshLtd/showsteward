/**
 * What the one checker for a widget's own HTML and CSS says (decision 72; S-O33, O-34), pure: text in, lines and words out.
 * The Core asks it for every way in (packages/core/src/look-files/check.ts, which names the exact version by its hash), and
 * the exported theme page asks the same code about the looks in it (decision 73), so both say the same of the same lines.
 *
 * Anything that draws may be there: it refuses only what would run a script, load from outside, send or lead somewhere, and what
 * is too big to draw at all. What may be slow is advice, as only a PC can tell (LOOK_LIMITS.move).
 *
 * It says what is wrong early and on which line; the closed frame the look is drawn in is what keeps the stream safe if it
 * misses something (packages/core/src/overlay-server/look-page.ts, the player's look-frame), and each is tested without
 * the other.
 */
import { alertsWith, ALERT_LOOK_WORDS, type LookOwnWay } from "../alert-look-rules.js";
import {
  ANIMATION_STYLE_VARS,
  LOOK_ELEMENTS,
  LOOK_LIMITS,
  LOOK_MATH_ELEMENTS,
  LOOK_STYLE_VARS,
  LOOK_SVG_ELEMENTS,
  LOOK_VALUE,
  LOOK_VOID_ELEMENTS,
  isKnobVar,
  lookElementAllowed,
  lookKindOf,
  type LookFields,
  type LookSpace,
  type LookType,
} from "../widget-look-rules.js";
import type { LookCheck, LookProblem } from "../widget-looks.js";
import { isTagName, readAnimationTags } from "../animation-tags.js";
import { isOutside, LOOK_LOADING, lookAttributeFault, type LookAttributeFault } from "./attributes.js";
import { readCss, type CssToken } from "./css-tokens.js";
import { readHtml } from "./html-tokens.js";
import { addDrawn, drawingTrouble, newDrawing, type Drawing, type DrawnElement } from "./repeats.js";

type Add = (problem: Omit<LookProblem, "line"> & { at: number }) => void;
type Where = LookProblem["where"];

/** Told of at once. */
export const MOST_LOOK_PROBLEMS = 100;
const cut = (text: string, max = 40): string => {
  const plain = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").trim();
  return [...plain].length > max ? `${[...plain].slice(0, max - 1).join("")}…` : plain;
};

/** What an element with `data-fit` is given, to make its words fit (packages/player/src/look-frame/fit.ts). */
const FIT_VAR = "--fit";

/** The nearest known name, when only a letter or two differ. */
function nearest(name: string, known: readonly string[], most = 3): string | null {
  // Somebody's own CSS may hold thousands of names, and long ones: only a few that could be meant are measured.
  if (name.length > 60) return null;
  const distance = (a: string, b: string): number => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length]!;
  };
  const near = known.filter((k) => Math.abs(k.length - name.length) <= 3).slice(0, 200);
  const best = near.map((k) => ({ k, d: distance(name.toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= Math.max(1, Math.floor(best.k.length / 2)) && best.d <= most ? best.k : null;
}

/** Why an address can't be used; null when it names one of the look's own files. */
function addressProblem(address: string, files: ReadonlySet<string>): { short: string; text: string } | null {
  if (files.has(address)) return null;
  // As a browser reads one: without tabs and line ends, and with "\" as "/".
  const plain = address
    .replace(/[\t\n\r]/g, "")
    .trim()
    .replaceAll("\\", "/");
  const host = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i.exec(plain)?.[1];
  if (host !== undefined)
    return {
      short: "An address on the internet",
      text: `A widget can't load anything from the internet (${cut(host) || "no name"}). Use "Picture or font…" to add the picture to ShowSteward.`,
    };
  if (/^[a-z][a-z0-9+.-]*:/i.test(plain))
    return {
      short: "Not one of your files",
      text: `${cut(plain, 24)} can't be used here. Use "Picture or font…" to add a picture or font from your media library.`,
    };
  if (plain === "") return { short: "No file", text: 'There is no file named here. Use "Picture or font…" to add one.' };
  return { short: "Not one of its files", text: `There is no file called ${cut(plain)}. Use "Picture or font…" to add it.` };
}

// ---------------------------------------------------------------- CSS

/** Those browsers know. Any other is most likely a slip, so it is told of. */
const AT_RULES: readonly string[] =
  "media keyframes -webkit-keyframes font-face supports layer container property starting-style counter-style scope namespace page charset font-feature-values font-palette-values view-transition position-try function color-profile".split(
    " ",
  );
/** Moving these makes a browser lay the page out again, or paint a large area, for every frame. */
const SLOW_TO_MOVE: ReadonlySet<string> = new Set(
  "width height top left right bottom inset margin padding font-size line-height letter-spacing border-width gap filter backdrop-filter box-shadow text-shadow background-position background-size".split(
    " ",
  ),
);

/** `declared`: the values of its own that are set, in the CSS or in a style attribute. */
function checkCss(css: string, where: Where, files: ReadonlySet<string>, vars: readonly string[], base: number, add: Add, declared: Set<string>): void {
  const tokens = readCss(css);
  const problem = (severity: LookProblem["severity"], at: number, short: string, text: string, speed = false): void =>
    add({ severity, where, at: base + at, short, text, ...(speed ? { speed } : {}) });
  const inside: string[] = [];
  /** How many of those load what is in quotes in them, and how many blur: counted, as there may be thousands inside each other. */
  let loading = 0;
  let blurring = 0;
  const count = (name: string, by: 1 | -1): void => {
    if (LOOK_LOADING.has(name)) loading += by;
    if (name === "blur") blurring += by;
  };
  let depth = 0;
  let extra = false;
  /** Keyframes by name, with whether they move something slow; and what is animated without end. */
  const slowFrames = new Map<string, { at: number; property: string }>();
  const endless: { names: string[]; at: number }[] = [];
  let frames: { name: string; depth: number } | null = null;
  let declaration: { property: string; names: string[]; at: number } | null = null;
  /** What the declaration it is in sets, in a style attribute too; "" outside one. */
  let setting = "";
  let start = true;
  /** The @ rule whose first line this is. */
  let rule = "";
  const read: { name: string; at: number; instead: boolean }[] = [];
  const endDeclaration = (): void => {
    if (declaration && /^(?:-webkit-)?animation$/.test(declaration.property) && declaration.names.includes("infinite"))
      endless.push({ names: declaration.names, at: declaration.at });
    declaration = null;
    setting = "";
  };
  /** The theme and the easy settings give these, on the page itself: set again further in, they would stop working there. */
  const ours = ({ text, at }: { text: string; at: number }): void =>
    problem("warning", at, "One of the theme's settings", `${cut(text)} is set by the theme and the easy settings. Give a value of your own another name.`);
  const markAt = (index: number): string => {
    const next = tokens[index];
    return next?.kind === "mark" ? next.text : "";
  };

  tokens.forEach((token: CssToken, index) => {
    const wasStart = start;
    start = false;
    switch (token.kind) {
      case "unended":
        problem(
          "error",
          token.at,
          token.text === "comment" ? "Never closed" : token.text === "string" ? "A quote is never closed" : "A ) is missing",
          token.text === "comment"
            ? "This comment is never closed. Put */ where it ends."
            : token.text === "string"
              ? "This quote is never closed on its line."
              : "This url( is never closed. Put ) after the file's name.",
        );
        return;
      case "at": {
        if (token.text === "import") problem("error", token.at, "@import can't be used", "@import can't be used. Put all the CSS here.");
        else if (!AT_RULES.includes(token.text)) {
          const near = nearest(token.text, AT_RULES);
          problem(
            "warning",
            token.at,
            `@${cut(token.text)} does nothing`,
            `CSS has no @${cut(token.text)}, so what is in it is left out.${near ? ` Did you mean @${near}?` : ""}`,
          );
        }
        rule = token.text;
        const next = tokens[index + 1];
        if (rule === "property" && next?.kind === "name" && next.text.startsWith("--ss-")) ours(next);
        if (/keyframes$/.test(token.text) && (next?.kind === "name" || next?.kind === "string")) frames = { name: next.text, depth };
        return;
      }
      case "address":
      case "string": {
        // @namespace names a sort of element by an address, and image-set() a file's sort by type("image/png"): nothing is loaded.
        if (rule === "namespace" || inside.at(-1) === "type") return;
        // One in a value of the CSS's own (--picture: "https://…"), which another rule can load by the value's name.
        const kept = (setting.startsWith("--") || setting === "initial-value") && isOutside(token.text);
        const loads = token.kind === "address" || loading > 0 || kept;
        const names = [...token.text.matchAll(LOOK_VALUE)].length > 0;
        if (loads) {
          const wrong = token.text.startsWith("#") ? null : addressProblem(token.text, files);
          if (wrong) problem("error", token.at, wrong.short, wrong.text);
        } else if (names)
          problem(
            "warning",
            token.at,
            "Values go in the HTML",
            "A value such as {name} only works in the HTML. The CSS can use the numbers, such as --percent.",
          );
        return;
      }
      case "function":
        inside.push(token.text);
        count(token.text, 1);
        return;
      case "number": {
        const px = token.unit === "px" ? token.value : token.unit === "rem" || token.unit === "em" ? token.value * 16 : 0;
        if (blurring > 0 && px > LOOK_LIMITS.blurWarnPx)
          problem(
            "warning",
            token.at,
            "Slow to draw",
            `A blur of ${Math.round(px)} px is slow to draw, more so when it moves. Under ${LOOK_LIMITS.blurQuickPx} px is quick.`,
            true,
          );
        return;
      }
      case "name": {
        if (token.text.startsWith("--")) {
          if (markAt(index + 1) === ":" || inside.length === 0) declared.add(token.text);
          else read.push({ name: token.text, at: token.at, instead: markAt(index + 1) === "," });
        }
        if (wasStart && markAt(index + 1) === ":") {
          setting = token.text.toLowerCase();
          if (token.text.startsWith("--ss-")) ours(token);
        }
        if (wasStart && markAt(index + 1) === ":" && depth > 0) {
          const property = token.text.toLowerCase();
          declaration = { property, names: [], at: token.at };
          if (frames && SLOW_TO_MOVE.has(property) && !slowFrames.has(frames.name)) slowFrames.set(frames.name, { at: token.at, property });
          if (property === "backdrop-filter")
            problem("warning", token.at, "Slow to draw", "Blurring what is behind the widget is slow to draw, and OBS has nothing behind it to blur.", true);
        } else declaration?.names.push(token.text);
        return;
      }
      case "mark":
        switch (token.text) {
          case "(":
            inside.push("");
            return;
          case ")":
            count(inside.pop() ?? "", -1);
            return;
          case "{":
            endDeclaration();
            rule = "";
            depth++;
            start = true;
            return;
          case "}":
            endDeclaration();
            inside.length = loading = blurring = 0;
            if (depth === 0) {
              if (!extra) problem("error", token.at, "One } too many", "There is one closing } too many.");
              extra = true;
            } else depth--;
            if (frames && depth <= frames.depth) frames = null;
            start = true;
            return;
          case ";":
            endDeclaration();
            rule = "";
            start = true;
            return;
          case "<":
            if (/^<[/!]/.test(css.slice(token.at, token.at + 2)))
              problem("error", token.at, "HTML in the CSS", "This looks like HTML. The CSS can't hold any: put it in the HTML.");
            return;
        }
    }
  });
  if (where === "css" && depth > 0) problem("error", Math.max(0, css.trimEnd().length - 1), "A } is missing", "A closing } is missing somewhere above.");
  let told = 0;
  for (const { name, at, instead } of read) {
    if (told >= MOST_LOOK_PROBLEMS) break;
    if (declared.has(name) || vars.includes(name) || Object.hasOwn(LOOK_STYLE_VARS, name) || isKnobVar(name) || name === FIT_VAR) continue;
    const easy = name.startsWith("--ss-");
    // A style on one element can't see what the CSS tab declares.
    if (!easy && where === "html") continue;
    // With something to use in its place it may well never be set, unless it is a known name with one letter wrong.
    const near = nearest(name, [...Object.keys(LOOK_STYLE_VARS), ...vars, ...declared], instead && !easy ? 1 : undefined);
    if (instead && !easy && !near) continue;
    told++;
    problem(
      "warning",
      at,
      easy ? "Not one of the easy settings" : "Not set anywhere",
      `${easy ? `There is no easy setting called ${cut(name)}.` : `${cut(name)} isn't set anywhere.`}${near ? ` Did you mean ${near}?` : ""} The Values tab lists them all.`,
    );
  }
  for (const { names } of endless)
    for (const name of names) {
      const slow = slowFrames.get(name);
      if (!slow) continue;
      slowFrames.delete(name);
      problem(
        "warning",
        slow.at,
        "Slow to draw",
        `Moving ${slow.property} without end is slow to draw, as everything is worked out again for each frame. Use transform or opacity instead.`,
        true,
      );
    }
}

// ---------------------------------------------------------------- HTML

const FRAME: ReadonlySet<string> = new Set("iframe frame frameset object embed applet portal fencedframe".split(" "));
const MEDIA: ReadonlySet<string> = new Set("video audio source track bgsound".split(" "));
/** Known to a browser, with nothing in them that shows. */
const UNSEEN: ReadonlySet<string> = new Set(
  "base meta link title noscript slot template map area param noframes noembed plaintext xmp listing annotation-xml script style form canvas".split(" "),
);

function elementProblem(name: string, space: LookSpace): { short: string; text: string } {
  const shown = cut(name);
  const short = `<${shown}> can't be used`;
  if (name === "html" || name === "head" || name === "body")
    return {
      short: `<${name}> isn't needed`,
      text: `<${name}> can't be used: a widget is a piece of a page, not a whole one. Take it out and keep what is inside.`,
    };
  if (name === "script")
    return { short: "Scripts can't be used", text: "Scripts can't be used in this HTML. Use the values on the Values tab, and CSS for movement." };
  if (name === "style") return { short: "CSS goes in the CSS tab", text: "<style> can't be used here. Put the CSS in the CSS tab." };
  if (name === "form") return { short, text: "<form> can't be used, as nothing can be sent from a widget. Use a <div> instead." };
  if (name === "canvas") return { short, text: "<canvas> can't be used, as nothing can draw in it. Use <svg> or CSS instead." };
  if (FRAME.has(name)) return { short, text: `<${shown}> can't be used in this HTML. It can't show another page or program.` };
  if (MEDIA.has(name)) return { short, text: `<${shown}> can't be used in this HTML. It can have pictures, moving ones too, but no video or sound.` };
  if (UNSEEN.has(name)) return { short, text: `<${shown}> can't be used in this HTML.` };
  if (space === "html" && LOOK_SVG_ELEMENTS.has(name)) return { short: `<${shown}> outside a drawing`, text: `<${shown}> only works inside <svg>.` };
  if (space === "html" && LOOK_MATH_ELEMENTS.has(name)) return { short: `<${shown}> outside a sum`, text: `<${shown}> only works inside <math>.` };
  const near = nearest(name, [...{ html: LOOK_ELEMENTS, svg: LOOK_SVG_ELEMENTS, math: LOOK_MATH_ELEMENTS }[space]]);
  return {
    short: `<${shown}> isn't known`,
    text: `There is no <${shown}>${space === "html" ? "" : space === "svg" ? " in a drawing" : " in a sum"}.${near ? ` Did you mean <${near}>?` : ""}${space === "html" ? " A name of your own needs a hyphen in it, such as <my-box>." : ""}`,
  };
}

/** Which sort what is inside an element is, as a browser reads it. */
function spaceInside(space: LookSpace, name: string): LookSpace {
  if (space === "svg") return name === "foreignobject" || name === "desc" || name === "title" ? "html" : "svg";
  if (space === "math") return /^m(?:[inos]|text)$/.test(name) ? "html" : "math";
  return "html";
}

/** Null when it is only left out. */
function attributeProblem(
  fault: LookAttributeFault,
  { element, name, value }: { element: string; name: string; value: string },
  files: ReadonlySet<string>,
): { short: string; text: string } | null {
  const shown = cut(name);
  switch (fault) {
    case "script":
      return { short: `${shown} can't be used`, text: `${shown} runs a script, so it can't be used. Viewers can't click a widget either.` };
    case "picture":
      return addressProblem(value, files) ?? { short: "Not a picture", text: `${cut(value)} is a font.` };
    case "part":
      return { short: "An address in a drawing", text: `${shown} on <${cut(element)}> can only name a part of the same drawing, such as #glow.` };
    case "moves":
      return {
        short: "An address can't move",
        text: `<${cut(element)}> can't change ${cut(value)}. An address can't be put in later, and nor can anything that runs.`,
      };
    case "address":
      return {
        short: `${shown} can't be used`,
        text: value.trim().startsWith("#")
          ? "Links can't be used, as viewers can't click a widget."
          : (addressProblem(value, new Set())?.text ?? `${shown} can't be used in this HTML.`),
      };
    case "idle":
      return null;
  }
}

/** An animation (animation.ts) is given all an alert's HTML is, and any value at all: a command names its own. */
export type CheckedType = LookType | "animation";
const kindOf = (type: CheckedType): ReturnType<typeof lookKindOf> => lookKindOf(type === "animation" ? "alert" : type);

/** Every value the CSS can read: the widget's own, and those on each item of its lists (a message's `--name-colour`). */
function varsOf(type: CheckedType): string[] {
  const { vars, lists } = kindOf(type);
  const more = type === "animation" ? [ANIMATION_STYLE_VARS] : [];
  return [vars, ...more, ...Object.values(lists).map((list) => list.vars)].flatMap((some) => Object.keys(some));
}

/** Where each `{name}` of one piece of text is first written, looked for once each. */
function placesIn(html: string, from: number): (value: string) => number {
  const places = new Map<string, number>();
  return (value) => {
    let at = places.get(value);
    if (at === undefined) places.set(value, (at = Math.max(from, html.indexOf(value, from))));
    return at;
  };
}

/** Answers with how many elements there are. Each goes into `drawing` as well, a list's as often as the list may repeat it. */
function checkHtml(html: string, type: CheckedType, files: ReadonlySet<string>, strict: boolean, drawing: Drawing, add: Add, declared: Set<string>): number {
  const kind = kindOf(type);
  const vars = varsOf(type);
  let unknown = 0;
  const open: { name: string; at: number; inside: LookSpace; drawn: DrawnElement; fields: LookFields }[] = [];
  /** How many of each are open, so an end tag that closes nothing doesn't have to go through them all. */
  const opened = new Map<string, number>();
  const count = (name: string, by: 1 | -1): void => void opened.set(name, (opened.get(name) ?? 0) + by);
  let parts = 0;
  let deepSaid = false;
  const problem = (severity: LookProblem["severity"], at: number, short: string, text: string, speed = false): void =>
    add({ severity, where: "html", at, short, text, ...(speed ? { speed } : {}) });
  const neverClosed = (e: { name: string; at: number }): void =>
    problem("error", e.at, `<${cut(e.name)}> is never closed`, `This <${cut(e.name)}> is never closed. Add </${cut(e.name)}> where it ends.`);

  for (const token of readHtml(html)) {
    const top = open.at(-1);
    const fields: LookFields = top?.fields ?? kind;
    if (token.kind === "text") {
      const placeOf = placesIn(html, token.at);
      for (const match of token.text.matchAll(LOOK_VALUE)) {
        const name = match[1]!;
        if (type === "animation" || Object.hasOwn(fields.texts, name)) continue;
        // As many as are told of. More only take time.
        if (++unknown > MOST_LOOK_PROBLEMS * 4) break;
        const list = Object.keys(kind.lists).find((l) => Object.hasOwn(kind.lists[l]!.texts, name));
        if (list !== undefined && fields === kind) {
          problem(
            "error",
            placeOf(match[0]),
            `{${name}} is outside each="${list}"`,
            `{${name}} belongs to one ${list}, so it only works inside the part that has each="${list}".`,
          );
          continue;
        }
        const near = nearest(name, Object.keys(fields.texts));
        problem(
          "error",
          placeOf(match[0]),
          `No value called {${cut(name)}}`,
          `There is no value called {${cut(name)}}.${near ? ` Did you mean {${near}}?` : ""} The Values tab lists them all.`,
        );
      }
    } else if (token.kind === "comment") {
      if (!token.ended) problem("error", token.at, "Never closed", "This comment is never closed. Put --> where it ends.");
      else if (token.doctype) problem("warning", token.at, "Not needed", "A widget is a piece of a page, not a whole one, so this does nothing.");
    } else if (token.kind === "close") {
      const { name } = token;
      const at = (opened.get(name) ?? 0) > 0 ? open.findLastIndex((e) => e.name === name) : -1;
      if (at < 0) {
        if (LOOK_ELEMENTS.has(name) || LOOK_SVG_ELEMENTS.has(name) || LOOK_MATH_ELEMENTS.has(name))
          problem(
            "error",
            token.at,
            `</${cut(name)}> closes nothing`,
            `This </${cut(name)}> closes nothing. Take it out, or add <${cut(name)}> where it starts.`,
          );
        continue;
      }
      for (const left of open.splice(at + 1).reverse()) {
        neverClosed(left);
        count(left.name, -1);
      }
      open.pop();
      count(name, -1);
    } else {
      const { name, attributes } = token;
      parts++;
      const round = top?.inside ?? "html";
      const space: LookSpace = round === "html" && (name === "svg" || name === "math") ? name : round;
      const known = lookElementAllowed(space, name);
      if (isTagName(name) && type !== "animation" && type !== "alert")
        problem("warning", token.at, `<${name}> does nothing here`, `<${name}> only works in an alert or an animation, so it is left out.`);
      if (space !== "html" && !known && LOOK_ELEMENTS.has(name))
        problem(
          "warning",
          token.at,
          `<${cut(name)}> in a drawing`,
          space === "svg"
            ? `<${cut(name)}> doesn't show straight inside <svg>. Put it in a <foreignObject>, with a width and a height.`
            : `<${cut(name)}> doesn't show straight inside <math>. Put it in an <mtext>.`,
        );
      else if (!known) {
        const wrong =
          type === "animation" && MEDIA.has(name)
            ? {
                short: `<${cut(name)}> can't be used`,
                text: `<${cut(name)}> can't be used here. Use <ss-video asset="…"> for a video and <ss-sound asset="…"> for a sound.`,
              }
            : elementProblem(name, space);
        problem("error", token.at, wrong.short, wrong.text);
      }
      if (space === "svg" && /^(?:animate|set)/.test(name) && top?.name.startsWith("fe"))
        problem(
          "warning",
          token.at,
          "Slow to draw",
          "Moving a part of a filter is slow to draw, as the whole filter is worked out again for each frame.",
          true,
        );
      if (attributes.length > LOOK_LIMITS.attributes)
        problem(
          strict ? "error" : "warning",
          token.at,
          "Too many attributes",
          `This <${cut(name)}> has ${attributes.length} attributes. Up to ${LOOK_LIMITS.attributes} can be on one tag.`,
        );
      let inner = fields;
      for (const { name: attribute, value, at } of attributes.slice(0, strict ? LOOK_LIMITS.attributes : undefined)) {
        const shown = cut(attribute);
        if (attribute === "each") {
          const list = Object.hasOwn(kind.lists, value) ? kind.lists[value] : undefined;
          if (list) inner = list;
          else problem("error", at, "No such list", `This kind of widget has no list called ${cut(value) || "that"}.`);
        } else if (attribute === "style") checkCss(value, "html", files, vars, at, add, declared);
        else if (known || LOOK_ELEMENTS.has(name) || attribute.startsWith("on")) {
          const fault = lookAttributeFault(known ? space : "html", name, attribute, value, files);
          const wrong = fault && attributeProblem(fault, { element: name, name: attribute, value }, files);
          if (wrong) problem("error", at, wrong.short, wrong.text);
          // Every program that draws writes xmlns, and a browser knows it without.
          else if (fault && !attribute.startsWith("xmlns"))
            problem("warning", at, `${shown} does nothing`, `${shown} does nothing on <${cut(name)}> in a widget, so it is left out.`);
        }
        if (attribute !== "style" && attribute !== "each" && [...value.matchAll(LOOK_VALUE)].some((m) => Object.hasOwn(fields.texts, m[1]!)))
          problem("warning", at, "Values go between tags", "A value such as {name} only works between tags, not inside one.");
      }
      const drawn = addDrawn(
        drawing,
        name,
        new Map(attributes.map((a) => [a.name, a.value])),
        top?.drawn ?? drawing.root,
        inner !== fields && fields === kind ? LOOK_LIMITS.repeats : 1,
      );
      if (LOOK_VOID_ELEMENTS.has(name) || (token.closed && space !== "html")) continue;
      // What a browser never opens needs no end tag either.
      if (!known && /^(?:meta|link|base|source|track|embed|param|area|frame|html|head|body)$/.test(name)) continue;
      open.push({ name, at: token.at, inside: spaceInside(space, name), drawn, fields: inner });
      count(name, 1);
      if (open.length > LOOK_LIMITS.depth && !deepSaid) {
        deepSaid = true;
        problem("error", token.at, "Too deep", `This is ${open.length} tags deep. Up to ${LOOK_LIMITS.depth} can be inside each other.`);
      }
    }
  }
  for (const left of open.reverse()) neverClosed(left);
  return parts;
}

// ---------------------------------------------------------------- both

/** The length in UTF-8, without a copy of it. */
function bytesOf(text: string): number {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) continue;
    const pair = code >= 0xd800 && code < 0xdc00 && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) < 0xe000;
    bytes += code < 0x800 ? 1 : 2;
    // Two characters here, four bytes there.
    if (pair) i++;
  }
  return bytes;
}

/** Answers with the line of a place in the text, counted from 1. */
function linesIn(text: string): (at: number) => number {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (at) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= at) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
}

/** What a look is drawn from; `files`: the names of its own pictures and fonts. */
export interface LookSourceText {
  readonly html: string;
  readonly css: string;
  readonly files: readonly string[];
  /** An alert's look with its own way in and out. */
  readonly ownWay?: LookOwnWay | undefined;
  /** It is only now coming in, so limits from after some looks were made here hold for it. One kept already is only told of them. */
  readonly arriving?: boolean;
}

/** A value fewer alerts than this have is left empty by most of them. */
const FEW_ALERTS = 8;
/** Made to be empty: a theme draws something of its own in its place, so nobody is told that most alerts have none. */
const EMPTY_IS_MEANT: ReadonlySet<string> = new Set(["picture"]);
/** Advice for a look every alert may use (S-O67). */
function checkForAlerts({ html, css, ownWay }: LookSourceText, add: Add): void {
  /** Each is looked into once, where it is first written. */
  const used = new Set<string>();
  for (const token of readHtml(html)) {
    if (token.kind !== "text") continue;
    for (const match of token.text.matchAll(LOOK_VALUE)) {
      const name = match[1]!;
      if (used.has(name)) continue;
      used.add(name);
      if (Object.hasOwn(ALERT_LOOK_WORDS, name)) continue;
      if (EMPTY_IS_MEANT.has(name)) continue;
      const having = alertsWith(name);
      if (having.length === 0 || having.length >= FEW_ALERTS) continue;
      add({
        severity: "warning",
        where: "html",
        at: Math.max(token.at, html.indexOf(match[0], token.at)),
        short: "Empty in most alerts",
        text: `Only ${having.length > 1 ? `${having.slice(0, -1).join(", ")} and ${having.at(-1)} have` : `${having[0]} has`} {${name}}. The other alerts using this HTML leave it empty.`,
      });
    }
  }
  if (!["title", "user", "main"].some((name) => used.has(name)))
    add({
      severity: "warning",
      where: "html",
      at: 0,
      short: "Nobody's name is shown",
      text: "No line shows who the alert is for. Add {title} or {user}.",
    });
  if (ownWay && !/\.going-out(?![\w-])/.test(css))
    add({
      severity: "warning",
      where: "css",
      at: 0,
      short: "It just disappears",
      text: "It comes in and goes out by its own CSS, but nothing uses .going-out, so it vanishes at the end.",
    });
}

/** What the checks say about exactly this HTML, CSS and list of files. */
export function checkLookSource(type: CheckedType, source: LookSourceText): Omit<LookCheck, "hash"> {
  const { html, css, files: names } = source;
  const found: (Omit<LookProblem, "line"> & { at: number })[] = [];
  const add: Add = (problem) => void (found.length < MOST_LOOK_PROBLEMS * 4 && found.push(problem));
  const [htmlBytes, cssBytes] = [bytesOf(html), bytesOf(css)];
  const bytes = htmlBytes + cssBytes;
  let parts = 0;
  const most = type === "animation" ? LOOK_LIMITS.animationBytes : LOOK_LIMITS.bytes;
  if (bytes > most) {
    // Not read any further: the limit is also what keeps the reading quick.
    const kb = Math.ceil(bytes / 1024);
    add({
      severity: "error",
      where: cssBytes > htmlBytes ? "css" : "html",
      at: 0,
      short: "Too long",
      text: `This is ${kb} KB. The HTML and CSS together can be up to ${most / 1024} KB.`,
    });
  } else {
    const files = new Set(names);
    const declared = new Set<string>();
    const drawing = newDrawing(css);
    parts = checkHtml(html, type, files, source.arriving === true, drawing, add, declared);
    if (parts > LOOK_LIMITS.parts)
      add({
        severity: "error",
        where: "html",
        at: 0,
        short: "Too many parts",
        text: `This HTML has ${parts.toLocaleString("en-GB")} parts. Up to ${LOOK_LIMITS.parts.toLocaleString("en-GB")} can be in one widget.`,
      });
    if (type === "animation" && files.size > LOOK_LIMITS.animationFiles)
      add({
        ...{ severity: "error", where: "html", at: 0, short: "Too many files" },
        text: `It uses ${files.size} pictures and fonts. An animation can have up to ${LOOK_LIMITS.animationFiles}.`,
      });
    const trouble = drawingTrouble(drawing, LOOK_LIMITS.drawn);
    if (trouble)
      add({
        severity: "error",
        where: "html",
        at: 0,
        ...(trouble === "repeats"
          ? {
              short: "Drawn too many times",
              text: "Something in it is drawn again and again, which comes to more than a browser can draw. Repeat it fewer times.",
            }
          : {
              short: "An address on its own",
              text: "The address of a part of a drawing, such as url(#glow), can't be kept in a value of its own or moved in later. Write it where it is used.",
            }),
      });
    checkCss(css, "css", files, varsOf(type), 0, add, declared);
    if (type === "alert") checkForAlerts(source, add);
    if (type === "alert" || type === "animation") for (const fault of readAnimationTags(html).faults) add({ where: "html", ...fault });
  }
  const lineIn = { html: linesIn(html), css: linesIn(css) };
  const problems = found
    .map(({ at, ...problem }) => ({ ...problem, line: lineIn[problem.where](at) }))
    // Errors first when there are too many to list; else in the order of the lines.
    .sort((a, b) => Number(a.severity === "warning") - Number(b.severity === "warning"))
    .slice(0, MOST_LOOK_PROBLEMS)
    .sort((a, b) => Number(a.where === "css") - Number(b.where === "css") || a.line - b.line);
  return { ok: !problems.some((p) => p.severity === "error"), problems, bytes, parts };
}
