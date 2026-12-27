/**
 * What the Ads and Stream info panels (D-24-panels) say: which of their states shows, and Stream info's figures. Pure,
 * so it is tested alone. Only what Twitch has said is shown: a figure ShowSteward does not know is left out.
 */
import type { StreamStats } from "@showsteward/protocol";
import { numberText } from "../counters/counters-format.js";
import { stopwatch } from "../status/obs-format.js";

export type AdsPanelLook =
  /** One line, nothing to press. */
  | { kind: "note"; text: string }
  /** D-25: Connect Twitch. */
  | { kind: "signed-out" }
  /** Twitch's ads permission is missing: Allow on Twitch (X-03). */
  | { kind: "permission" }
  /** D-14's figures, Snooze and Run an ad now. */
  | { kind: "schedule"; stats: StreamStats & { ads: NonNullable<StreamStats["ads"]> } };

export const ASKING_FOR_ADS = "Asking Twitch for your ad schedule…";

/**
 * Which of the Ads panel's states shows. `signedIn` null: Twitch's sign-in is not known yet. `live` is `stream.live`'s
 * (null until known). Lesson 10: without the background service nothing it said before is shown.
 */
export function adsPanelLook(connected: boolean, signedIn: boolean | null, stats: StreamStats | null, live: boolean | null): AdsPanelLook {
  if (!connected) return { kind: "note", text: "Ads show here again once ShowSteward's background service is back." };
  if (signedIn === false) return { kind: "signed-out" };
  if (signedIn === null || !stats) return { kind: "note", text: ASKING_FOR_ADS };
  if (stats.adsWhy === "permission") return { kind: "permission" };
  if (stats.adsWhy === "not-affiliate") return { kind: "note", text: "Twitch runs ads only for Affiliates and Partners, so this channel has no ad schedule." };
  if (live !== true || stats.adsWhy === "offline") return { kind: "note", text: "Twitch's ad schedule shows here while you're live." };
  const ads = stats.ads;
  if (!ads) return { kind: "note", text: ASKING_FOR_ADS };
  return { kind: "schedule", stats: { ...stats, ads } };
}

export interface StreamFact {
  key: "category" | "viewers" | "uptime" | "stream";
  label: string;
  value: string;
  /** A figure (tabular digits). */
  num: boolean;
}

/**
 * Stream info's figures under the title: the category; while live the viewers and how long the stream has run;
 * offline, "Stream: Offline". `live` null (not known yet): neither. `startedAt` and `viewers` null: left out.
 */
export function streamFacts(category: string | null, live: boolean | null, startedAt: number | null, viewers: number | null, now: number): StreamFact[] {
  const facts: StreamFact[] = [{ key: "category", label: "Category", value: category ?? "None set", num: false }];
  if (live === true) {
    if (viewers !== null) facts.push({ key: "viewers", label: "Viewers", value: numberText(viewers), num: true });
    if (startedAt !== null) facts.push({ key: "uptime", label: "Live for", value: stopwatch(now - startedAt), num: true });
  } else if (live === false) facts.push({ key: "stream", label: "Stream", value: "Offline", num: false });
  return facts;
}

/** The title as the panel shows it: null when there is none ("No title set"). */
export const titleShown = (title: string | null | undefined): string | null => (title && title.trim() !== "" ? title : null);
