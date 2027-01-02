/**
 * What a key or dial shows, from ShowSteward's state feed: the live icons.
 *
 * Keys look like the web deck's buttons (docs/v2/mockups/deck.html, .key-btn): a dark face with
 * the line icon; a toggle that is on is pink-tinted with a pink edge, as the deck's `.on` keys are;
 * a counter shows its count, a volume its level, slow mode its seconds. When ShowSteward can't be
 * reached, or can't tell (OBS not connected), the icon is dimmed. The Stream Deck app draws the
 * key's title over this, at the bottom. The Warnings key (D-45) says "All good", or turns red and says
 * what is wrong. A giveaway's keys (decision 68) show how many are in, the time left and a winner's claim countdown;
 * Draw is dimmed until entries close. The mixer's keys (decision 81) show the sound's volume, and "Off" while the mixer is off;
 * its dials show each sound by its own name and icon.
 *
 * Pure: the same state always gives the same picture, so the tests can check them.
 */
import {
  mixerActionParts,
  mixerHeard,
  mixerMuteIcon,
  mixerSound,
  remoteActionLit,
  showTimeLeft,
  warningsKeyLook,
  type RemoteActionInfo,
  type RemoteChoices,
  type RemoteStateView,
} from "@showsteward/protocol";
import type { ConnectionKind } from "./inspector-messages.js";
import { glyphShapes } from "./glyphs.js";
import { actionInput, type KeySettings } from "./settings.js";
import { targetChoices } from "./targets.js";

// The design system's dark theme (packages/ui/src/tokens): a raised surface, text, the marquee pink.
const COLOURS = {
  face: "#26222d",
  edge: "#3a3444",
  text: "#ece8f1",
  dim: "#8f899b",
  accent: "#ff5fa8",
  accentFace: "#4a2a3d",
  warn: "#f2b84b",
  warnFace: "#4a3d26",
  alarmFace: "#c43333",
  white: "#ffffff",
} as const;

/** How a face is drawn. "alarm": the Warnings key while something is wrong. */
export type Look = "off" | "on" | "unknown" | "offline" | "ask" | "alarm";

export interface KeyArt {
  glyph: string;
  look: Look;
  /** A short value drawn under the icon: "12", "45%", "10s". */
  value?: string;
  /** Small words instead of a value: "Press again". */
  caption?: string;
}

const escape = (s: string): string => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** A 144 px key face as SVG (the Stream Deck app scales it for 72 px keys). */
export function keySvg(art: KeyArt): string {
  const alarm = art.look === "alarm";
  const face = art.look === "on" ? COLOURS.accentFace : art.look === "ask" ? COLOURS.warnFace : alarm ? COLOURS.alarmFace : COLOURS.face;
  const edge = art.look === "on" ? COLOURS.accent : art.look === "ask" ? COLOURS.warn : alarm ? COLOURS.alarmFace : COLOURS.edge;
  const ink = art.look === "on" ? COLOURS.accent : art.look === "ask" ? COLOURS.warn : alarm ? COLOURS.white : art.look === "off" ? COLOURS.text : COLOURS.dim;
  const words = art.value ?? art.caption;
  // With words the icon moves up and shrinks; the title (drawn by the Stream Deck app) sits at the bottom.
  const size = words ? 46 : 62;
  const top = words ? 14 : 22;
  const scale = size / 24;
  const icon = `<g transform="translate(${(144 - size) / 2} ${top}) scale(${scale})" fill="none" stroke="${ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${glyphShapes(art.glyph)}</g>`;
  const text =
    art.value !== undefined
      ? `<text x="72" y="${top + size + 34}" text-anchor="middle" font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="${art.value.length > 5 ? 24 : 32}" font-weight="700" fill="${art.look === "off" ? COLOURS.text : ink}">${escape(art.value)}</text>`
      : art.caption !== undefined
        ? `<text x="72" y="${top + size + 30}" text-anchor="middle" font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="700" fill="${ink}">${escape(art.caption)}</text>`
        : "";
  // Not connected: a small amber dot in the corner, so a glance says "ShowSteward isn't there".
  const dot = art.look === "offline" ? `<circle cx="124" cy="20" r="8" fill="${COLOURS.warn}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="144" height="144"><rect width="144" height="144" fill="${face}"/><rect x="3" y="3" width="138" height="138" rx="18" fill="none" stroke="${edge}" stroke-width="${art.look === "on" || art.look === "ask" ? 6 : 2}"/>${icon}${text}${dot}</svg>`;
}

