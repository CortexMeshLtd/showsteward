/**
 * The words of Studio Home (S-01), from what the Core already knows. Pure, so it is tested alone.
 *
 * Nothing here is worked out afresh: "Needs attention" is the health checks (as D-04 and Diagnostics show
 * them, with the same Fix), ShowSteward's sources in OBS (S-05), the stream warnings (D-18, D-45), music that
 * can't be reached, a Twitch or Plex sign-in that ended, and an update that is ready. "What's set up" reads
 * each page's own state, and leaves a figure out rather than guess one.
 */
import { discordChip } from "../discord/discord-format.js";
import { LOOKS_CHECK, THEMES_ROUTE } from "../overlays/look-routes.js";
import { HA_ROUTE, haCardLine, haChip, HUE_ROUTE, hueCardLine, hueChip } from "../lights/lights-format.js";
import {
  DONATION_PROVIDER_WORDS,
  LOCAL_APP_NAMES,
  recapLength,
  REWARD_LIMITS,
  longDate,
  wallTime,
  weekdayName,
  type AlertsList,
  type CommandsList,
  type DiscordState,
  type DonationsState,
  type HaState,
  type HueState,
  type HealthCheckReport,
  type HealthReport,
  type AlertLookState,
  type LookListState,
  type MusicSource,
  type ObsSourceCheck,
  type ObsWindowState,
  type PlexState,
  type ReadAloudState,
  type Recap,
  type RecapEntry,
  type RemoteApiState,
  type RewardsPage,
  type ScheduleState,
  type ShowsState,
  type TwitchAuthState,
  type ChatFiltersState,
  type BackupsState,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { UpdateSnapshot } from "../../bridge/api.js";
import { healthFix, type HealthFix } from "../app-pages/app-pages-format.js";
import { homeLine, SCHEDULED_BACKUPS_HASH } from "../app-pages/scheduled-backups-format.js";
import { obsAttention } from "../connections/connections-format.js";
import { devicesByForm } from "../decks/decks-format.js";
import { recapDay } from "../recaps/recaps-format.js";
import { clockWords } from "../schedule/schedule-format.js";
import type { WarningLook } from "../status/stream-warnings.js";
import { TAKING_TURNS } from "./studio-routes.js";
import { dateLocale } from "../language.js";

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number): string => n.toLocaleString("en-GB");
/** "one", "two" … "ten", then figures. */
export const inWords = (n: number): string => NUMBER_WORDS[n] ?? count(n);
const plural = (n: number, one: string, many = `${one}s`): string => (n === 0 ? `no ${many}` : `${count(n)} ${n === 1 ? one : many}`);
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
/** "a, b and c". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

// ---------------------------------------------------------------- greeting

/** "Good evening, comedymonkey": morning until noon, afternoon until six, evening after. No name: "Good evening". */
export function greeting(name: string | null, now: Date): string {
  const hour = now.getHours();
  const part = hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  return name ? `Good ${part}, ${name}` : `Good ${part}`;
}

/** What is not set up yet that a stream needs (decision 62, UX-006): Twitch, OBS, both or neither. */
export interface NotSetUp {
  twitch: boolean;
  obs: boolean;
}

/** A piece of the summary line: words, or a link to the page that sets something up. */
export type SummaryPart = string | { label: string; href: string };

/**
 * The line under the greeting, from what Needs attention holds. Only problems count; news (an update) does not.
 * While Twitch or OBS was never set up it never says "ready" (UX-006): it says what to set up, with links.
 */
export function summaryLine(
  items: readonly Pick<AttentionItem, "tone">[],
  connected: boolean,
  notSetUp: NotSetUp = { twitch: false, obs: false },
): SummaryPart[] {
  if (!connected) return ["ShowSteward's background service isn't answering, so nothing can be checked. It keeps trying."];
  const bad = items.filter((i) => i.tone === "bad").length;
  const warn = items.filter((i) => i.tone === "warn").length;
  if (bad > 0) {
    const n = bad + warn;
    return [`${sentence(inWords(n))} ${n === 1 ? "thing needs" : "things need"} a look before your next stream.`];
  }
  const twitch = { label: "Sign in to Twitch", href: "#twitch" };
  const obs = { label: notSetUp.twitch ? "connect OBS" : "Connect OBS", href: "#obs" };
  if (notSetUp.twitch && notSetUp.obs) return [twitch, " and ", obs, " to get ready for your first stream."];
  if (notSetUp.twitch) return [twitch, " to get ready for your first stream."];
  if (notSetUp.obs) return [obs, " to get ready for your first stream."];
  if (warn > 0) return [`Everything is ready for your next stream. ${sentence(inWords(warn))} small ${warn === 1 ? "thing" : "things"} could do with a look.`];
  return ["Everything is ready for your next stream."];
}

