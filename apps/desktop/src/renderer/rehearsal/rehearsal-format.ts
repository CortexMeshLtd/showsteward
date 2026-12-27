/** Rehearsal's words (D-47). The Core decides; these only say it. */
import type { IconName } from "@showsteward/ui";
import type { RehearsalBusy, RehearsalMake, RehearsalSummary } from "@showsteward/protocol";

export const STRIPE_WORDS = "Nothing goes to Twitch. The people in chat are pretend.";
export const QUESTION_BODY = "Your alerts and scenes play in OBS, so don't go live until you are done.";
/** Under the summary: what the pretend audience changed has gone, and what real people did meanwhile stays (REH4-3). */
export const PUT_BACK_WORDS = "What the pretend audience did is gone from your counts, goals and latest follower.";
export const COMPOSER_PLACEHOLDER = "Try a message. It stays here";

export const BUSY_LABELS: Readonly<Record<RehearsalBusy, string>> = { quiet: "Quiet", normal: "Normal", busy: "Busy", stop: "Stop" };

export interface MakeButton {
  what: RehearsalMake;
  label: string;
  icon: IconName;
}

/** "Make it happen now". */
export const MAKE_NOW: readonly MakeButton[] = [
  { what: "follow", label: "Follow", icon: "heart" },
  { what: "sub", label: "Sub", icon: "star" },
  { what: "gift", label: "5 gift subs", icon: "gift" },
  { what: "donation", label: "Donation", icon: "dollar" },
  { what: "raid", label: "Raid", icon: "users" },
  { what: "busy-chat", label: "Busy chat", icon: "chat" },
];

/** "Something goes wrong". */
export const GOES_WRONG: readonly MakeButton[] = [
  { what: "mic-silent", label: "Mic silent", icon: "micoff" },
  { what: "ad-break", label: "An ad break", icon: "megaphone" },
];

export const questionTitle = (showName: string | null): string => (showName ? `Rehearse ${showName}?` : "Rehearse without a running order?");

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "18 minutes, 4 parts." */
export function summaryHead(summary: Pick<RehearsalSummary, "minutes" | "parts">): string {
  const time = summary.minutes < 1 ? "Under a minute" : plural(summary.minutes, "minute");
  return summary.parts === null ? `${time}.` : `${time}, ${plural(summary.parts, "part")}.`;
}

export const summaryTitle = (summary: Pick<RehearsalSummary, "ended">): string =>
  summary.ended === "live" ? "Your stream went live, so the rehearsal ended" : "That was the rehearsal";

/** The window's title while rehearsing: "comedymonkey · Rehearsal" in place of the game. */
export const rehearsalTitle = (channel: string | null): string => (channel ? `${channel} · Rehearsal` : "Rehearsal");
