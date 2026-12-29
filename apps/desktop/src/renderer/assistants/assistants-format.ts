/**
 * S-26 AI assistants: the words and choices the screen shows, kept pure so they are tested alone.
 */
import {
  ASSISTANT_KIND_LABELS,
  assistantGroupLabel,
  assistantGroups,
  type Assistant,
  type AssistantActivity,
  type AssistantGroup,
  type AssistantKind,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { animationRouteById } from "../animations/animation-routes.js";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** "20:51": the activity list's time column (today's times; older ones show the date as well). */
export function clockTime(at: number, now: number): string {
  const when = new Date(at);
  const time = timeOfDay(when);
  if (new Date(now).toDateString() === when.toDateString()) return time;
  return when.toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
}

/** "2 minutes ago", "on Tuesday", "on 3 December". */
export function whenText(at: number, now: number): string {
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return "just now";
  if (ago < 60 * MINUTE) {
    const m = Math.floor(ago / MINUTE);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  const then = new Date(at);
  if (new Date(now).toDateString() === then.toDateString()) return `today at ${timeOfDay(then)}`;
  if (ago < 6 * DAY) return `on ${then.toLocaleString(dateLocale(), { weekday: "long" })}`;
  return `on ${then.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;
}

/**
 * S-26's row line: "Connected now · last used 2 minutes ago · 41 actions this week". Connected means
 * the app is running ShowSteward's bridge at this moment (it holds a line open to the Core). While
 * "Allow assistants to connect" is off, it says so instead.
 */
export function assistantLine(a: Assistant, now: number, allowed = true): string {
  const parts = [allowed ? (a.connected ? "Connected now" : "Not connected") : "Cannot connect: “Allow assistants to connect” is off"];
  parts.push(a.lastUsedAt === null ? "not used yet" : `last used ${whenText(a.lastUsedAt, now)}`);
  if (a.actionsThisWeek > 0) parts.push(`${a.actionsThisWeek} action${a.actionsThisWeek === 1 ? "" : "s"} this week`);
  return parts.join(" · ");
}

/** Where S-26's "Open" goes for an entry: the page of what it made or changed, or null. */
export function openHref(a: AssistantActivity): string | null {
  if (!a.change || a.outcome !== "done") return null;
  if (a.open) return a.open;
  return a.animation && !a.tool.startsWith("use_") ? animationRouteById(a.animation) : null;
}

/**
 * What each switch leaves: "Suggest HTML for widgets and alerts" sits under "Set up" (S-O37), so switching Set up off switches it off too.
 */
export const withGroup = (groups: readonly AssistantGroup[], group: AssistantGroup, on: boolean): AssistantGroup[] =>
  assistantGroups(on ? [...groups, group] : groups.filter((g) => g !== group));

/** The chips: "Look" (on), "Moderate: off". */
export function groupChips(groups: readonly AssistantGroup[], all: readonly AssistantGroup[]): { label: string; on: boolean }[] {
  return all.map((g) => ({ on: groups.includes(g), label: groups.includes(g) ? assistantGroupLabel(g) : `${assistantGroupLabel(g)}: off` }));
}

export type ActivityFilter = "all" | "changes" | "asked";
export const ACTIVITY_FILTERS: readonly { key: ActivityFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "changes", label: "Changes" },
  { key: "asked", label: "Asked first" },
];

export function filterActivity(list: readonly AssistantActivity[], filter: ActivityFilter): AssistantActivity[] {
  if (filter === "changes") return list.filter((a) => a.change);
  if (filter === "asked") return list.filter((a) => a.outcome === "asked" || a.askedFirst === true);
  return [...list];
}

/** "Claude Desktop · Set up · was "Marquee · Follow"", or "Claude Desktop · waiting for you" for suggested HTML that waits (S-O37). */
export function activityLine(a: AssistantActivity, waits = false): string {
  return (waits ? [a.assistantName, "waiting for you"] : [a.assistantName, assistantGroupLabel(a.group), a.detail]).filter(Boolean).join(" · ");
}

/** The chip beside an entry that did not simply happen. */
export function outcomeChip(a: AssistantActivity): { text: string; tone?: "warn" | "bad" } | null {
  switch (a.outcome) {
    case "refused":
      return { text: "Refused", tone: "bad" };
    case "failed":
      // S-O37: its title and its line say all of it.
      if (a.group === "html") return null;
      return { text: "Did not work", tone: "bad" };
    case "asked":
      return { text: "Asked first", tone: "warn" };
    case "undone":
      return { text: "Undone" };
    default:
      return a.askedFirst ? { text: "You allowed it" } : null;
  }
}

const TOOL_ICONS: Readonly<Record<string, IconName>> = {
  send_test_to_obs: "flag",
  hide_animation: "eyeoff",
  use_animation_for: "bell",
  use_alert_set: "bell",
  list_channel_rewards: "award",
  list_assets: "image",
  check_animation: "check",
  rename_animation: "edit",
  save_alert: "bell",
  test_alert: "flag",
  save_command: "command",
  save_command_group: "command",
  set_command_group_enabled: "power",
  delete_command_group: "trash",
  save_timed_message: "clock",
  save_rule: "zap",
  set_rule_enabled: "power",
  test_rule: "flag",
  delete_rule: "trash",
  create_channel_reward: "award",
  update_channel_reward: "award",
  delete_channel_reward: "trash",
  pause_alerts: "pause",
  set_chat_modes: "chat",
  timeout_viewer: "clock",
  ban_viewer: "ban",
  unban_viewer: "user",
  clear_chat: "chat",
  run_ad: "megaphone",
  start_raid: "send",
  cancel_raid: "x",
  set_obs_muted: "micoff",
  list_widget_looks: "eye",
  get_widget_look: "eye",
  get_widget_look_format: "eye",
  check_widget_look: "check",
  suggest_widget_look: "edit",
};

export function activityIcon(a: AssistantActivity): IconName {
  // S-O37: what the streamer did with a suggestion, and one the checks stopped.
  if (a.group === "html" && a.change) return "check";
  if (a.group === "html" && a.outcome === "failed" && a.tool.startsWith("suggest_")) return "shield";
  if (TOOL_ICONS[a.tool]) return TOOL_ICONS[a.tool]!;
  if (a.group === "look") return "eye";
  if (a.group === "obs" || a.tool.includes("obs")) return "obs";
  if (a.tool.includes("set")) return "layers";
  return "film";
}

/** "Waits 42 more seconds for your answer." */
export function waitLine(expiresAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return left > 0 ? `It waits ${left} more second${left === 1 ? "" : "s"} for your answer. With no answer, it is not done.` : "Out of time: it is not done.";
}

/** What a newly connected assistant is called, and what a renamed kind becomes (only while it keeps its kind's name). */
export function nameForKind(kind: AssistantKind, current: string | null): string {
  const defaults: string[] = [...Object.values(ASSISTANT_KIND_LABELS), "My assistant"];
  if (current !== null && !defaults.includes(current)) return current;
  return kind === "other" ? "My assistant" : ASSISTANT_KIND_LABELS[kind];
}
