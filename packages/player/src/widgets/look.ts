/**
 * The `look` prop: the theme a widget is drawn in where the page's state names none, as in a test or an old state. The
 * Core puts it on every widget as it publishes; a widget itself knows no theme (decision 91).
 */
import { fail, ok, OVERLAY_THEME_IDS, playerThemeSchema, type DrawnTheme, type OverlayThemeId, type PlayerTheme, type Result } from "@showsteward/protocol";
import type { LookNow } from "../looks/look-now.js";
import type { RawProps } from "./types.js";

export type OverlayLook = OverlayThemeId;
export const OVERLAY_LOOKS = OVERLAY_THEME_IDS;
export const DEFAULT_LOOK: OverlayLook = "marquee";

/** The `look` prop: a theme's id, default Marquee. */
export function parseLook(raw: RawProps): Result<OverlayLook> {
  const look = raw.look ?? DEFAULT_LOOK;
  if (typeof look !== "string" || !(OVERLAY_LOOKS as readonly string[]).includes(look)) return fail(`look must be ${OVERLAY_LOOKS.join(", ")}`);
  return ok(look as OverlayLook);
}

/** A theme with nothing changed. */
const plain = new Map<OverlayLook, PlayerTheme>();
export function plainTheme(look: unknown): PlayerTheme {
  const id = (OVERLAY_LOOKS as readonly unknown[]).includes(look) ? (look as OverlayLook) : DEFAULT_LOOK;
  let theme = plain.get(id);
  if (!theme) plain.set(id, (theme = { look: id, accent: null, font: "theme" }));
  return theme;
}

const owned = new WeakMap<object, PlayerTheme | null>();
/** A theme among a widget's settings (the now playing card's, which the Core fills in), or null. */
export function ownThemeOf({ theme }: RawProps): PlayerTheme | null {
  if (typeof theme !== "object" || theme === null) return null;
  let read = owned.get(theme);
  if (read === undefined) owned.set(theme, (read = playerThemeSchema.safeParse(theme).data ?? null));
  return read;
}

/** The theme a widget is drawn in: its own, the page's, or the plain one its settings name. */
export const themeOfWidget = (widget: { readonly theme?: PlayerTheme | undefined; readonly props: RawProps }, page: PlayerTheme | null): PlayerTheme =>
  widget.theme ?? ownThemeOf(widget.props) ?? page ?? plainTheme(widget.props.look);

/** What a widget says, with the side of the stream its box is on where that is the side it keeps to. */
export const sidedNow = (now: LookNow | null, { side }: { readonly side?: string }): LookNow | null => (now?.bySide && side ? { ...now, side } : now);

/** What a part of the theme is drawn on, for the viewers' own name colours: dark words mean paper. */
export function surfaceOf({ parts }: DrawnTheme, part: "chat" | "widgets"): "dark" | "light" {
  const { text } = parts[part];
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => parseInt(text.slice(at, at + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 128 ? "light" : "dark";
}

/** A plain-text field of a widget's props: a string of at most `max` characters, `fallback` when absent. */
export function textProp(raw: RawProps, key: string, max: number, fallback = ""): Result<string> {
  const value = raw[key] ?? fallback;
  if (typeof value !== "string" || value.length > max) return fail(`${key} must be text of up to ${max} characters`);
  return ok(value);
}