/** Twitch and OBS never set up, from the same health checks Diagnostics shows as "Not set up" (lesson 103). */
export function notSetUpFrom(health: HealthReport | null): NotSetUp {
  const off = (name: string): boolean => health?.checks.some((c) => c.name === name && c.state === "off" && (c.off ?? "not-set-up") === "not-set-up") === true;
  return { twitch: off("twitch"), obs: off("OBS") };
}

// ---------------------------------------------------------------- Needs attention

/** What an item's button does: open a page here, run S-23's own fix, open the dashboard (where the warning's own buttons are), or What's new. */
export type AttentionAction =
  | { kind: "page"; label: "Show me" | "Sign in again"; href: string }
  | { kind: "fix"; label: "Fix" | "See why"; check: string; fix: HealthFix }
  | { kind: "dashboard"; label: "Open dashboard" }
  | { kind: "whats-new"; label: "What's new" };

export interface AttentionItem {
  key: string;
  tone: "bad" | "warn" | "info";
  icon: IconName;
  title: string;
  text: string;
  action: AttentionAction;
}

/** Each health check's page and icon, as Diagnostics groups them; anything not named opens Diagnostics. */
const CHECK_PAGES: Readonly<Record<string, { href: string; icon: IconName; label: string }>> = {
  twitch: { href: "#twitch", icon: "tv", label: "Twitch" },
  "live events": { href: "#twitch", icon: "tv", label: "Live events from Twitch" },
  chat: { href: "#twitch", icon: "chat", label: "Chat" },
  "alerts from Twitch": { href: "#twitch", icon: "bell", label: "Alerts from Twitch" },
  stream: { href: "#twitch", icon: "tv", label: "Your stream" },
  OBS: { href: "#obs", icon: "obs", label: "OBS" },
  "overlay in OBS": { href: "#obs", icon: "layers", label: "The overlay in OBS" },
  overlay: { href: "#overlay-layout", icon: "layers", label: "The overlay" },
  "overlay layout": { href: "#overlay-layout", icon: "layers", label: "The overlay layout" },
  music: { href: "#music/routing", icon: "music", label: "Music" },
  "music library": { href: "#music/sources", icon: "music", label: "The music library" },
  Plex: { href: "#music/plex", icon: "disc", label: "Plex" },
  "read aloud": { href: "#read-aloud", icon: "mic", label: "Read aloud" },
  "remote controls": { href: "#decks", icon: "grid", label: "Decks and remote controls" },
  assistants: { href: "#assistants", icon: "sparkle", label: "AI assistants" },
  "alert queue": { href: TAKING_TURNS, icon: "list", label: "The alert queue" },
  commands: { href: "#commands", icon: "command", label: "Commands" },
  rules: { href: "#automation", icon: "zap", label: "Your rules" },
  counters: { href: "#counters", icon: "hash", label: "Counters" },
  "kept sign-ins": { href: "#diagnostics", icon: "lock", label: "Your sign-ins aren't being kept" },
  [LOOKS_CHECK]: { href: THEMES_ROUTE, icon: "sliders", label: "Your widgets' HTML" },
  "Ko-fi relay": { href: "#integrations/kofi", icon: "dollar", label: "Ko-fi" },
  ...Object.fromEntries(Object.values(DONATION_PROVIDER_WORDS).map((name) => [name, { href: "#integrations", icon: "dollar", label: name }])),
};
const checkPage = (name: string): { href: string; icon: IconName; label: string } =>
  Object.hasOwn(CHECK_PAGES, name) ? CHECK_PAGES[name]! : { href: "#diagnostics", icon: "cpu", label: sentence(name) };

export interface AttentionFacts {
  health: HealthReport | null;
  obs: ObsWindowState | null;
  auth: TwitchAuthState | null;
  sources: ObsSourceCheck | null;
  /** The stream warnings showing now (D-18's strip, D-45's own, and the music source), as the dashboard draws them. */
  warnings: readonly WarningLook[];
  music: readonly MusicSource[] | null;
  plex: PlexState | null;
  /** For the donation services Fix buttons (healthFix); absent where not followed. */
  donations?: DonationsState | null;
  /** For the alert whose HTML failed (healthFix). */
  alertLooks?: AlertLookState | null;
  /** For the widget whose HTML failed (healthFix). */
  looks?: LookListState | null;
  updates: UpdateSnapshot | null;
  /** Decision 67: scheduled backups. Shown only once the Core says they need attention (two missed, or too long without one). */
  backups?: BackupsState | null;
  /** For "none made since Saturday"; the clock when absent. */
  now?: number;
}

