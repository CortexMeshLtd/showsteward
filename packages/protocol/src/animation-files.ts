/**
 * The media library's files and the fonts an animation uses, and the same animation with others in their place: for sharing
 * one with its files, adding one somebody sent, and saying what is in use.
 *
 * They are found in the text, by the same readers the checker has. A file's name in the library is made from what is in it, so
 * a word that is one is always the file.
 */
import { type AnimationDocument, lookFilesIn } from "./animation.js";
import { BUILT_IN_FONTS, builtInFont, type BuiltInFontId } from "./animation-look.js";
import { readAnimationTags, tagAssets, writeSound } from "./animation-tags.js";
import { readCss, type CssToken } from "./look-check/css-tokens.js";
import { readHtml, type HtmlToken } from "./look-check/html-tokens.js";

/** Which font words are in: ShowSteward's own, one on this computer, or a file of the streamer's own (`family`: what the CSS calls it). */
export type FontFaceRef =
  | { readonly kind: "built-in"; readonly id: BuiltInFontId }
  | { readonly kind: "system"; readonly family: string }
  | { readonly kind: "asset"; readonly asset: string; readonly family: string };

/** The same for two that are one font. */
export const animationFontKey = (font: FontFaceRef): string =>
  font.kind === "built-in" ? `built-in:${font.id}` : font.kind === "asset" ? `asset:${font.asset}` : `system:${font.family.toLowerCase()}`;

/** What a file must be to go where it is used. */
export type AnimationFileUse = "picture" | "video" | "sound";
const isFontFile = (name: string): boolean => /\.(?:ttf|otf|woff2)$/.test(name);

/** Every file it uses but its fonts, and what each is used as. */
export function animationFiles(doc: AnimationDocument): Map<string, AnimationFileUse> {
  const used = new Map<string, AnimationFileUse>();
  if (doc.kind === "video") {
    used.set(doc.video.asset, "video");
    if (doc.sound) used.set(doc.sound.asset, "sound");
    return used;
  }
  for (const name of lookFilesIn(doc.html + doc.css)) if (!isFontFile(name)) used.set(name, "picture");
  const { sounds, videos } = readAnimationTags(doc.html);
  for (const { asset } of sounds) used.set(asset, "sound");
  for (const { asset } of videos) used.set(asset, "video");
  return used;
}

/** `font-family` and the like, and any value of a theme's own that says it is a font. */
const NAMES_A_FONT = /^(?:font|font-family|--.*font.*)$/i;
const ANY_FONT =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji|inherit|initial|unset|revert|revert-layer|normal|italic|bold|small|medium|large)$/i;

interface FontRule {
  readonly from: number;
  readonly to: number;
  readonly family: string;
  readonly files: readonly string[];
}
const saidIn = (tokens: readonly CssToken[]): string => {
  const [first] = tokens;
  return first?.kind === "string" ? first.text : tokens.flatMap((t) => (t.kind === "name" ? [t.text] : [])).join(" ");
};

/** The CSS's own fonts, and the first font of each list of them: the rest stand in for that one. */
function readFonts(css: string): { readonly rules: readonly FontRule[]; readonly named: readonly string[] } {
  const tokens = readCss(css);
  const rules: FontRule[] = [];
  const named: string[] = [];
  let i = 0;
  const isMark = (text: string): boolean => tokens[i]?.kind === "mark" && (tokens[i] as { text: string }).text === text;
  /** What a declaration says, the reader at its name. */
  const value = (): CssToken[] => {
    const start = (i += 2);
    while (i < tokens.length && !isMark(";") && !isMark("}")) i++;
    return tokens.slice(start, i);
  };
  const colonNext = (): boolean => {
    const next = tokens[i + 1];
    return next?.kind === "mark" && next.text === ":";
  };
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token.kind === "at" && token.text.toLowerCase() === "font-face") {
      const from = token.at;
      let family = "";
      const files: string[] = [];
      while (i < tokens.length && !isMark("}")) {
        const at = tokens[i]!;
        if (at.kind !== "name" || !colonNext()) i++;
        else {
          const said = value();
          if (at.text.toLowerCase() === "font-family") family = saidIn(said);
          if (at.text.toLowerCase() === "src")
            files.push(...said.flatMap((t) => (t.kind === "address" || (t.kind === "string" && isFontFile(t.text)) ? [t.text] : [])));
        }
      }
      rules.push({ from, to: (tokens[i]?.at ?? css.length) + 1, family, files });
    } else if (token.kind === "name" && NAMES_A_FONT.test(token.text) && colonNext()) {
      const said = value();
      const comma = said.findIndex((t) => t.kind === "mark" && t.text === ",");
      const first = comma < 0 ? said : said.slice(0, comma);
      // `font` says a weight and a size before it: only one in quotes is told from those for certain.
      const quoted = first.find((t) => t.kind === "string");
      const family = quoted ? saidIn([quoted]) : token.text.toLowerCase() === "font" || first.some((t) => t.kind !== "name") ? "" : saidIn(first);
      if (family !== "" && !ANY_FONT.test(family)) named.push(family);
    }
    i++;
  }
  return { rules, named };
}

