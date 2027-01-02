/**
 * Words and checks for the Channel rewards screens (S-14, S-15, X-12) and the Reward requests panel.
 * Pure, so they are tested alone.
 */
import { spell } from "@showsteward/ui";
import { REWARD_LIMITS, rewardFieldsSchema, type Reward, type RewardFields, type RewardsPage } from "@showsteward/protocol";

/** S-15's colour swatches, from the mock-up. */
export const REWARD_COLOURS = ["#3BB3E0", "#FF5FA8", "#F2B84B", "#5FD38D", "#7B5CFF", "#E05A6A"] as const;

/** Twitch's help page on the Affiliate programme (X-12 "See how Affiliate works on Twitch"). */
export const AFFILIATE_HELP = "https://help.twitch.tv/s/article/joining-the-affiliate-program";

/** Twitch's own page for the channel's rewards (S-14 "Manage on Twitch", S-15 "Set icon on Twitch"). */
export function twitchRewardsPage(login: string | null): string {
  return login && /^[a-zA-Z0-9_]{1,25}$/.test(login)
    ? `https://dashboard.twitch.tv/u/${login.toLowerCase()}/viewer-rewards/channel-points/rewards`
    : "https://dashboard.twitch.tv/viewer-rewards/channel-points/rewards";
}

export const pointsText = (n: number): string => n.toLocaleString("en-GB");

