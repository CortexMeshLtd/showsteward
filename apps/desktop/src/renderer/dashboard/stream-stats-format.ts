/**
 * What the top bar (D-01), the compact strip (D-03), the Advertisements pop-over (D-14) and the ad
 * warning in the stream warnings strip (D-18) say about the Core's `streamStats.state`. Pure, so it
 * is tested alone.
 *
 * Only what Twitch has said is shown: a figure ShowSteward does not know is left out, never shown
 * as 0. A channel that is not an Affiliate or Partner has no subs or ads on Twitch, so those are
 * left out quietly.
 */
import { AD_RUN_LENGTHS, AD_SNOOZE_MINUTES, type StreamStats } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { numberText } from "../counters/counters-format.js";

export { AD_RUN_LENGTHS, AD_SNOOZE_MINUTES };

/** The window's title: "comedymonkey · Minecraft" (D-01), or the channel alone when there is no category. */
export function titleText(channel: string, category: string | null | undefined): string {
  return category ? `${channel} · ${category}` : channel;
}

export interface TopStat {
  key: "viewers" | "followers" | "subs" | "sub-points";
  value: string;
  label: string;
  /** What it counts, on hover. */
  title: string;
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** The tip on D-01's sub points: what they are, and what Twitch counts with them. */
export const SUB_POINTS_TIP =
  "Sub points: each Tier 1 sub counts 1, Tier 2 counts 2 and Tier 3 counts 6. Twitch's sub goals and extra emote slots go by these.";

/** D-01's counts after "in chat": viewers while live, then followers, subs and sub points, each only when Twitch has said. */
export function topStats(stats: StreamStats | null, live: boolean): TopStat[] {
  if (!stats?.signedIn) return [];
  const out: TopStat[] = [];
  if (live && stats.viewers !== null) out.push(viewersStat(stats.viewers));
  if (stats.followers !== null)
    out.push({
      key: "followers",
      value: numberText(stats.followers),
      label: plural(stats.followers, "follower", "followers"),
      title: "Everyone who follows your channel on Twitch.",
    });
  if (stats.subs !== null) {
    out.push({
      key: "subs",
      value: numberText(stats.subs.total),
      label: plural(stats.subs.total, "sub", "subs"),
      title: "Your subscribers on Twitch, gifted subs included.",
    });
    // V1 showed them (feature inventory: kept); D-01 draws them after the subs.
    out.push({
      key: "sub-points",
      value: numberText(stats.subs.points),
      label: plural(stats.subs.points, "sub point", "sub points"),
      title: SUB_POINTS_TIP,
    });
  }
  return out;
}

/** The viewer count, for the top bar and the compact strip. */
export function viewersStat(viewers: number): TopStat {
  return {
    key: "viewers",
    value: numberText(viewers),
    label: plural(viewers, "viewer", "viewers"),
    title: "Twitch's count of people watching now. It changes about once a minute.",
  };
}

/** "12:40", or "1:02:40" over an hour. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export type AdChipLook =
  /** Twitch's next ad: "Next ad in 12:40". */
  | { kind: "next"; words: string; time: string }
  /** An ad break running: "Ad running 1:10". */
  | { kind: "running"; words: string; time: string }
  /** Nothing scheduled, or the next one is due now and Twitch has not said what follows. */
  | { kind: "none"; words: string; time: null }
  /** Twitch's permission for ads is missing: the pop-over asks for it (X-03). */
  | { kind: "permission"; words: string; time: null };

/**
 * D-01's ad chip: only while live on a channel Twitch runs ads for, and only once Twitch has said
 * (or when the permission to ask is missing). Null means no chip.
 */
export function adChip(stats: StreamStats | null, live: boolean, now: number): AdChipLook | null {
  if (!live || !stats?.signedIn) return null;
  if (stats.adsWhy === "permission") return { kind: "permission", words: "Ads", time: null };
  const ads = stats.ads;
  if (!ads) return null;
  if (ads.breakEndsAt !== null && ads.breakEndsAt > now) {
    const left = ads.breakEndsAt - now;
    return { kind: "running", words: "Ad running", time: countdown(left) };
  }
  if (ads.nextAdAt !== null && ads.nextAdAt > now) {
    const left = ads.nextAdAt - now;
    return { kind: "next", words: "Next ad in", time: countdown(left) };
  }
  return { kind: "none", words: "No ad scheduled", time: null };
}

export interface AdMenuRow {
  key: "next" | "length" | "preroll" | "snoozes";
  label: string;
  value: string;
  /** The value is a figure (tabular digits). */
  num: boolean;
}

/** D-14's four rows. */
export function adMenuRows(stats: StreamStats, now: number): AdMenuRow[] {
  const ads = stats.ads;
  if (!ads) return [];
  const running = ads.breakEndsAt !== null && ads.breakEndsAt > now;
  const next = running
    ? `Running, ${countdown(ads.breakEndsAt! - now)} left`
    : ads.nextAdAt !== null && ads.nextAdAt > now
      ? `in ${countdown(ads.nextAdAt - now)}`
      : "None scheduled";
  const preroll = ads.prerollFreeUntil !== null && ads.prerollFreeUntil > now ? Math.ceil((ads.prerollFreeUntil - now) / 60_000) : 0;
  const snoozes =
    ads.snoozeCount > 0
      ? numberText(ads.snoozeCount)
      : ads.snoozeRefreshAt !== null && ads.snoozeRefreshAt > now
        ? `None until ${timeOfDay(ads.snoozeRefreshAt)}`
        : "None";
  return [
    // UX-111: "Next ad in 12:41", never read as a time of day; the length written as the Run buttons write it.
    { key: "next", label: "Next ad", value: next, num: !running && next !== "None scheduled" },
    { key: "length", label: "Length", value: runLabel(ads.durationSeconds), num: false },
    { key: "preroll", label: "Pre-roll free for", value: `${numberText(preroll)} min`, num: true },
    { key: "snoozes", label: "Snoozes left", value: snoozes, num: false },
  ];
}

/** Whether "Snooze the next ad" can be pressed, and why not. */
export function snoozeLook(stats: StreamStats, now: number): { enabled: boolean; why: string | null } {
  const ads = stats.ads;
  if (!ads) return { enabled: false, why: "Twitch has not said when the next ad is." };
  if (ads.breakEndsAt !== null && ads.breakEndsAt > now) return { enabled: false, why: "An ad is running now." };
  if (ads.nextAdAt === null || ads.nextAdAt <= now) return { enabled: false, why: "Twitch has no ad scheduled to snooze." };
  if (ads.snoozeCount === 0)
    return {
      enabled: false,
      why:
        ads.snoozeRefreshAt !== null && ads.snoozeRefreshAt > now
          ? `No snoozes left. Twitch gives you another at ${timeOfDay(ads.snoozeRefreshAt)}.`
          : "No snoozes left.",
    };
  return { enabled: true, why: null };
}

/** Whether "Run an ad now" can be pressed, and why not. */
export function runLook(stats: StreamStats, now: number): { enabled: boolean; why: string | null } {
  const ads = stats.ads;
  if (ads?.breakEndsAt != null && ads.breakEndsAt > now) return { enabled: false, why: "An ad is running now." };
  if (ads?.runAgainAt != null && ads.runAgainAt > now) return { enabled: false, why: `Twitch lets you run another ad at ${timeOfDay(ads.runAgainAt)}.` };
  return { enabled: true, why: null };
}

/** D-14's lengths, written one way (UX-111): "30 s", "1 min", "1 min 30", "2 min", "3 min". */
export function runLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s} s`;
  return s === 0 ? `${m} min` : `${m} min ${s}`;
}

/** The ask before running one (X-07): "Run a 90-second ad now?". */
export function runQuestion(seconds: number): string {
  return seconds % 60 === 0 ? `Run a ${seconds / 60}-minute ad now?` : `Run a ${seconds}-second ad now?`;
}

/** "90 seconds", "2 minutes": an ad's length in words. */
export function lengthWords(seconds: number): string {
  return seconds % 60 === 0 && seconds >= 60
    ? `${seconds / 60} ${plural(seconds / 60, "minute", "minutes")}`
    : `${seconds} ${plural(seconds, "second", "seconds")}`;
}

export interface AdWarningLook {
  title: string;
  text: string;
  /** Snooze 5 min can be offered (a snooze is left). */
  canSnooze: boolean;
  /** The ad it is about, so a dismissed warning comes back for the next one. */
  key: number;
}

/**
 * D-18's "An ad starts in 1 minute": before Twitch's scheduled ad, while live. `before`: how many seconds before,
 * as S-48's "Tell you before" says (decision record 58).
 */
export function adWarning(stats: StreamStats | null, live: boolean, now: number, before = 60): AdWarningLook | null {
  const ads = stats?.ads;
  if (!live || !ads || ads.nextAdAt === null) return null;
  if (ads.breakEndsAt !== null && ads.breakEndsAt > now) return null;
  const left = Math.ceil((ads.nextAdAt - now) / 1000);
  if (left <= 0 || left > before) return null;
  const minutes = Math.max(1, Math.round(left / 60));
  return {
    title: left > 45 ? `An ad starts in ${minutes} ${plural(minutes, "minute", "minutes")}` : `An ad starts in ${left} ${plural(left, "second", "seconds")}`,
    text: `${lengthWords(ads.durationSeconds)}, scheduled by Twitch.`,
    canSnooze: ads.snoozeCount > 0,
    key: ads.nextAdAt,
  };
}