const quote = (name: string): string => `"${name}"`;
/** A folder's own name from its path: "Lo-fi" for D:\Music\Lo-fi. */
const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Needs attention, most urgent first: problems, then what could do with a look, then news. */
export function attentionItems(facts: AttentionFacts): AttentionItem[] {
  const items: AttentionItem[] = [];
  /** Health checks an item below already says, in its own words. */
  const covered = new Set<string>();

  // A Twitch sign-in that ended: the same Fix as D-04 and Diagnostics.
  const auth = facts.auth;
  if (auth?.available) {
    for (const slot of ["broadcaster", "bot"] as const) {
      const one = auth[slot];
      if (one.status !== "needs-sign-in") continue;
      covered.add("twitch");
      const bot = slot === "bot";
      items.push({
        key: `sign-in-${slot}`,
        tone: "bad",
        icon: "tv",
        title: bot ? "Your bot account was signed out of Twitch" : "You were signed out of Twitch",
        text:
          one.reason ??
          (bot ? "Chat replies come from your own account until it is signed in again." : "Alerts, chat and commands stop until you sign in again."),
        action: {
          kind: "fix",
          label: "Fix",
          check: "twitch",
          fix: { kind: "twitch-sign-in", slot, says: bot ? "Sign in to your bot account again" : "Sign in to Twitch again" },
        },
      });
    }
  }

  // ShowSteward's sources in OBS (S-05): the count beside OBS in the sidebar, in words.
  const sources = facts.sources;
  if (sources && obsAttention(sources) > 0 && sources.overlay) {
    const name = quote(sources.overlay.name);
    if (sources.overlay.status !== "ok") covered.add("overlay in OBS");
    if (sources.overlay.status !== "ok")
      items.push({
        key: "obs-overlay",
        tone: "warn",
        icon: "layers",
        title: sources.overlay.status === "missing" ? `${name} isn't in OBS` : `${name} needs repairing in OBS`,
        text: sources.overlay.message ?? "Alerts and widgets won't show on stream until it is put right.",
        action: { kind: "page", label: "Show me", href: "#obs" },
      });
    if (sources.missing.length > 0)
      items.push({
        key: "obs-missing",
        tone: "warn",
        icon: "layers",
        title:
          sources.missing.length === 1
            ? `${name} isn't in your ${sources.missing[0]!.sceneName} scene`
            : `${name} isn't in ${inWords(sources.missing.length)} of your scenes`,
        text: `Alerts and widgets won't show on stream while ${sources.missing.length === 1 ? "that scene is" : "those scenes are"} showing.`,
        action: { kind: "page", label: "Show me", href: "#obs" },
      });
  }

  // While OBS is connected its health check only repeats the stream warnings, which say it better.
  if (facts.obs?.status === "connected") covered.add("OBS");
  // Stream warnings, while they are showing: their own buttons are on the dashboard's strip.
  for (const look of facts.warnings)
    items.push({
      key: `warning-${look.code}`,
      tone: look.tone,
      icon: look.icon,
      title: look.title,
      text: look.text,
      action: { kind: "dashboard", label: "Open dashboard" },
    });

  // Music that can't be reached.
  for (const source of facts.music ?? []) {
    if (source.status.state !== "unreachable" || source.provider === "web") continue;
    covered.add("music library");
    items.push({
      key: `music-${source.id}`,
      tone: "warn",
      icon: "disc",
      title:
        source.provider === "plex" ? `Plex library ${quote(source.name)} can't be reached` : `Music folder ${quote(folderName(source.name))} can't be reached`,
      text: `${source.status.why} Your other music still plays.`,
      action: { kind: "page", label: "Show me", href: "#music/sources" },
    });
  }
  const plex = facts.plex;
  if (plex?.account.status === "needs-sign-in") {
    covered.add("Plex");
    items.push({
      key: "plex-sign-in",
      tone: "warn",
      icon: "disc",
      title: "You were signed out of Plex",
      text: `${plex.account.reason} Plex tracks are skipped until you sign in again.`,
      action: { kind: "page", label: "Sign in again", href: "#music/plex" },
    });
  } else if (plex?.server?.connection === "offline") {
    covered.add("Plex");
    items.push({
      key: "plex-offline",
      tone: "warn",
      icon: "disc",
      title: `Plex server ${quote(plex.server.name)} is offline`,
      text: "Your local music still plays. Plex tracks are skipped until the server is back.",
      action: { kind: "page", label: "Show me", href: "#music/plex" },
    });
  }

  // Scheduled backups (decision 67): Diagnostics' row is amber after one miss, but Home waits for the Core's "attention"
  // (two missed in a row, or no good backup for twice the schedule's gap), so the health row itself never shows here.
  covered.add("whole copies to a folder");
  const backupsLine = facts.backups ? homeLine(facts.backups, facts.now ?? Date.now()) : null;
  if (backupsLine)
    items.push({
      key: "scheduled-backups",
      tone: "warn",
      icon: "save",
      title: "Backups aren't being made",
      text: backupsLine,
      action: { kind: "page", label: "Show me", href: SCHEDULED_BACKUPS_HASH },
    });

  // The rest of the health checks, as Diagnostics has them, with its Fix where there is one. What is not set up is no
  // problem (Diagnostics' grey "Not set up"), except Twitch and OBS, which a stream needs: info rows (UX-006).
  for (const check of facts.health?.checks ?? []) {
    if (check.state === "ok" || covered.has(check.name)) continue;
    if (check.state === "off") continue;
    items.push(checkItem(check, facts));
  }
  const notSetUp = notSetUpFrom(facts.health);
  if (notSetUp.twitch && !covered.has("twitch"))
    items.push({
      key: "set-up-twitch",
      tone: "info",
      icon: "tv",
      title: "Twitch isn't set up yet",
      text: "Sign in so chat, alerts and commands can work.",
      action: { kind: "page", label: "Show me", href: "#twitch" },
    });
  if (notSetUp.obs)
    items.push({
      key: "set-up-obs",
      tone: "info",
      icon: "obs",
      title: "OBS isn't set up yet",
      text: "Connect OBS so alerts and your overlay reach the stream.",
      action: { kind: "page", label: "Show me", href: "#obs" },
    });

  // News: an update that is ready.
  const update = facts.updates?.state;
  if (update?.kind === "ready")
    items.push({
      key: "update",
      tone: "info",
      icon: "download",
      title: "An update is ready",
      text: facts.updates?.deferred
        ? `Version ${update.version} installs next time you close ShowSteward. Nothing to do.`
        : `Version ${update.version} is ready. Restart from Update ready in the dashboard, or it installs next time you close ShowSteward.`,
      action: { kind: "whats-new", label: "What's new" },
    });

  // An unsigned copy: it only says so.
  if (update?.kind === "out")
    items.push({
      key: "update",
      tone: "info",
      icon: "download",
      title: `Version ${update.version} is out`,
      text: "This is a test copy that isn't signed, so it never installs an update by itself. Install the new version by hand.",
      action: { kind: "whats-new", label: "What's new" },
    });

  const order = { bad: 0, warn: 1, info: 2 } as const;
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => order[a.item.tone] - order[b.item.tone] || a.i - b.i)
    .map(({ item }) => item);
}