/** An SVG as the data URL setImage and setFeedback take. */
export const svgDataUrl = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** The two pictures a dial's touch strip shows beside its level (48 px icon). */
export function dialIconSvg(glyph: string, look: Look): string {
  const ink = look === "on" ? COLOURS.accent : look === "off" ? COLOURS.text : COLOURS.dim;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphShapes(glyph)}</svg>`;
}

// ---------------------------------------------------------------- from the state to a face

/** Actions whose key has two states (off and on) in the manifest: those the state feed can light. */
export function hasLight(info: RemoteActionInfo): boolean {
  return info.kind === "toggle" || info.kind === "hold" || info.id === "obs.scene" || info.id === "panic.press" || info.id === "warnings.show";
}

export interface FaceContext {
  connection: ConnectionKind;
  state: RemoteStateView | null;
  /** What actions can point at, with the names they have now. */
  choices?: RemoteChoices | null;
  /** The key is waiting for its second press (an ad). */
  asking?: boolean;
  /** The time now, for a part of the show that counts down; the state's own when left out. */
  now?: number;
  /** The panic key is being held down, and its second isn't up yet. */
  held?: boolean;
}

export interface KeyFace {
  /** 0 off, 1 on; only for keys with a light. */
  state: 0 | 1;
  art: KeyArt;
  /** The title to set, or null to leave the manifest's (or the streamer's own). */
  title: string | null;
}

/** The value a key shows under its icon, from the state; undefined for none. */
function keyValue(info: RemoteActionInfo, settings: KeySettings, state: RemoteStateView, now: number): { value?: string; known: boolean } {
  switch (info.target === "counter" ? "counter" : info.id) {
    case "counter": {
      const counter = state.counters?.find((c) => c.id === settings.target);
      return counter ? { value: String(counter.value), known: true } : { value: "?", known: false };
    }
    case "music.stream-volume":
      return state.music ? { value: `${Math.round(state.music.streamVolume)}%`, known: true } : { known: false };
    case "music.listen-volume":
      return state.music ? { value: `${Math.round(state.music.listenVolume)}%`, known: true } : { known: false };
    case "chat.slow":
      return state.chat?.slowSeconds ? { value: `${state.chat.slowSeconds}s`, known: true } : { known: true };
    case "shows.next": {
      const left = state.show ? showTimeLeft(state.show, now) : null;
      return left === null ? { known: true } : { value: left, known: true };
    }
    case "shows.start-end":
      return state.show ? { value: `${state.show.number} of ${state.show.parts}`, known: true } : { known: true };
    case "alerts.hold":
      return state.alerts?.held && state.alerts.heldCount > 0 ? { value: String(state.alerts.heldCount), known: true } : { known: true };
    default:
      return { known: true };
  }
}

/** The title a key sets: what it points at, by name ("Deaths", "Just Chatting"), or the part of the show that is on; null to leave it. */
function keyTitle(info: RemoteActionInfo, settings: KeySettings, { state, choices }: FaceContext): string | null {
  if (info.target === "counter") {
    const counter = state?.counters?.find((c) => c.id === settings.target);
    return counter?.name ?? settings.targetName ?? null;
  }
  // The headphones' keys and dials have the headphones for their icon, and otherwise the same words.
  if (info.target === "mixer-channel") return (state ? mixerSound(state, settings.target)?.name : undefined) ?? settings.targetName ?? null;
  if (info.id === "shows.start-end") return state?.show?.part ?? null;
  if (info.target === "scene" || info.target === "input") return settings.target ?? null;
  if (info.target && info.target !== "poll" && info.target !== "prediction") {
    // The key keeps the name its target had when it was chosen; it may have another by now.
    const now = choices ? targetChoices(info, choices)?.find(({ value }) => value === settings.target)?.label : undefined;
    return now ?? settings.targetName ?? settings.target ?? null;
  }
  return null;
}

/** m:ss from milliseconds, never below 0:00: a giveaway's time left or a winner's claim countdown. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Decision 68 (S-22-giveaways, "What the buttons show"): a Run key for the giveaway that is open, and Close entries,
 * show how many are in (the time left as the title when it closes by itself); Accept and Draw again show the claim
 * countdown; Draw is dimmed until entries close, and while a winner waits for Accept.
 */
function giveawayFace(info: RemoteActionInfo, settings: KeySettings, state: RemoteStateView, now: number, title: string | null): KeyFace {
  const running = state.giveaway;
  const off: KeyFace = { state: 0, art: { glyph: info.icon, look: "off" }, title };
  if (!running || running.phase === "done") return info.id === "giveaways.draw" ? { ...off, art: { glyph: info.icon, look: "unknown" } } : off;
  const open = running.phase === "open";
  const count = running.count.toLocaleString("en-GB");
  const left = open && running.endsAt !== null ? `${clock(running.endsAt - now)} left` : null;
  switch (info.id) {
    case "giveaways.run":
      return open && running.giveaway !== null && running.giveaway === settings.target
        ? { state: 0, art: { glyph: info.icon, look: "on", value: count }, title: left ?? title }
        : off;
    case "giveaways.close":
      return open ? { state: 0, art: { glyph: info.icon, look: "on", value: count }, title: left ?? title } : off;
    case "giveaways.draw":
      return running.phase === "closed"
        ? { state: 0, art: { glyph: info.icon, look: "on", value: count }, title }
        : { state: 0, art: { glyph: info.icon, look: "unknown" }, title };
    case "giveaways.accept":
    case "giveaways.redraw":
      return running.phase === "winner" && running.claimUntil !== null
        ? { state: 0, art: { glyph: "clock", look: "on", value: clock(running.claimUntil - now) }, title: "to answer" }
        : off;
    default:
      return off;
  }
}

/** Decision 81: a key for one of the mixer's sounds: its volume, or "Muted" with a pink edge on its Mute key. */
function mixerFace(info: RemoteActionInfo, settings: KeySettings, state: RemoteStateView, title: string | null): KeyFace {
  const sound = mixerSound(state, settings.target);
  const { does, ears } = mixerActionParts(info.id) ?? { does: "volume" as const, ears: false };
  const heard = sound && mixerHeard(sound, ears);
  const glyph = does !== "mute" || !sound ? info.icon : !ears ? mixerMuteIcon(sound.icon) : heard?.muted ? "volumeoff" : info.icon;
  if (state.mixer?.on === false) return { state: 0, art: { glyph, look: "off", value: "Off" }, title };
  if (!heard) return { state: 0, art: { glyph, look: "unknown" }, title };
  const lit = does === "mute" && heard.muted;
  return { state: lit ? 1 : 0, art: { glyph, look: lit ? "on" : "off", value: heard.muted ? "Muted" : `${Math.round(heard.volume)}%` }, title };
}

/** What one key shows now. */
export function keyFace(info: RemoteActionInfo, settings: KeySettings, ctx: FaceContext): KeyFace {
  const title = keyTitle(info, settings, ctx);
  if (ctx.held) return { state: 0, art: { glyph: info.icon, look: "ask", caption: "Keep holding" }, title };
  if (ctx.asking) return { state: 0, art: { glyph: info.icon, look: "ask", caption: "Press again" }, title };
  if (ctx.connection !== "connected" || !ctx.state) return { state: 0, art: { glyph: info.icon, look: "offline" }, title };
  if (info.id === "warnings.show") {
    const look = warningsKeyLook(ctx.state.warnings);
    if (!look.says) return { state: 0, art: { glyph: info.icon, look: "unknown" }, title };
    const art: KeyArt = { glyph: look.says.icon, look: look.says.warn ? "alarm" : "off", ...(look.note ? { caption: look.note } : {}) };
    return { state: look.lit ? 1 : 0, art, title: look.says.label };
  }
  if (info.group === "mixer") return mixerFace(info, settings, ctx.state, title);
  if (info.group === "giveaways") return giveawayFace(info, settings, ctx.state, ctx.now ?? ctx.state.at, title);
  const lit = remoteActionLit(info.id, actionInput(info, settings), ctx.state);
  const { value, known } = keyValue(info, settings, ctx.state, ctx.now ?? ctx.state.at);
  const look: Look = !known ? "unknown" : lit === true ? "on" : lit === false || !hasLight(info) ? "off" : "unknown";
  return { state: lit === true ? 1 : 0, art: value === undefined ? { glyph: info.icon, look } : { glyph: info.icon, look, value }, title };
}

/** What a volume dial's touch strip shows ($B1: title, icon, value, bar). */
export interface DialFace {
  level: number | null;
  value: string;
  look: Look;
  glyph: string;
  /** One of the mixer's sounds, by its name; null leaves the title the streamer or the manifest gave. */
  title: string | null;
}

/** The level a dial starts turning from; null while it isn't known, or while the mixer is off. */
export function dialLevel(info: RemoteActionInfo, settings: KeySettings, state: RemoteStateView): number | null {
  const mixer = mixerActionParts(info.id);
  if (mixer) {
    const sound = state.mixer?.on ? mixerSound(state, settings.target) : undefined;
    return sound ? Math.round(mixerHeard(sound, mixer.ears).volume) : null;
  }
  if (!state.music) return null;
  return Math.round(info.id === "music.listen-volume" ? state.music.listenVolume : state.music.streamVolume);
}

export function dialFace(info: RemoteActionInfo, settings: KeySettings, ctx: FaceContext, pending: number | null = null): DialFace {
  const title = info.target === "mixer-channel" ? keyTitle(info, settings, ctx) : null;
  const plain = { glyph: info.icon, title };
  if (ctx.connection !== "connected" || !ctx.state) return { level: null, value: "–", look: "offline", ...plain };
  const now = dialLevel(info, settings, ctx.state);
  const mixer = mixerActionParts(info.id);
  if (now === null) return { level: null, value: mixer && ctx.state.mixer?.on === false ? "Off" : "–", look: "unknown", ...plain };
  const level = pending ?? now;
  const sound = mixer ? mixerSound(ctx.state, settings.target) : undefined;
  if (!mixer || !sound) return { level, value: level === 0 ? "Muted" : `${level}%`, look: level === 0 ? "unknown" : "off", ...plain };
  if (!mixerHeard(sound, mixer.ears).muted) return { level, value: `${level}%`, look: "off", glyph: mixer.ears ? info.icon : sound.icon, title };
  // The bar shows the volume it goes back to, and turning it says the level.
  return { level, value: pending === null ? "Muted" : `${level}%`, look: "unknown", glyph: mixer.ears ? "volumeoff" : mixerMuteIcon(sound.icon), title };
}

/** The level a turn of the dial asks for: the current one plus the clicks times the step, kept from 0 to 100. */
export function turnedLevel(current: number, ticks: number, step: number): number {
  return Math.max(0, Math.min(100, Math.round(current + ticks * step)));
}
