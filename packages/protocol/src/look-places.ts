/**
 * Decision 76: the one place a widget's HTML belongs to. Every look has a home: a theme of the streamer's own, and in it
 * either a kind of widget (alerts among them), or one widget, one alert or one of an alert's variations.
 *
 * `OwnTheme.looks` names a theme's look for each kind, and `OwnTheme.ones` those for one widget or alert. A look the theme
 * doesn't name yet is one the streamer has started and not saved: it is never on stream.
 *
 * Which look something has is found here, from the bottom up: its own in the theme in use, its kind's, and the built-in one.
 */
import { z } from "zod";
import { lookIdSchema, ownThemeIdSchema, playerWidgetIdSchema, variationNumberSchema } from "./overlay-player.js";
import { isLookType, LOOK_LIMITS, LOOK_TYPES, LOOKS_ON_STAGES, type LookType } from "./widget-look-rules.js";

/** A rule's id (rules.ts), which has no "/" in it. */
const alertId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "must be an alert's id");

/** Where in a theme. `type` "alert" is every alert. */
export const lookPlaceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("type"), type: z.enum(LOOK_TYPES) }),
  z.object({
    kind: z.literal("widget"),
    type: z.enum(LOOK_TYPES).exclude(Object.keys(LOOKS_ON_STAGES) as (keyof typeof LOOKS_ON_STAGES)[]),
    widget: playerWidgetIdSchema,
  }),
  /** `variation`: its own number, never its place in the list; null for the alert itself. */
  z.object({ kind: z.literal("alert"), alert: alertId, variation: variationNumberSchema.nullable() }),
]);
export type LookPlace = z.output<typeof lookPlaceSchema>;

export const lookHomeSchema = z.object({ theme: ownThemeIdSchema, place: lookPlaceSchema });
export type LookHome = z.output<typeof lookHomeSchema>;

/** Decision 73: at most one look for each kind of widget, by id. A kind left out has the built-in one. */
export const themeLooksSchema = z.partialRecord(z.enum(LOOK_TYPES), lookIdSchema);
export type ThemeLooks = z.output<typeof themeLooksSchema>;

const few = (ones: object): boolean => Object.keys(ones).length <= LOOK_LIMITS.looks;
/** "<alert>", or "<alert>/<variation's number>". */
const alertOne = z.string().regex(/^[A-Za-z0-9_-]{1,64}(?:\/[1-9][0-9]{0,4})?$/, "must be an alert, or one of its sizes");
/** Those for one widget, by its id, and for one alert or variation. One whose widget or alert has gone counts for nothing. */
export const themeOnesSchema = z.object({
  widgets: z.record(playerWidgetIdSchema, lookIdSchema).refine(few, "has too many").default({}),
  alerts: z.record(alertOne, lookIdSchema).refine(few, "has too many").default({}),
});
export type ThemeOnes = z.output<typeof themeOnesSchema>;

/** A theme's HTML. A built-in theme has none. */
export interface ThemeHtml {
  readonly looks?: ThemeLooks | undefined;
  readonly ones?: ThemeOnes | undefined;
}

/** The kind of look a place takes. */
export const lookPlaceType = (place: LookPlace): LookType => (place.kind === "alert" ? "alert" : place.type);

/** The key `ThemeOnes.alerts` has for an alert or one of its variations. */
export const alertOneKey = (alert: string, variation: number | null): string => (variation === null ? alert : `${alert}/${variation}`);

/** One name for each place, always the same: "goal", "goal/widget/w1", "alert", "alert/cheer", "alert/cheer/2". */
export function lookPlaceKey(place: LookPlace): string {
  if (place.kind === "type") return place.type;
  return place.kind === "widget" ? `${place.type}/widget/${place.widget}` : `alert/${alertOneKey(place.alert, place.variation)}`;
}
/** The place a key names; null for anything else. */
export function lookPlaceOf(key: string): LookPlace | null {
  const [type = "", second, third, ...rest] = key.split("/");
  if (!isLookType(type) || rest.length > 0) return null;
  let place: unknown = null;
  if (second === undefined) place = { kind: "type", type };
  else if (type === "alert") place = { kind: "alert", alert: second, variation: third === undefined ? null : Number(third) };
  else if (second === "widget") place = { kind: "widget", type, widget: third };
  const read = lookPlaceSchema.safeParse(place);
  return read.success ? read.data : null;
}
export const lookHomeKey = ({ theme, place }: LookHome): string => `${theme}/${lookPlaceKey(place)}`;

/** The look a theme names for exactly this place; undefined where it has none of its own. */
export function lookNamedAt({ looks, ones }: ThemeHtml, place: LookPlace): string | undefined {
  if (place.kind === "type") return looks?.[place.type];
  return place.kind === "widget" ? ones?.widgets[place.widget] : ones?.alerts[alertOneKey(place.alert, place.variation)];
}

/** The theme's HTML with this look named for the place, or none. Nothing but `looks` and `ones` is in the answer. */
export function withLookAt(html: ThemeHtml, place: LookPlace, look: string | null): { looks: ThemeLooks; ones: ThemeOnes } {
  const set = (all: Readonly<Record<string, string>> | undefined, key: string): Record<string, string> => {
    const { [key]: _was, ...rest } = all ?? {};
    return look === null ? rest : { ...rest, [key]: look };
  };
  const looks: ThemeLooks = { ...html.looks };
  const ones: ThemeOnes = { widgets: { ...html.ones?.widgets }, alerts: { ...html.ones?.alerts } };
  if (place.kind === "type") return { looks: set(looks, place.type), ones };
  if (place.kind === "widget") return { looks, ones: { ...ones, widgets: set(ones.widgets, place.widget) } };
  return { looks, ones: { ...ones, alerts: set(ones.alerts, alertOneKey(place.alert, place.variation)) } };
}

/** Every look a theme names. */
export const looksOfTheme = ({ looks, ones }: ThemeHtml): string[] => [
  ...Object.values(looks ?? {}),
  ...Object.values(ones?.widgets ?? {}),
  ...Object.values(ones?.alerts ?? {}),
];

/** Where an alert's look comes from: the variation's own, the alert's own, or that of every alert in the theme. */
export type AlertLookFrom = "variation" | "alert" | "theme";