function checkItem(check: HealthCheckReport, facts: AttentionFacts): AttentionItem {
  const page = checkPage(check.name);
  const fix = healthFix(check, facts.obs, facts.auth, {
    donations: facts.donations ?? null,
    plex: facts.plex,
    looks: facts.looks ?? null,
    alertLooks: facts.alertLooks ?? null,
  });
  return {
    key: `check-${check.name}`,
    tone: check.state === "failed" ? "bad" : "warn",
    icon: page.icon,
    title: page.label,
    text: check.reason,
    action: fix
      ? { kind: "fix", label: check.name === LOOKS_CHECK ? "See why" : "Fix", check: check.name, fix }
      : { kind: "page", label: "Show me", href: page.href },
  };
}

// ---------------------------------------------------------------- the top row

/**
 * "Friday 18 December · 3 h 12 min · 14 new followers, 9 subs, 2 raids". Subs and raids come from the recap
 * itself once it has been read; until then they are left out.
 */
export function recapCardLine(
  entry: Pick<RecapEntry, "startedAt" | "minutes" | "followers">,
  recap: Pick<Recap, "subs" | "moments"> | null,
  now: number,
): string {
  const counts = [plural(entry.followers, "new follower")];
  if (recap) {
    counts.push(plural(recap.subs, "sub"));
    counts.push(plural(recap.moments.filter((m) => m.kind === "raid").length, "raid"));
  }
  return [recapDay(entry.startedAt, now), recapLength(entry.minutes), counts.join(", ")].join(" · ");
}

export interface NextStreamCard {
  title: string;
  /** "Building the nether hub · Minecraft · from your Twitch schedule"; null when there is none. */
  line: string | null;
  /** "Running order: Minecraft night, 6 parts"; null when there are no running orders. */
  show: { line: string; href: string } | null;
  /** No stream to show: Add one opens the schedule, or Twitch when it can't be read. */
  empty: { label: string; href: string } | null;
}