/** "5 min", "1 h 30 min", "2 days" for S-14's Cooldown column. */
export function cooldownText(seconds: number | null): string {
  if (seconds === null) return "None";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes % (24 * 60) === 0) return `${minutes / (24 * 60)} ${minutes === 24 * 60 ? "day" : "days"}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** S-14's Limits cell, one short line (UX-064): "5 min · 10 a stream", "2 a stream", "None". */
export function limitsCell(r: Pick<Reward, "cooldownSeconds" | "maxPerStream">): string {
  const parts = [
    r.cooldownSeconds === null ? null : cooldownText(r.cooldownSeconds),
    r.maxPerStream === null ? null : `${pointsText(r.maxPerStream)} a stream`,
  ];
  return parts.filter(Boolean).join(" · ") || "None";
}

/** The chip beside a reward's name (UX-064), and what it means for a screen reader and the pointer. */
export interface RewardStatus {
  label: "Hidden" | "Paused" | "Used up";
  help: string;
  tone: "neutral" | "warn";
}

/** Hidden first (viewers can't see it at all), then Paused, then Used up for this stream; null for a reward viewers can redeem. */
export function rewardStatus(r: Pick<Reward, "enabled" | "paused" | "inStock">): RewardStatus | null {
  if (!r.enabled) return { label: "Hidden", help: "Viewers can't see it on Twitch.", tone: "neutral" };
  if (r.paused) return { label: "Paused", help: "Viewers can see it but can't redeem it.", tone: "warn" };
  if (!r.inStock) return { label: "Used up", help: "Its limit for this stream is reached.", tone: "neutral" };
  return null;
}

/** S-14's Done column (UX-064): marked as done by itself, or waiting for the streamer. */
export const doneText = (r: Pick<Reward, "skipQueue">): string => (r.skipQueue ? "Auto" : "You approve");

/** Over this many rewards made here, S-14 offers Find a reward and Sort by (UX-064). */
export const FIND_FROM = 12;

export type RewardSort = "order" | "cost" | "name";
export const REWARD_SORTS: readonly { value: RewardSort; label: string }[] = [
  { value: "order", label: "Your order" },
  { value: "cost", label: "Cost" },
  { value: "name", label: "Name" },
];

/** The rewards S-14 shows: those whose name or description has every word of `find`, in the order asked for (the streamer's own kept for ties). */
export function shownRewards<T extends Pick<Reward, "title" | "prompt" | "cost">>(rewards: readonly T[], find: string, sort: RewardSort): T[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? rewards.filter((r) => words.every((w) => `${r.title} ${r.prompt}`.toLowerCase().includes(w))) : [...rewards];
  if (sort === "cost") return found.sort((a, b) => a.cost - b.cost);
  if (sort === "name") return found.sort((a, b) => a.title.localeCompare(b.title, "en-GB", { sensitivity: "base" }));
  return found;
}

/** "25,000" for a cost box that is not being typed in (UX-063); what can't be read stays as typed. */
export function costShown(text: string): string {
  const n = whole(text);
  return Number.isFinite(n) ? pointsText(n) : text;
}

/** S-15's line under the name: "Redeemed 86 times. Last by Rookwood at 20:21." */
export function redeemedLine(stats: Reward["stats"], time: (at: number) => string): string {
  if (!stats || stats.runs === 0) return "Not redeemed yet.";
  const times = stats.runs === 1 ? "once" : `${pointsText(stats.runs)} times`;
  const last = stats.lastRunAt === null ? "" : stats.lastBy ? ` Last by ${stats.lastBy} at ${time(stats.lastRunAt)}.` : ` Last at ${time(stats.lastRunAt)}.`;
  return `Redeemed ${times}.${last}`;
}

/** "12 of 50 used" */
export const usedText = (count: number): string => `${count} of ${REWARD_LIMITS.maxRewards} used`;

/** The name a recreated reward starts with: Twitch keeps names unique while the old one is there. */
export function recreateName(title: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; n < 100; n++) {
    const suffix = n === 1 ? " (new)" : ` (new ${n})`;
    const name = `${title.slice(0, REWARD_LIMITS.maxTitle - suffix.length).trimEnd()}${suffix}`;
    if (!lower.has(name.toLowerCase())) return name;
  }
  return title.slice(0, REWARD_LIMITS.maxTitle);
}

/** S-15's form as typed: numbers stay text until saved. */
export interface RewardDraft {
  title: string;
  cost: string;
  prompt: string;
  colour: string;
  userInput: boolean;
  enabled: boolean;
  paused: boolean;
  cooldownOn: boolean;
  cooldownMinutes: string;
  perStreamOn: boolean;
  perStream: string;
  perUserOn: boolean;
  perUser: string;
  skipQueue: boolean;
  animation: string | null;
  chatOn: boolean;
  chat: string;
}

export function newDraft(): RewardDraft {
  return {
    title: "",
    cost: "500",
    prompt: "",
    colour: REWARD_COLOURS[0],
    userInput: false,
    enabled: true,
    paused: false,
    cooldownOn: true,
    cooldownMinutes: "5",
    perStreamOn: false,
    perStream: "10",
    perUserOn: false,
    perUser: "2",
    skipQueue: true,
    animation: null,
    chatOn: false,
    chat: "",
  };
}

export function draftOf(r: Reward): RewardDraft {
  return {
    title: r.title,
    cost: String(r.cost),
    prompt: r.prompt,
    colour: r.colour,
    userInput: r.userInput,
    enabled: r.enabled,
    paused: r.paused,
    cooldownOn: r.cooldownSeconds !== null,
    cooldownMinutes: r.cooldownSeconds === null ? "5" : String(Math.max(1, Math.round(r.cooldownSeconds / 60))),
    perStreamOn: r.maxPerStream !== null,
    perStream: String(r.maxPerStream ?? 10),
    perUserOn: r.maxPerUserPerStream !== null,
    perUser: String(r.maxPerUserPerStream ?? 2),
    skipQueue: r.skipQueue,
    animation: r.happens.animation?.id ?? null,
    chatOn: r.happens.chat !== null,
    chat: r.happens.chat ?? "",
  };
}

const DRAFT_KEYS = Object.keys(newDraft()) as (keyof RewardDraft)[];

/** Nothing in the form differs, so there is nothing to save. */
export const sameDraft = (a: RewardDraft, b: RewardDraft): boolean => DRAFT_KEYS.every((key) => a[key] === b[key]);

/**
 * The reward changed elsewhere while its form is open (shown or hidden from the list, or on Twitch):
 * what the person has not touched since `base` follows `fresh`, and what they typed stays.
 */
export function followReward(draft: RewardDraft, base: RewardDraft, fresh: RewardDraft): RewardDraft {
  const kept = Object.fromEntries(DRAFT_KEYS.filter((key) => draft[key] !== base[key]).map((key) => [key, draft[key]]));
  return { ...fresh, ...kept };
}

/**
 * The page to show after a refresh. When Twitch did not answer, or is being signed in to again, the
 * rewards from the last answer are kept beside its message: only a real answer says one is gone.
 */
export function keepRewards(before: RewardsPage | null, now: RewardsPage): RewardsPage {
  return before && (now.status === "unavailable" || now.status === "not-signed-in") ? { ...now, rewards: before.rewards } : now;
}

/** X-12 "Check again now": what the check found (null: it got no answer). */
export function checkedAgain(page: RewardsPage | null): { kind: "done" | "problem"; title: string; text: string } {
  if (page?.status === "ready") return { kind: "done", title: "Channel points are on", text: "You can make rewards now." };
  if (page?.status === "not-affiliate")
    return { kind: "done", title: "Checked just now", text: "Not yet: Twitch has not switched on channel points for your channel." };
  return { kind: "problem", title: "Could not check", text: page?.message ?? "ShowSteward's background service did not answer. Try again in a moment." };
}

export type RewardField = "title" | "cost" | "prompt" | "colour" | "cooldown" | "perStream" | "perUser" | "chat";

const whole = (text: string): number => (/^\s*\d+\s*$/.test(text.replace(/,/g, "")) ? Number(text.replace(/,/g, "")) : NaN);

/**
 * The draft as `rewards.save` takes it, or the first problem and the field it is about. The
 * cooldown is counted in whole minutes, as Twitch's own form does.
 */
export function readDraft(d: RewardDraft): { ok: true; fields: RewardFields } | { ok: false; field: RewardField; error: string } {
  const cost = whole(d.cost);
  if (!Number.isFinite(cost)) return { ok: false, field: "cost", error: "Enter the cost as a whole number of points." };
  const minutes = whole(d.cooldownMinutes);
  if (d.cooldownOn && !Number.isFinite(minutes)) return { ok: false, field: "cooldown", error: "Enter the cooldown as a whole number of minutes." };
  const perStream = whole(d.perStream);
  if (d.perStreamOn && !Number.isFinite(perStream)) return { ok: false, field: "perStream", error: "Enter how many times as a whole number." };
  const perUser = whole(d.perUser);
  if (d.perUserOn && !Number.isFinite(perUser)) return { ok: false, field: "perUser", error: "Enter how many times as a whole number." };
  if (!/^#[0-9A-Fa-f]{6}$/.test(d.colour.trim())) return { ok: false, field: "colour", error: spell("Enter a colour such as #3BB3E0.") };
  const parsed = rewardFieldsSchema.safeParse({
    title: d.title,
    cost,
    prompt: d.prompt,
    colour: d.colour.trim(),
    userInput: d.userInput,
    enabled: d.enabled,
    paused: d.paused,
    cooldownSeconds: d.cooldownOn ? minutes * 60 : null,
    maxPerStream: d.perStreamOn ? perStream : null,
    maxPerUserPerStream: d.perUserOn ? perUser : null,
    skipQueue: d.skipQueue,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const key = String(issue?.path[0] ?? "title");
    const field: RewardField =
      key === "cooldownSeconds"
        ? "cooldown"
        : key === "maxPerStream"
          ? "perStream"
          : key === "maxPerUserPerStream"
            ? "perUser"
            : key === "cost" || key === "prompt" || key === "colour"
              ? key
              : "title";
    return { ok: false, field, error: issue?.message ? `${issue.message}.` : "Check this value." };
  }
  if (d.chatOn && d.chat.trim() === "") return { ok: false, field: "chat", error: "Enter the chat message, or untick it." };
  if (d.chatOn && d.chat.trim().length > REWARD_LIMITS.maxChat)
    return { ok: false, field: "chat", error: `The chat message must be at most ${REWARD_LIMITS.maxChat} characters.` };
  return { ok: true, fields: parsed.data };
}
/** "8 of 45 characters" */
export const charactersText = (text: string, max: number): string => `${text.length} of ${max} characters`;

/** Under "I'll approve each one", by the names of the Reward requests panel's own buttons. */
export const APPROVE_EACH_NOTE = "It waits in the dashboard's Reward requests panel. Press Accept to play it, or Refund to give the viewer their points back.";

/** The check before a reward is deleted: what is still waiting is not given back. */
export const DELETE_REWARD_BODY =
  "It is removed from Twitch as well. Twitch marks any redemptions still waiting as done, so those points are not returned. To give them back, press Refund on each one on the dashboard first.";

/** The Reward requests panel's line for one redemption: "Rookwood redeemed Name a chicken". */
export function requestLabel(r: { user: { name: string }; rewardTitle: string }): string {
  return `${r.user.name} redeemed ${r.rewardTitle}`;
}
