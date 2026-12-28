/**
 * The assistants' tools for making and changing overlay themes of the streamer's own (decision 79; S-O06, S-O08): each
 * part's colours, font, size, border, shadow and background, the settings only one theme has, with a picture and a font from the media library (add_assets
 * puts them there). A widget's HTML isn't among them: it is suggested, and waits for the streamer (widget-look-tools.ts). A
 * built-in theme is copied, never changed.
 *
 * tools.ts looks these runners up by name (THEME_RUNNERS) and their undo steps (runThemeUndo); nothing here uses tools.ts
 * while it loads, as the two import each other.
 */
import {
  builtInThemeKnobs,
  builtInThemeParts,
  fontNameOf,
  knobNow,
  OVERLAY_THEME_IDS,
  overlayTheme,
  OWN_THEME_FONT_FORMATS,
  OWN_THEME_PART_LABELS,
  OWN_THEME_PARTS,
  OWN_THEME_PICTURE_FORMATS,
  sameRuleData,
  scratchThemeParts,
  type Asset,
  type AssistantToolInput,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemeFontFile,
  type OwnThemeParts,
  type OwnThemePicture,
  type ThemeKnobValues,
} from "@showsteward/protocol";
import { ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

type ThemeFields = Pick<OwnTheme, "name" | "parts" | "picture" | "font" | "knobs">;
/** With its HTML, for one that is to be taken away again. */
type ThemeWhole = ThemeFields & Pick<OwnTheme, "looks" | "ones">;

export type ThemeUndo =
  { kind: "own-theme-remove"; theme: string; made: ThemeWhole } | { kind: "own-theme-change"; theme: string; to: ThemeFields; made: ThemeFields };
export const THEME_UNDO_KINDS: ReadonlySet<string> = new Set(["own-theme-remove", "own-theme-change"]);

const quote = (name: string): string => `"${name}"`;
const isBuiltIn = (id: string): id is OverlayThemeId => (OVERLAY_THEME_IDS as readonly string[]).includes(id);
/** `knobs` is always there, as a Save that leaves them out leaves them as they are. */
const fieldsOf = ({ name, parts, picture, font, knobs = {} }: ThemeFields): ThemeFields => ({ name, parts, picture, font, knobs });
const wholeOf = (theme: ThemeWhole): ThemeWhole => ({
  ...fieldsOf(theme),
  ...(theme.looks ? { looks: theme.looks } : {}),
  ...(theme.ones ? { ones: theme.ones } : {}),
});

async function ownIn(call: CallCore, id: string): Promise<OwnTheme> {
  const theme = (await call("overlayThemes.list", {})).themes.find((t) => t.id === id);
  if (!theme) throw new ToolFailure(`The streamer has no theme of their own with the id ${quote(id)}. list_overlay_layouts lists them.`);
  return theme;
}

type Styles = NonNullable<AssistantToolInput<"create_overlay_theme">["parts"]>;
/** `all` goes on every part, and a part's own over it; what isn't given stays. */
const styled = (parts: OwnThemeParts, { all, ...each }: Styles = {}): OwnThemeParts =>
  Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, { ...parts[p], ...all, ...each[p] }])) as OwnThemeParts;

async function fileOf(call: CallCore, id: string, what: "picture" | "font"): Promise<Asset> {
  const { assets } = await call("assets.list", {});
  const asset = assets.find((a) => a.id === id);
  if (!asset) throw new ToolFailure(`There is no file ${quote(id)} in the media library. Read list_assets, or add one with add_assets.`);
  const fits =
    what === "picture"
      ? asset.kind === "image" && (OWN_THEME_PICTURE_FORMATS as readonly string[]).includes(asset.format)
      : asset.kind === "font" && (OWN_THEME_FONT_FORMATS as readonly string[]).includes(asset.format);
  if (!fits || asset.origin === "built-in")
    throw new ToolFailure(
      what === "picture"
        ? `${quote(asset.name)} can't be a theme's picture: it takes a PNG, JPG or WebP of the streamer's own.`
        : `${quote(asset.name)} can't be a theme's font: it takes a TTF, OTF or WOFF2 of the streamer's own. The fonts ShowSteward comes with are chosen by name in a part's font.`,
    );
  return asset;
}
async function pictureOf(call: CallCore, id: string): Promise<OwnThemePicture> {
  const { name, format, bytes, width, height, addedAt } = await fileOf(call, id, "picture");
  return { asset: id, name, format: format as OwnThemePicture["format"], bytes, width, height, added: addedAt ?? 0 };
}
async function fontOf(call: CallCore, id: string): Promise<OwnThemeFontFile> {
  const { name, format, bytes, addedAt } = await fileOf(call, id, "font");
  return { asset: id, name, family: fontNameOf(name), format: format as OwnThemeFontFile["format"], bytes, added: addedAt ?? 0 };
}