/** "Monday 19:00" within a week, "today 19:00", or "Wednesday 6 January, 19:00" further off; in the schedule's own zone. */
export function nextStreamWhen(startsAt: number, now: number, zone: string): string {
  const at = wallTime(startsAt, zone);
  const today = wallTime(now, zone);
  const days = Math.round((Date.parse(`${at.date}T00:00:00Z`) - Date.parse(`${today.date}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return `today ${clockWords(at.time)}`;
  if (days === 1) return `tomorrow ${clockWords(at.time)}`;
  if (days > 1 && days < 7) return `${weekdayName(at.weekday)} ${clockWords(at.time)}`;
  return `${longDate(at.date)}, ${clockWords(at.time)}`;
}

/** The next stream from the Twitch schedule (decision record 56), and the running order that goes with it (55). */
export function nextStreamCard(schedule: ScheduleState | null, shows: ShowsState | null, now: number): NextStreamCard {
  const runningOrder = (id: string | null): NextStreamCard["show"] => {
    const entry = shows?.shows.find((e) => e.show.id === (id ?? shows.picked));
    if (!entry) return null;
    return { line: `Running order: ${entry.show.name}, ${plural(entry.show.parts.length, "part")}`, href: `#running-order/${entry.show.id}` };
  };
  if (!schedule || schedule.status === "reading") return { title: "Reading your Twitch schedule…", line: null, show: null, empty: null };
  if (schedule.status === "signed-out")
    return { title: "No Twitch channel is signed in", line: "Sign in to see your schedule here.", show: null, empty: { label: "Twitch", href: "#twitch" } };
  if (schedule.holiday?.now) {
    return {
      title: `On holiday until ${longDate(schedule.holiday.until)}`,
      line: "From your Twitch schedule",
      show: null,
      empty: { label: "Schedule", href: "#schedule" },
    };
  }
  const next = schedule.next;
  if (!next) {
    const line = schedule.status === "failed" && schedule.problem ? schedule.problem : null;
    return { title: "No stream on your Twitch schedule", line, show: runningOrder(null), empty: { label: "Add one", href: "#schedule" } };
  }
  const line = [next.title.trim(), next.category?.name, "from your Twitch schedule"].filter(Boolean).join(" · ");
  return { title: sentence(nextStreamWhen(next.startsAt, now, schedule.zone)), line, show: runningOrder(next.show), empty: null };
}

/**
 * "Last stream: Tuesday, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used." The newest recap; null when
 * there is none. A count the recap doesn't have (kept before they were counted) is left out, never said as 0.
 */
export function lastStreamLine(recaps: readonly RecapEntry[], now: number): string | null {
  const last = recaps[0];
  if (!last) return null;
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(last.startedAt).setHours(0, 0, 0, 0)) / 86_400_000);
  const day =
    days === 0
      ? "today"
      : days === 1
        ? "yesterday"
        : days < 7
          ? new Date(last.startedAt).toLocaleDateString(dateLocale(), { weekday: "long" })
          : recapDay(last.startedAt, now);
  const plays = [
    last.alerts === null || last.alerts === undefined ? null : `${plural(last.alerts, "alert")} played`,
    last.commands === null || last.commands === undefined ? null : `${plural(last.commands, "command")} used`,
  ].filter((part): part is string => part !== null);
  const counted = plays.length > 0 ? ` ${plays.join(", ")}.` : "";
  return `Last stream: ${day}, ${recapLength(last.minutes)}, ${plural(last.followers, "new follower")}.${counted}`;
}

// ---------------------------------------------------------------- What's set up

export type SetUpTone = "good" | "warn" | "bad" | "neutral";

/** The word beside each dot, so the colour is never all there is. */
export const SET_UP_WORDS: Readonly<Record<SetUpTone, string>> = { good: "Working", warn: "Needs a look", bad: "Not working", neutral: "Not set up" };

export interface SetUpRow {
  key: SetUpKey;
  title: string;
  icon: IconName;
  tone: SetUpTone;
  /** The line under the title; null while the Core hasn't said. */
  text: string | null;
  href: string;
  /** The word on the right, when the row's page has its own for it (Discord's chip, UX-147); else SET_UP_WORDS's. */
  word?: string;
}

/** What's set up, folded (decision 99): its one line, the rows it opens, and whether it starts open. */
export interface SetUpSummary {
  tone: SetUpTone;
  line: string;
  /** Twitch and OBS, which a stream needs, and everything else that was set up; what never was is left out. */
  rows: SetUpRow[];
  /** Rows with something wrong: they show folded too. */
  wrong: SetUpRow[];
  /** While Twitch or OBS isn't connected. */
  startsOpen: boolean;
}

/** `connected`: Twitch is signed in and OBS answers; null while the Core hasn't said. */
export function setUpSummary(rows: readonly SetUpRow[], connected: boolean | null): SetUpSummary {
  // A grey row with a word of its own was set up: Discord with every post off, a bridge being looked for.
  const setUp = rows.filter((row) => row.text !== null && (row.tone !== "neutral" || row.word !== undefined));
  const wrong = setUp.filter((row) => row.tone === "warn" || row.tone === "bad");
  const shown = rows.filter((row) => setUp.includes(row) || ((row.key === "twitch" || row.key === "obs") && row.text !== null));
  const things = `${count(setUp.length)} ${setUp.length === 1 ? "thing" : "things"} set up`;
  const line =
    shown.length === 0
      ? "Looking at what's set up…"
      : setUp.length === 0
        ? "Nothing set up yet"
        : wrong.length === 0
          ? `${things}, ${setUp.length === 1 ? "working" : "all working"}`
          : `${things}, ${inWords(wrong.length)} ${wrong.length === 1 ? "needs" : "need"} a look`;
  return {
    tone: wrong.some((row) => row.tone === "bad") ? "bad" : wrong.length > 0 ? "warn" : setUp.length > 0 ? "good" : "neutral",
    line,
    rows: shown,
    wrong,
    startsOpen: connected === false,
  };
}