/** Its fonts, once each, in the order they are first used. */
export function animationFonts(doc: AnimationDocument): FontFaceRef[] {
  if (doc.kind !== "html") return [];
  const { rules, named } = readFonts(doc.css);
  const fonts = new Map<string, FontFaceRef>();
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const add = (font: FontFaceRef): void => {
    const key = animationFontKey(font);
    if (!fonts.has(key)) fonts.set(key, font);
  };
  const fromFile = (asset: string, family: string): FontFaceRef => {
    const own = BUILT_IN_FONTS.find((f) => f.asset === asset || f.italicAsset === asset);
    return own ? { kind: "built-in", id: own.id as BuiltInFontId } : { kind: "asset", asset, family };
  };
  const brought = new Map<string, string[]>();
  for (const { family, files } of rules) brought.set(family.toLowerCase(), [...(brought.get(family.toLowerCase()) ?? []), ...files]);
  for (const family of new Set(named)) {
    const files = brought.get(family.toLowerCase()) ?? [];
    const own = BUILT_IN_FONTS.find((f) => same(f.family, family));
    if (files.length > 0) for (const file of files) add(fromFile(file, family));
    else add(own ? { kind: "built-in", id: own.id as BuiltInFontId } : { kind: "system", family: family.slice(0, 64) });
  }
  // One the CSS brings and nothing names is a file it uses all the same.
  for (const { family, files } of rules) for (const file of files) add(fromFile(file, family));
  return [...fonts.values()];
}

const WORD = /(?<![A-Za-z0-9_.-])[a-z0-9][a-z0-9._-]{0,127}(?![A-Za-z0-9_-])/g;
const filesOf = (tag: string): string[] => [...lookFilesIn(tag), ...tagAssets(tag)];

/** What shows a picture or plays something. */
const PICTURE_OR_TAG: ReadonlySet<string> = new Set(["img", "image", "ss-sound", "ss-video"]);
type OpenTag = Extract<HtmlToken, { kind: "open" }>;
/**
 * The HTML with each of these tags as `change` writes it, a closing tag right after it included. The tags are the ones the checker
 * reads, one pass over the whole: a search for them took time by the square of its length when one was written in an attribute's words.
 */
function withTags(html: string, change: (written: string, tag: OpenTag) => string): string {
  let out = "";
  let from = 0;
  const tokens = readHtml(html);
  tokens.forEach((tag, i) => {
    if (tag.kind !== "open" || !PICTURE_OR_TAG.has(tag.name)) return;
    const after = tokens[i + 1];
    const close = after?.kind === "text" && after.text.trim() === "" ? tokens[i + 2] : after;
    const to = close?.kind === "close" && close.name === tag.name ? close.to : tag.to;
    out += html.slice(from, tag.at) + change(html.slice(tag.at, to), tag);
    from = to;
  });
  return out + html.slice(from);
}
/** A tag with one of its attributes written another way: "" takes it out. */
const withAttribute = (written: string, tag: OpenTag, name: string, to: string): string => {
  const is = tag.attributes.find((a) => a.name === name);
  return is ? written.slice(0, is.at - tag.at) + to + written.slice(is.to - tag.at) : written;
};

/** With each file `names` has another name for under that one. */
export function withAnimationFiles(doc: AnimationDocument, names: ReadonlyMap<string, string>): AnimationDocument {
  const to = (name: string): string => names.get(name) ?? name;
  if (doc.kind === "video")
    return { ...doc, video: { ...doc.video, asset: to(doc.video.asset) }, sound: doc.sound && { ...doc.sound, asset: to(doc.sound.asset) } };
  const swap = (text: string): string => text.replace(WORD, to);
  // One of ShowSteward's sounds, by its name: it has another only where that ShowSteward doesn't have it.
  const html = withTags(swap(doc.html), (written, tag) => {
    const name = tag.name === "ss-sound" ? tag.attributes.find((a) => a.name === "name")?.value : undefined;
    const file = names.get(`${name}.ogg`);
    return name === undefined || file === undefined || file === `${name}.ogg` ? written : withAttribute(written, tag, "name", `asset="${file}"`);
  });
  return { ...doc, html, css: swap(doc.css) };
}

