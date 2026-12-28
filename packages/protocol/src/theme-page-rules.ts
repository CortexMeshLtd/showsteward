/**
 * What each line of a theme page may hold (theme-page.ts), read from the theme settings' own schema:
 * a new setting, a new choice or a changed limit in overlay-player.ts reaches the page by itself, and so does a setting only
 * one theme has. Only the lines' names are written here; a setting with no name breaks the build.
 */
import { z } from "zod";
import { OWN_THEME_FONTS, OWN_THEME_PARTS, ownThemePartSchema, type OwnThemePart, type OwnThemePartStyle } from "./overlay-player.js";
import { OWN_THEME_LIMITS, scratchThemeParts, themeFileSettingsSchema } from "./overlay-own-themes.js";
import { OVERLAY_THEMES } from "./overlay-themes.js";
import type { ThemeKnob } from "./theme-knobs.js";
import { THEME_PAGE_VERSION, type ThemeExtraLine, type ThemeLine, type ThemeLineRule, type ThemePageRules } from "./theme-page.js";

/** Each setting's line, in the order they are written. */
const PART_LINES: Readonly<Record<keyof OwnThemePartStyle, string>> = {
  text: "text",
  accent: "accent",
  font: "font",
  size: "size",
  corners: "corners",
  borderWidth: "border",
  borderColour: "border colour",
  shadow: "shadow",
  fill: "background",
  colour: "background colour",
  top: "gradient top",
  bottom: "gradient bottom",
  fit: "picture fit",
  opacity: "opacity",
};

const HEADINGS: Readonly<Record<OwnThemePart, string>> = {
  alerts: "alerts",
  chat: "chat",
  "now-playing": "now playing",
  widgets: "widgets",
  tags: "name tags",
};

/** A setting's schema as a rule. The only settings of a part that are text are its colours. */
function ruleOf(schema: z.ZodType): ThemeLineRule {
  if (schema instanceof z.ZodEnum) return { kind: "choice", options: schema.options.map(String) };
  if (schema instanceof z.ZodNumber && schema.minValue !== null && schema.maxValue !== null)
    return { kind: "whole", min: schema.minValue, max: schema.maxValue };
  if (schema instanceof z.ZodString && schema.safeParse("#ff5fa8").success && !schema.safeParse("pink").success) return { kind: "colour" };
  throw new Error("a theme setting has a schema the theme page has no rule for");
}

function extraOf(knob: ThemeKnob): ThemeExtraLine {
  const line = { line: knob.key, field: knob.key, start: knob.value, optional: true as const };
  switch (knob.kind) {
    case "colour":
      return { ...line, rule: { kind: "colour" }, note: knob.label };
    case "font":
      return { ...line, rule: { kind: "choice", options: OWN_THEME_FONTS }, note: `${knob.label}: any font named above` };
    case "slider":
      return { ...line, rule: { kind: "whole", min: knob.min, max: knob.max }, note: `${knob.label}, ${knob.min} to ${knob.max}` };
  }
}

let made: ThemePageRules | null = null;

export function themePageRules(): ThemePageRules {
  if (made) return made;
  const file = themeFileSettingsSchema.shape;
  const fileName = file.picture.unwrap().shape.name.maxLength ?? 0;
  const family = file.font.unwrap().shape.family.maxLength ?? 0;
  const part = (Object.keys(PART_LINES) as (keyof OwnThemePartStyle)[]).map((field): ThemeLine<keyof OwnThemePartStyle> => {
    return { line: PART_LINES[field], field, rule: ruleOf(ownThemePartSchema.shape[field]) };
  });
  made = {
    top: [
      { line: "version", field: "version", rule: { kind: "whole", min: 1, max: THEME_PAGE_VERSION } },
      { line: "name", field: "name", rule: { kind: "words", min: 1, max: OWN_THEME_LIMITS.name } },
      { line: "made from", field: "madeFrom", rule: { kind: "words", min: 0, max: OWN_THEME_LIMITS.name }, optional: true },
      { line: "shapes", field: "look", rule: ruleOf(file.look) },
      { line: "alert set", field: "alertSet", rule: ruleOf(file.alertSet) },
      { line: "picture", field: "picture", rule: { kind: "words", min: 0, max: fileName }, optional: true },
      { line: "own font", field: "font", rule: { kind: "words", min: 0, max: fileName }, optional: true },
      { line: "own font name", field: "fontFamily", rule: { kind: "words", min: 0, max: family }, optional: true, onlyWhenSet: true },
    ],
    part,
    parts: OWN_THEME_PARTS.map((id) => ({ heading: HEADINGS[id], id })),
    extras: Object.fromEntries(OVERLAY_THEMES.map(({ id, knobs }) => [id, knobs.map(extraOf)])) as unknown as ThemePageRules["extras"],
    plain: scratchThemeParts(),
  };
  return made;
}