export const SET_UP_KEYS = [
  "twitch",
  "obs",
  "alerts",
  "commands",
  "rewards",
  "music",
  "donations",
  "read-aloud",
  "chat-filters",
  "discord",
  "hue",
  "home-assistant",
  "decks",
] as const;
export type SetUpKey = (typeof SET_UP_KEYS)[number];

const SET_UP_PAGES: Readonly<Record<SetUpKey, { title: string; icon: IconName; href: string }>> = {
  twitch: { title: "Twitch", icon: "tv", href: "#twitch" },
  obs: { title: "OBS", icon: "obs", href: "#obs" },
  alerts: { title: "Alerts", icon: "bell", href: "#alerts" },
  commands: { title: "Commands", icon: "command", href: "#commands" },
  rewards: { title: "Channel rewards", icon: "award", href: "#rewards" },
  music: { title: "Music", icon: "music", href: "#music/sources" },
  donations: { title: "Donations", icon: "dollar", href: "#integrations" },
  "read-aloud": { title: "Read aloud", icon: "mic", href: "#read-aloud" },
  "chat-filters": { title: "Chat filters", icon: "shield", href: "#chat-filters" },
  discord: { title: "Discord", icon: "send", href: "#integrations/discord" },
  // Decision record 63 (S-01, drawn 2026-12-22): the lights in your home.
  hue: { title: "Philips Hue lights", icon: "bulb", href: HUE_ROUTE },
  "home-assistant": { title: "Home Assistant", icon: "home", href: HA_ROUTE },
  decks: { title: "Decks", icon: "grid", href: "#decks" },
};

export interface SetUpFacts {
  auth: TwitchAuthState | null;
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  alerts: { list: AlertsList } | null;
  commands: Pick<CommandsList, "commands" | "timedMessages"> | null;
  rewards: RewardsPage | null;
  music: readonly MusicSource[] | null;
  donations: DonationsState | null;
  readAloud: ReadAloudState | null;
  chatFilters: ChatFiltersState | null;
  discord: DiscordState | null;
  hue: HueState | null;
  homeAssistant: HaState | null;
  remote: RemoteApiState | null;
}

type Look = { tone: SetUpTone; text: string | null; word?: string };
const waiting: Look = { tone: "neutral", text: null };

const BROADCASTER_WORDS = { affiliate: "Affiliate", partner: "Partner" } as const;

function twitchLook(auth: TwitchAuthState | null): Look {
  if (!auth) return waiting;
  if (!auth.available) return { tone: "neutral", text: auth.unavailableReason ?? "Twitch can't be used in this copy of ShowSteward" };
  const one = auth.broadcaster;
  const name = one.account?.displayName;
  switch (one.status) {
    case "signed-in": {
      const kind = one.broadcasterType ? BROADCASTER_WORDS[one.broadcasterType] : null;
      return { tone: "good", text: [`Signed in as ${name ?? "your channel"}`, kind].filter(Boolean).join(" · ") };
    }
    case "needs-sign-in":
      return { tone: "bad", text: name ? `${name} was signed out: sign in again` : "Signed out: sign in again" };
    case "awaiting-approval":
      return { tone: "warn", text: "Waiting for you to approve the sign-in on Twitch" };
    case "signed-out":
      return { tone: "neutral", text: "Not signed in" };
  }
}

function obsLook(obs: ObsWindowState | null, sources: ObsSourceCheck | null): Look {
  if (!obs) return waiting;
  if (!obs.available) return { tone: "neutral", text: "OBS can't be used in this copy of ShowSteward" };
  if (obs.status !== "connected") {
    if (obs.status === "off") return { tone: "neutral", text: "Not connected" };
    return { tone: "warn", text: obs.problem ? `Not connected: ${obs.problem.message}` : "Connecting…" };
  }
  const connected = obs.version ? `Connected to OBS ${obs.version.obs}` : "Connected";
  const attention = obsAttention(sources);
  if (attention === 0) return { tone: "good", text: connected };
  return { tone: "warn", text: `${connected} · ${inWords(attention)} ${attention === 1 ? "thing needs" : "things need"} a look` };
}

function alertsLook(alerts: SetUpFacts["alerts"]): Look {
  if (!alerts) return waiting;
  const { list } = alerts;
  const on = `${count(list.enabledCount)} of ${count(list.alerts.length)} switched on`;
  return { tone: list.enabledCount > 0 ? "good" : "neutral", text: on };
}

function commandsLook(commands: SetUpFacts["commands"]): Look {
  if (!commands) return waiting;
  const text = `${plural(commands.commands.length, "command")} · ${plural(commands.timedMessages.length, "timer")}`;
  return { tone: commands.commands.length + commands.timedMessages.length > 0 ? "good" : "neutral", text };
}