/** A theme's own settings, for reading: what each is, what it can be and what it is now. */
const extrasOf = (look: OverlayThemeId, knobs: ThemeKnobValues | undefined, hasFont: boolean) =>
  overlayTheme(look).knobs.map((knob) => ({
    key: knob.key,
    what: knob.label,
    is: knobNow(knob, knobs, hasFont),
    canBe:
      knob.kind === "colour"
        ? "a colour, #rrggbb"
        : knob.kind === "font"
          ? "a font, by the names a part's font has"
          : `a whole number from ${knob.min} to ${knob.max}`,
  }));

/** Those asked for over `now`. One the theme doesn't have, or can't have that value, is told of. */
function knobsOf(look: OverlayThemeId, now: ThemeKnobValues, asked: ThemeKnobValues, hasFont: boolean): ThemeKnobValues {
  for (const [key, value] of Object.entries(asked)) {
    const knob = overlayTheme(look).knobs.find((k) => k.key === key);
    if (!knob) {
      const has = overlayTheme(look).knobs.map((k) => k.key);
      throw new ToolFailure(`That theme has no setting ${quote(key)}. ${has.length > 0 ? `Its extras are ${has.join(", ")}.` : "It has no extras."}`);
    }
    const same = typeof value === "string" ? value.toLowerCase() : value;
    if (knobNow(knob, asked, hasFont) !== same)
      throw new ToolFailure(`${quote(key)} must be ${extrasOf(look, undefined, false).find((e) => e.key === key)!.canBe}.`);
  }
  return { ...now, ...asked };
}

/** The look asked for over `now`. All of it is checked here, before anything is made or changed (lesson 287). */
async function lookOf(
  call: CallCore,
  now: Pick<OwnTheme, "look" | "parts" | "picture" | "font" | "knobs">,
  asked: Pick<AssistantToolInput<"create_overlay_theme">, "parts" | "extras" | "picture" | "font">,
): Promise<Pick<OwnTheme, "parts" | "picture" | "font" | "knobs">> {
  const parts = styled(now.parts, asked.parts);
  const picture = asked.picture === undefined ? now.picture : asked.picture === null ? null : await pictureOf(call, asked.picture);
  const font = asked.font === undefined ? now.font : asked.font === null ? null : await fontOf(call, asked.font);
  if (!picture && OWN_THEME_PARTS.some((p) => parts[p].fill === "picture"))
    throw new ToolFailure('A part is filled with "picture" and the theme has none: give picture, or another fill.');
  if (!font && OWN_THEME_PARTS.some((p) => parts[p].font === "own"))
    throw new ToolFailure('A part has the font "own" and the theme has none: give font, or another font for the part.');
  return { parts, picture, font, knobs: knobsOf(now.look, now.knobs ?? {}, asked.extras ?? {}, font !== null) };
}

const view = (theme: OwnTheme, now: string) => ({
  id: theme.id,
  name: theme.name,
  builtIn: false,
  inUse: theme.id === now,
  madeFrom: theme.madeFrom,
  parts: theme.parts,
  extras: extrasOf(theme.look, theme.knobs, theme.font !== null),
  picture: theme.picture && { asset: theme.picture.asset, name: theme.picture.name },
  font: theme.font && { asset: theme.font.asset, name: theme.font.name },
  hasHtmlFor: Object.keys(theme.looks ?? {}),
});

/** "Alerts and Chat; its picture", for the list. */
function changedWords(before: ThemeFields, after: ThemeFields): string {
  const parts = OWN_THEME_PARTS.filter((p) => !sameRuleData(before.parts[p], after.parts[p])).map((p) => OWN_THEME_PART_LABELS[p]);
  return [
    before.name !== after.name ? `called ${quote(after.name)} now` : null,
    parts.length > 0 ? parts.join(", ") : null,
    !sameRuleData(before.knobs ?? {}, after.knobs ?? {}) ? "its own settings" : null,
    !sameRuleData(before.picture, after.picture) ? (after.picture ? `picture ${quote(after.picture.name)}` : "no picture") : null,
    !sameRuleData(before.font, after.font) ? (after.font ? `font ${quote(after.font.name)}` : "no font of its own") : null,
  ]
    .filter(Boolean)
    .join("; ");
}

/** Saves over the theme as it was read. What it no longer uses stays in the media library, so Undo can put it back. */
async function saveOver(call: CallCore, before: OwnTheme, fields: ThemeFields): Promise<OwnTheme> {
  const saved = await call("overlayThemes.save", { id: before.id, ...fields, readAt: before.updated, keepFiles: true });
  if (!saved.ok) throw new ToolFailure(saved.reason);
  return saved.theme;
}

const PLAIN = { accent: null, font: "theme" } as const;

