/**
 * What the dashboard's compact strip (mock-up D-03) shows, worked out from the topics it follows.
 * Pure, so it is tested alone; compact-view.tsx draws it.
 *
 * Only what ShowSteward knows is shown. The viewer count and the next ad's countdown come from the
 * Core's `streamStats.state` (stream-stats-format.ts) and are left out until Twitch has said. Music is
 * the dashboard player's own (music-player.tsx).
 */
import type { ChatPanelEntry, CounterView, ObsWindowState, StreamLive, StreamStats } from "@showsteward/protocol";
import { heldSystemLine, isOtherChannel, waitingHeld, type ChatLines } from "../chat/chat-format.js";
import { obsPanelChip, stopwatch, type ObsTone } from "../status/obs-format.js";
import type { WarningCode, WarningLook } from "../status/stream-warnings.js";
import { adChip, viewersStat, type TopStat } from "./stream-stats-format.js";

/** How many of the newest chat lines the strip keeps; the card shows as many as fit, newest at the bottom (a tall strip gets them all, UX-011). */
export const COMPACT_CHAT_LINES = 20;

/** The first chip: LIVE with the time since the stream started, or Offline; null while ShowSteward does not know, or while the background service is gone (`connected` false). */
export type LiveChipLook = { live: true; time: string | null; label: string } | { live: false; label: string };

export function liveChip(live: StreamLive | null, now: number, connected: boolean): LiveChipLook | null {
  if (!connected || !live || live.live === null) return null;
  if (!live.live) return { live: false, label: "Offline" };
  const time = live.startedAt === null ? null : stopwatch(now - live.startedAt);
  return { live: true, time, label: time ? `Live for ${time}` : "Live" };
}

/** The OBS chip: its dot's colour and what it says on hover and to screen readers ("OBS: Healthy"). */
export function obsChip(obs: ObsWindowState | null, connected: boolean): { tone: ObsTone; label: string } {
  if (!obs) return { tone: "neutral", label: "OBS: Checking…" };
  const chip = obsPanelChip(obs, connected);
  return { tone: chip.tone, label: `OBS: ${chip.label}` };
}

/**
 * The newest chat lines for the strip, oldest first. Lines held by AutoMod wait for Allow or Deny
 * in the full dashboard's chat, so they are left out here, as are the grey line a denied one
 * leaves and what the chat filters took out (D-40); other channels' lines are left out while "Show other channels" is off (D-35).
 */
export function latestChatLines(lines: ChatLines, hidingOthers: boolean, count = COMPACT_CHAT_LINES): ChatPanelEntry[] {
  const out: ChatPanelEntry[] = [];
  for (let i = lines.order.length - 1; i >= 0 && out.length < count; i--) {
    const entry = lines.byKey.get(lines.order[i]!);
    if (!entry || entry.caught || waitingHeld(entry) || heldSystemLine(entry) !== null) continue;
    if (hidingOthers && isOtherChannel(entry)) continue;
    out.push(entry);
  }
  return out.reverse();
}

/** D-27's "Show in compact mode": the counters with a row in the strip, in the Counters list's order. */
export function compactCounters(counters: readonly CounterView[] | null | undefined): CounterView[] {
  return (counters ?? []).filter((c) => c.inCompact);
}

// ---------- UX-011: chat gets the room first ----------

/** Chat never has less than three whole lines (24 px each, compact.css), its card's padding and border too, while anything else can give way. */
export const CHAT_KEEPS_PX = 84;
/** A counter's full row, the music row and the warning's own row, as compact.css draws them; and the gap between rows. */
export const COUNTER_ROW_PX = 28;
export const MUSIC_ROW_PX = 32;
export const WARNING_ROW_PX = 34;
export const STRIP_GAP_PX = 6;
/** How much room the full rows must find beyond what they need before the strip changes to them, so it does not flick back. */
const ROWS_MARGIN_PX = 8;

/**
 * The height the full rows take, gaps included, before they have been drawn: the counters' rows, the music row and the
 * warning's own row. Once drawn, the strip uses what they measured instead.
 */