function rewardsLook(page: RewardsPage | null): Look {
  if (!page) return waiting;
  switch (page.status) {
    case "ready": {
      const mine = page.rewards.filter((r) => r.madeHere).length;
      return {
        tone: page.rewards.length > 0 ? "good" : "neutral",
        text: `${count(page.rewards.length)} of ${REWARD_LIMITS.maxRewards} used · ${count(mine)} made in ShowSteward`,
      };
    }
    case "not-affiliate":
      return { tone: "neutral", text: "Channel points come when Twitch makes you an Affiliate" };
    case "not-signed-in":
      return { tone: "neutral", text: "Sign in to Twitch to see them" };
    case "unavailable":
      return { tone: "warn", text: page.message ?? "Twitch didn't answer" };
  }
}

function musicLook(sources: readonly MusicSource[] | null): Look {
  if (!sources) return waiting;
  const music = sources.filter((s) => s.provider !== "web");
  if (music.length === 0) return { tone: "neutral", text: "No music added yet" };
  const tracks = music.reduce((sum, s) => sum + s.tracks, 0);
  const folders = music.filter((s) => s.provider === "local").length;
  const from = [folders > 0 ? plural(folders, "folder") : null, music.some((s) => s.provider === "plex") ? "Plex" : null].filter(
    (w): w is string => w !== null,
  );
  const waits = music.filter((s) => s.held).length;
  const away = music.filter((s) => s.status.state === "unreachable").length - waits;
  const text = `${plural(tracks, "track")} from ${listWords(from)}${waits > 0 ? ` · ${waits === 1 ? "1 folder waits" : `${waits} folders wait`} for you` : ""}`;
  if (waits > 0 && away === 0) return { tone: "warn", text };
  return away > 0 ? { tone: "warn", text: `${text} · ${inWords(away)} can't be reached` } : { tone: "good", text };
}

function donationsLook(state: DonationsState | null): Look {
  if (!state) return waiting;
  const name = (provider: keyof typeof DONATION_PROVIDER_WORDS): string => DONATION_PROVIDER_WORDS[provider];
  const needs = state.services.filter((s) => s.status === "needs-you" || s.status === "trouble");
  if (needs.length > 0) return { tone: "warn", text: `${listWords(needs.map((s) => name(s.provider)))} ${needs.length === 1 ? "needs" : "need"} a look` };
  const on = state.services.filter((s) => s.status === "on");
  if (on.length === 0) return { tone: "neutral", text: "None connected" };
  return { tone: "good", text: `${listWords(on.map((s) => name(s.provider)))} connected` };
}

/** "!tts", "the Cheer alert", "the rule "Big donation"". */
function useWords(use: ReadAloudState["uses"][number]): string {
  if (use.kind === "command") return use.name;
  if (use.kind === "alert") return /alert$/i.test(use.name) ? `the ${use.name}` : `the ${use.name} alert`;
  return `the rule ${quote(use.name)}`;
}

function readAloudLook(state: ReadAloudState | null): Look {
  if (!state) return waiting;
  const voice = state.usualVoice;
  if (!voice) return { tone: state.looking ? "neutral" : "warn", text: state.looking ? "Looking for voices…" : "No voice can read yet" };
  const seen = new Set<string>();
  const uses = state.uses.filter((u) => !seen.has(`${u.kind}:${u.ruleId}`) && seen.add(`${u.kind}:${u.ruleId}`));
  // Windows' own voice is there from the start: until something is read out, it was never set up.
  if (uses.length === 0) return { tone: "neutral", text: `${voice.name} · nothing uses it yet` };
  const named = uses.slice(0, 2).map(useWords);
  const more = uses.length - named.length;
  return {
    tone: voice.available ? "good" : "warn",
    text: `${voice.name} · used by ${more > 0 ? `${named.join(", ")} and ${count(more)} more` : listWords(named)}`,
  };
}

const FILTER_WORDS = { links: "links", swearing: "swearing", capitals: "capitals", emotes: "emote spam" } as const;

function chatFiltersLook(state: ChatFiltersState | null): Look {
  if (!state) return waiting;
  const on = (Object.keys(FILTER_WORDS) as (keyof typeof FILTER_WORDS)[]).filter((k) => state.settings[k].on).map((k) => FILTER_WORDS[k]);
  const family = `Family friendly ${state.family.on ? "on" : "off"}`;
  const text = on.length > 0 ? `${family} · ${listWords(on)} filtered` : `${family} · no filters on`;
  if (state.needs && (on.length > 0 || state.family.on)) return { tone: "warn", text: `${family} · Twitch hasn't allowed ShowSteward to remove messages yet` };
  return { tone: on.length > 0 || state.family.on ? "good" : "neutral", text };
}