export const THEME_RUNNERS = {
  async get_overlay_theme({ theme }: AssistantToolInput<"get_overlay_theme">, { call }: ToolDeps): Promise<ToolOutput> {
    const { theme: now, tweaks } = await call("overlayTheme.get", {});
    const id = theme ?? now;
    if (isBuiltIn(id)) {
      const tweak = tweaks[id] ?? PLAIN;
      return {
        data: { id, builtIn: true, inUse: id === now, parts: builtInThemeParts(id, tweak), extras: extrasOf(id, builtInThemeKnobs(id, tweak), false) },
        title: `Read the overlay theme ${quote(id)}`,
      };
    }
    const own = await ownIn(call, id);
    return { data: view(own, now), untrusted: true, title: `Read the overlay theme ${quote(own.name)}` };
  },

  async create_overlay_theme({ name, from, ...asked }: AssistantToolInput<"create_overlay_theme">, { call }: ToolDeps): Promise<ToolOutput> {
    const { theme: now, tweaks } = await call("overlayTheme.get", {});
    const id = from ?? now;
    const start =
      id === "scratch"
        ? ({ kind: "scratch" } as const)
        : isBuiltIn(id)
          ? ({ kind: "built-in", id } as const)
          : ({ kind: "own", id: (await ownIn(call, id)).id } as const);
    const none = { picture: null, font: null };
    const tweak = (start.kind === "built-in" && tweaks[start.id]) || PLAIN;
    const base =
      start.kind === "own"
        ? await ownIn(call, start.id)
        : start.kind === "scratch"
          ? { ...none, look: "marquee" as const, parts: scratchThemeParts() }
          : { ...none, look: start.id, parts: builtInThemeParts(start.id, tweak), knobs: builtInThemeKnobs(start.id, tweak) };
    const look = await lookOf(call, base, asked);
    const made = await call("overlayThemes.create", { name, from: start, look });
    return {
      data: view(made, now),
      untrusted: true,
      title: `Created the overlay theme ${quote(made.name)}`,
      detail: `${made.madeFrom ? `from ${quote(made.madeFrom)}` : "from scratch"}; not on your overlay yet`,
      change: true,
      open: `#overlay-themes/${made.id}`,
      undo: { kind: "own-theme-remove", theme: made.id, made: wholeOf(made) },
    };
  },

  async change_overlay_theme({ theme, name, ...asked }: AssistantToolInput<"change_overlay_theme">, { call }: ToolDeps): Promise<ToolOutput> {
    if (isBuiltIn(theme))
      throw new ToolFailure(
        "That theme comes with ShowSteward and stays as it is: make a copy with create_overlay_theme and change that. set_overlay_theme can change its accent and font.",
      );
    if (name === undefined && Object.values(asked).every((v) => v === undefined))
      throw new ToolFailure("Say what to change: name, parts, extras, picture or font.");
    const before = await ownIn(call, theme);
    const wanted: ThemeFields = { name: name ?? before.name, ...(await lookOf(call, before, asked)) };
    const changed = !sameRuleData(fieldsOf(before), wanted);
    const after = changed ? await saveOver(call, before, wanted) : before;
    const { theme: now } = await call("overlayTheme.get", {});
    return {
      data: view(after, now),
      untrusted: true,
      title: changed ? `Changed the overlay theme ${quote(before.name)}` : `The overlay theme ${quote(before.name)} was already like that`,
      detail: changed ? changedWords(fieldsOf(before), fieldsOf(after)) : null,
      change: changed,
      open: `#overlay-themes/${after.id}`,
      undo: changed ? { kind: "own-theme-change", theme: after.id, to: fieldsOf(before), made: fieldsOf(after) } : null,
    };
  },
} satisfies Record<string, (args: never, deps: ToolDeps) => Promise<ToolOutput>>;

type Runner<N extends ThemeToolName> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;
export type ThemeToolName = keyof typeof THEME_RUNNERS;
export const isThemeTool = (name: string): name is ThemeToolName => Object.hasOwn(THEME_RUNNERS, name);
export const runThemeTool = <N extends ThemeToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  (THEME_RUNNERS[name] as Runner<N>)(args, deps);

/** Puts a change of a theme back (S-26 "Undo"), while it is as the change left it. Returns the toast's words. */
export async function runThemeUndo(step: ThemeUndo, call: CallCore): Promise<string> {
  const theme = (await call("overlayThemes.list", {})).themes.find((t) => t.id === step.theme);
  if (!theme) {
    if (step.kind === "own-theme-remove") return "That theme has already been deleted.";
    throw new ToolFailure("That theme has been deleted since.");
  }
  const changed = `The theme ${quote(theme.name)} has been changed since then, so undoing this would lose that change.`;
  if (step.kind === "own-theme-change") {
    if (!sameRuleData(fieldsOf(theme), fieldsOf(step.made))) throw new ToolFailure(changed);
    await saveOver(call, theme, fieldsOf(step.to));
    return "Put back as it was.";
  }
  if (!sameRuleData(wholeOf(theme), wholeOf(step.made))) throw new ToolFailure(changed);
  if ((await call("overlayTheme.get", {})).theme === theme.id)
    throw new ToolFailure(`Your overlay uses ${quote(theme.name)} now, so it stays. Pick another theme first.`);
  const game = (await call("gameLayouts.get", {})).games.find((g) => g.theme === theme.id);
  if (game) throw new ToolFailure(`The game ${quote(game.name)} uses ${quote(theme.name)} now, so it stays.`);
  await call("overlayThemes.remove", { id: theme.id });
  return `The theme ${quote(theme.name)} was deleted.`;
}