export function rowsHeight(counters: number, warning: boolean): number {
  return (counters > 0 ? counters * COUNTER_ROW_PX + STRIP_GAP_PX : 0) + MUSIC_ROW_PX + STRIP_GAP_PX + (warning ? WARNING_ROW_PX + STRIP_GAP_PX : 0);
}

/**
 * How the strip draws its counters and the warning (mock-up dashboard-compact.html):
 * - "rows": each counter a full row, the warning a row of its own, the music row with its volume (a taller strip);
 * - "chips": the warning a chip in the status row, the counters chips beside the music on one row (its own 560 × 250).
 * `slack` is how much more than its three lines chat has now, less anything the strip runs past its foot by; `extra` how
 * much taller the rows are than the one row of chips. Rows give way to chips as soon as chat would have fewer than three
 * lines; chips go back to rows when the rows fit with room to spare, so the strip does not flick between the two.
 */
export function counterForm(now: "rows" | "chips", slack: number, extra: number): "rows" | "chips" {
  if (now === "rows") return slack < 0 ? "chips" : "rows";
  return slack >= extra + ROWS_MARGIN_PX ? "rows" : "chips";
}

/**
 * How many counter chips fit on the row, in order, with what must stay beside them (`reserved`: the music controls, and
 * room for a chip's − and + when it is pointed at); the rest go behind "N more" (`moreWidth` wide), which needs room only
 * when some are left over. `widths` are the chips as drawn, `gap` the space between things on the row.
 */
export function chipsThatFit(widths: readonly number[], room: number, reserved: number, moreWidth: number, gap: number): number {
  const fits = (n: number, withMore: boolean): boolean => {
    const items = widths.slice(0, n);
    const used = items.reduce((a, b) => a + b, 0) + gap * items.length + (withMore ? moreWidth + gap : 0);
    return used + reserved <= room;
  };
  if (fits(widths.length, false)) return widths.length;
  let n = 0;
  while (n < widths.length && fits(n + 1, true)) n++;
  return n;
}

/** The warning as a chip in the status row: a few words; the whole of it is the chip's tooltip (warningSentence). */
export const WARNING_CHIP: Readonly<Record<WarningCode, string>> = {
  "mic-muted": "Mic muted",
  "mic-silent": "Mic silent",
  reconnecting: "Stream cutting out",
  "network-drops": "Frames dropped",
  "waiting-scene": "Viewers waiting",
  "mixer-stopped": "Mixer stopped",
  "encoder-lag": "PC can't keep up",
  "render-lag": "PC can't keep up",
  "cpu-high": "PC can't keep up",
  "disk-low": "Disk filling up",
  "overlay-taken-out": "No overlay",
  "overlay-none": "No overlay",
  "music-missing": "Music missing",
  "music-taken-out": "Music missing",
  "music-new-scene": "New scene",
};

/** The warning's whole sentence, for the chip's tooltip and screen readers, with how many more the full dashboard has. */
export function warningSentence(look: Pick<WarningLook, "title" | "text">, more: number): string {
  const said = look.text ? `${look.title}. ${look.text}` : `${look.title}.`;
  return more > 0 ? `${said} And ${more} more in the full dashboard.` : said;
}

/** "5 more": the counters behind the button, and what it says to a screen reader. */
export function moreCounters(hidden: number): { label: string; spoken: string } {
  return { label: `${hidden} more`, spoken: `${hidden} more ${hidden === 1 ? "counter" : "counters"}` };
}

/** D-03's viewer count, while live and once Twitch has said. */
export function compactViewers(stats: StreamStats | null, live: boolean): TopStat | null {
  return live && stats?.signedIn && stats.viewers !== null ? viewersStat(stats.viewers) : null;
}

/** D-03's ad chip: the countdown to Twitch's next ad (or the ad break running), with what it is on hover. Null when there is none to show. */
export function compactAd(stats: StreamStats | null, live: boolean, now: number): { time: string; label: string } | null {
  const look = adChip(stats, live, now);
  if (!look || look.time === null) return null;
  return { time: look.time, label: `${look.words} ${look.time}` };
}