/** Without some of its files, or what shows and plays them. A video with none left is an animation with nothing on it. */
export function withoutAnimationFiles(doc: AnimationDocument, gone: (name: string) => boolean): AnimationDocument {
  if (doc.kind === "video") {
    const sound = doc.sound && gone(doc.sound.asset) ? null : doc.sound;
    if (!gone(doc.video.asset)) return { ...doc, sound };
    const { video: _video, sound: _sound, ...rest } = doc;
    const html = sound
      ? writeSound(
          { asset: sound.asset },
          {
            ...{ at: sound.startMs, volume: sound.volume, bus: sound.bus, duck: sound.duck, whenMuted: sound.whenMuted },
            ...{ trimStart: sound.trimStartMs, trimEnd: sound.trimEndMs, fadeIn: sound.fadeInMs, fadeOut: sound.fadeOutMs },
          },
        )
      : "";
    return { ...rest, kind: "html", html, css: "", fills: "stage", lines: {}, card: null };
  }
  const noAddress = (text: string): string =>
    text.replace(/url\(\s{0,20}["']?([a-z0-9._-]{1,128})["']?\s{0,20}\)/gi, (all, name: string) => (!isFontFile(name) && gone(name) ? "none" : all));
  const html = withTags(doc.html, (written) => (filesOf(written).some(gone) ? "" : written));
  return { ...doc, html: noAddress(html), css: noAddress(doc.css) };
}

/**
 * With other fonts, by what `change` makes of each it uses. A file that becomes a font of the computer's leaves the CSS, and
 * its words ask for the family by name; one of ShowSteward's own that becomes a file is brought by the CSS, under its name.
 */
export function withAnimationFonts(doc: AnimationDocument, change: (font: FontFaceRef) => FontFaceRef): AnimationDocument {
  if (doc.kind !== "html") return doc;
  const names = new Map<string, string>();
  const gone = new Set<string>();
  let brought = "";
  for (const font of animationFonts(doc)) {
    const to = change(font);
    if (font.kind === "asset") {
      if (to.kind === "system") gone.add(font.asset);
      else names.set(font.asset, to.kind === "asset" ? to.asset : (builtInFont(to.id)?.asset ?? font.asset));
    } else if (font.kind === "built-in" && to.kind === "asset") {
      brought += `@font-face {\n  font-family: "${builtInFont(font.id)!.family}";\n  src: url("${to.asset}");\n}\n\n`;
    }
  }
  let css = "";
  let left = 0;
  for (const { from, to, files } of readFonts(doc.css).rules) {
    if (!files.some((file) => gone.has(file))) continue;
    css += doc.css.slice(left, from);
    left = to;
    while (/\s/.test(doc.css[left] ?? "")) left++;
  }
  css += doc.css.slice(left);
  return { ...doc, css: brought + css.replace(WORD, (name) => names.get(name) ?? name) };
}

/** Every file it uses, its fonts' too: what is in use in the media library. */
export function animationFilesAndFonts(doc: AnimationDocument): string[] {
  const italic = doc.kind === "html" && /italic/i.test(doc.css);
  const fonts = animationFonts(doc).flatMap((font) => {
    if (font.kind === "asset") return [font.asset];
    const own = font.kind === "built-in" ? builtInFont(font.id) : undefined;
    return own?.asset ? [(italic && own.italicAsset) || own.asset] : [];
  });
  return [...new Set([...animationFiles(doc).keys(), ...fonts])];
}

/** HTML with nothing in it to hear: no sounds, and its videos silent. */
export const withoutSoundTags = (html: string): string =>
  withTags(html, (written, tag) => {
    if (tag.name === "ss-sound") return "";
    // The first of two with one name is the one that counts.
    return tag.name === "ss-video" ? `<ss-video volume="0"${withAttribute(written, tag, "volume", "").slice("<ss-video".length)}` : written;
  });
export const withoutAnimationSound = (doc: AnimationDocument): AnimationDocument =>
  doc.kind === "video" ? { ...doc, video: { ...doc.video, volume: 0 }, sound: null } : { ...doc, html: withoutSoundTags(doc.html) };