const POST_WORDS = { live: "going live", recap: "recaps", schedule: "schedule changes", clip: "clips" } as const;

function discordLook(state: DiscordState | null): Look {
  if (!state) return waiting;
  if (!state.hook) return { tone: "neutral", text: "Not connected" };
  const word = discordChip(state)?.text;
  if (state.failed) return { tone: "warn", text: `A post didn't reach Discord: ${state.failed.reason}`, word };
  const posts = (Object.keys(POST_WORDS) as (keyof typeof POST_WORDS)[]).filter((p) => state.posts[p].on).map((p) => POST_WORDS[p]);
  if (posts.length === 0) return { tone: "neutral", text: `Connected as ${quote(state.hook.name)}`, word };
  return { tone: "good", text: `${sentence(listWords(posts))} posted as ${quote(state.hook.name)}`, word };
}

/**
 * Philips Hue lights and Home Assistant (decision record 63): the line and chip of their cards on Integrations, so the
 * two never disagree. Working only when it answers; a service that needs the streamer is amber (lesson 74).
 */
function lightsLook(state: { available: boolean } | null, chip: { tone: "good" | "warn" | "neutral"; text: string } | null, line: string, app: string): Look {
  if (!state) return waiting;
  if (!chip) return { tone: "neutral", text: state.available ? "Not connected" : `${app} can't be used in this copy of ShowSteward` };
  if (chip.text === "Checking") return { tone: "neutral", text: "Checking…", word: chip.text };
  return { tone: chip.tone === "good" ? "good" : "warn", text: line, word: chip.text };
}

function decksLook(state: RemoteApiState | null): Look {
  if (!state) return waiting;
  const apps = state.localApps.filter((a) => a.connected).map((a) => LOCAL_APP_NAMES[a.id]);
  const devices = devicesByForm(state.clients, inWords);
  const parts = [...apps, ...devices];
  if (parts.length === 0) return { tone: "neutral", text: "No deck connected or paired" };
  return { tone: state.problem ? "warn" : "good", text: state.problem ?? `${sentence(listWords(parts))}${devices.length > 0 ? " paired" : ""}` };
}

/**
 * Which Needs attention items each What's set up row is about (UX-034): a row with a problem says "See Needs
 * attention" in place of the same sentence again. Only when such an item is there to see.
 */
const ROW_ITEMS: Readonly<Partial<Record<SetUpKey, (key: string) => boolean>>> = {
  twitch: (k) => k.startsWith("sign-in-") || ["check-twitch", "check-live events", "check-chat", "check-alerts from Twitch", "check-stream"].includes(k),
  obs: (k) => k.startsWith("obs-") || k === "check-OBS" || k === "check-overlay in OBS",
  music: (k) =>
    k.startsWith("music-") ||
    k.startsWith("plex-") ||
    ["warning-music-missing", "warning-music-taken-out", "warning-music-new-scene", "check-music", "check-music library", "check-Plex"].includes(k),
  donations: (k) => k === "check-Ko-fi relay" || Object.values(DONATION_PROVIDER_WORDS).some((name) => k === `check-${name}`),
  "read-aloud": (k) => k === "check-read aloud",
  decks: (k) => k === "check-remote controls",
  commands: (k) => k === "check-commands",
};

/** True when the row's problem is said in Needs attention, so the row points there instead of saying it again. */
export function seeAbove(row: Pick<SetUpRow, "key" | "tone">, items: readonly Pick<AttentionItem, "key">[]): boolean {
  if (row.tone !== "warn" && row.tone !== "bad") return false;
  const about = ROW_ITEMS[row.key];
  return about !== undefined && items.some((i) => about(i.key));
}

/** S-01's What's set up, in the drawing's order. */
export function setUpRows(facts: SetUpFacts): SetUpRow[] {
  const looks: Record<SetUpKey, Look> = {
    twitch: twitchLook(facts.auth),
    obs: obsLook(facts.obs, facts.sources),
    alerts: alertsLook(facts.alerts),
    commands: commandsLook(facts.commands),
    rewards: rewardsLook(facts.rewards),
    music: musicLook(facts.music),
    donations: donationsLook(facts.donations),
    "read-aloud": readAloudLook(facts.readAloud),
    "chat-filters": chatFiltersLook(facts.chatFilters),
    discord: discordLook(facts.discord),
    hue: lightsLook(facts.hue, facts.hue && hueChip(facts.hue), facts.hue ? hueCardLine(facts.hue, null) : "", "Philips Hue lights"),
    "home-assistant": lightsLook(
      facts.homeAssistant,
      facts.homeAssistant && haChip(facts.homeAssistant),
      facts.homeAssistant ? haCardLine(facts.homeAssistant, null) : "",
      "Home Assistant",
    ),
    decks: decksLook(facts.remote),
  };
  return SET_UP_KEYS.map((key) => ({ key, ...SET_UP_PAGES[key], ...looks[key] }));
}
