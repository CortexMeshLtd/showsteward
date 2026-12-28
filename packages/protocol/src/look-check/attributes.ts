/**
 * What an attribute in a widget's HTML may do (decisions 72 and 91), asked by the checker, which says so, and by the frame,
 * which leaves it out. Any attribute may stay but one that would run a script, load something that isn't the look's own, or
 * lead somewhere; and in a drawing, one that moves such an address in later.
 */
import { LOOK_FILE_NAME, type LookSpace } from "../widget-look-rules.js";
import { readCss } from "./css-tokens.js";

/** `idle`: it does nothing here, or would get in the way of the frame's own script. The others say what it would do. */
export type LookAttributeFault = "script" | "address" | "picture" | "part" | "moves" | "idle";

const set = (text: string): ReadonlySet<string> => new Set(text.split(" "));
/** Attributes that name something to load, open or send to. */
const ADDRESSES = set(
  "src srcset srcdoc href xlink:href action formaction poster background data ping manifest longdesc dynsrc lowsrc usemap imagesrcset codebase classid archive " +
    "code profile attributionsrc http-equiv",
);
/** `crossorigin` keeps the look's own pictures from loading, and `loading` may put them off. The rest name parts for scripts, or take the keyboard. */
const IDLE = set("is nonce slot part exportparts crossorigin loading form autofocus accesskey");
/** Words for people, or for the CSS to go by: nothing is ever loaded from one. */
const WORDS = set("id class title alt lang dir role label value placeholder content cite each style");
/** Their address is a part of the same drawing. */
const PARTS = set("use mpath textpath lineargradient radialgradient pattern filter animate animatetransform animatemotion set");
const MOVERS = set("animate animatetransform animatemotion set");
/** Functions whose words in quotes are addresses. */
export const LOOK_LOADING: ReadonlySet<string> = set("url src image image-set -webkit-image-set cross-fade -webkit-cross-fade");

/**
 * An address in quotes that another rule or attribute could load. Only what reaches out of ShowSteward: words, and marks
 * between them such as "//", are left alone.
 */
export const isOutside = (text: string): boolean =>
  /^(?:(?:https?|ftp|wss?|file|data|blob|javascript|about|filesystem):|\/\/[^/\s])/i.test(
    text
      .replace(/[\t\n\r]/g, "")
      .trim()
      .replaceAll("\\", "/"),
  );
const isPart = (address: string): boolean => /^#\S+$/.test(address.trim());

/** Whether every address in a value that is read as CSS is a part of the same drawing or one of the look's files. */
function addressesFine(value: string, files: ReadonlySet<string>): boolean {
  if (!/\\|url|src|image|cross-fade/i.test(value)) return true;
  let loading = 0;
  return readCss(value).every((token) => {
    if (token.kind === "function" && LOOK_LOADING.has(token.text)) loading++;
    return !(token.kind === "address" || (token.kind === "string" && loading > 0)) || isPart(token.text) || files.has(token.text);
  });
}

/** Why an attribute can't stay; null when it can. `element` and `name` in lower case; `files`: the names of the look's own. */
export function lookAttributeFault(space: LookSpace, element: string, name: string, value: string, files: ReadonlySet<string>): LookAttributeFault | null {
  if (name.startsWith("on")) return "script";
  // A picture called "body" would stand in for the page's own to every script on it.
  if (!/^[a-z_][a-z0-9_:.-]*$/.test(name) || name.startsWith("xmlns") || IDLE.has(name) || (name === "name" && space === "html" && element === "img"))
    return "idle";
  if (/^(?:data|aria)-/.test(name) || WORDS.has(name)) return null;
  const picture = files.has(value.trim()) && LOOK_FILE_NAME.test(value.trim()) && !/\.(?:ttf|otf|woff2)$/.test(value.trim());
  if (space === "html" && element === "img" && name === "src") return picture ? null : "picture";
  if (space === "svg" && (name === "href" || name === "xlink:href")) {
    if (element === "image") return picture ? null : "picture";
    if (element === "feimage") return picture || isPart(value) ? null : "picture";
    if (PARTS.has(element)) return isPart(value) ? null : "part";
  }
  if (ADDRESSES.has(name)) return "address";
  if (space === "svg" && MOVERS.has(element)) {
    // "x:href" is an address too, whatever x stands for.
    const moved = name === "attributename" ? value.trim().toLowerCase().replace(/^.*:/, "") : "";
    if (moved.startsWith("on") || ADDRESSES.has(moved)) return "moves";
    if (value.split(";").some(isOutside)) return "address";
  }
  return isOutside(value) || !addressesFine(value, files) ? "address" : null;
}
