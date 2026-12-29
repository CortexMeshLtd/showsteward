/**
 * Wording and grouping for the main window's shared states (D-04, D-21, X-06, X-09, X-11). Pure,
 * so it is tested alone.
 */
import {
  DONATION_PROVIDER_WORDS,
  LOCAL_APP_NAMES,
  type DonationService,
  type DonationsState,
  type HealthCheckReport,
  type HealthReport,
  type AlertLookState,
  type LookListState,
  type MusicRouting,
  type ObsWindowState,
  type PlexState,
  type RemoteApiState,
  type StartupReport,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { donationFix, donationOfCheck, healthFix, plexFix, type HealthFix } from "../app-pages/app-pages-format.js";
import { agoWords } from "../donations/donations-format.js";
import { weekdayDate } from "../language.js";
import { lookNews } from "../alert-looks/alert-look-routes.js";
import { LOOKS_CHECK } from "../overlays/look-routes.js";

// ---------- D-04 status pop-over ----------

export interface ConnectionRow {
  /** "twitch", "obs", "overlays", "donation-kofi" (one for each donation service set up), "plex", "decks", "look-..." (a widget whose HTML failed) or "app". */
  key: string;
  title: string;
  /** "neutral": not set up, switched off, or OBS closed while offline (decision 62): grey, no fault. */
  tone: "good" | "neutral" | "warn" | "bad";
  text: string;
  /** The Fix button: the first check in the row that has one (S-23's own Fix actions). */
  fix: { check: string; what: HealthFix } | null;
  /** The button's own words, where "Fix" isn't what it does. */
  button?: string;
}

/** Which health checks each row covers; anything not named falls under "ShowSteward". */
const GROUPS: readonly { key: "twitch" | "obs" | "overlays"; title: string; checks: readonly string[] }[] = [
  { key: "twitch", title: "Twitch", checks: ["twitch", "live events", "chat", "alerts from Twitch", "stream"] },
  { key: "obs", title: "OBS", checks: ["OBS", "overlay in OBS"] },
  { key: "overlays", title: "Overlays", checks: ["overlay", "overlay layout"] },
];

const RANK = { ok: 0, off: 1, degraded: 2, failed: 3 } as const;
const TONE = { ok: "good", off: "neutral", degraded: "warn", failed: "bad" } as const;

function worst(checks: readonly HealthCheckReport[]): HealthCheckReport | null {
  let found: HealthCheckReport | null = null;
  for (const check of checks) if (!found || RANK[check.state] > RANK[found.state]) found = check;
  return found;
}

/** The services with rows of their own in D-04, from their own state: each is left out of ShowSteward's row once known. */
export interface ServiceFacts {
  donations?: DonationsState | null;
  plex?: PlexState | null;
  remote?: RemoteApiState | null;
  looks?: LookListState | null;
  alertLooks?: AlertLookState | null;
  now?: number;
}

/**
 * D-04's rows: Twitch, OBS, Overlays, each donation service set up, Plex and Decks when there are any, and ShowSteward
 * itself, each with its worst check (or its own state) and a Fix where S-23 has one.
 * `music`: "ShowSteward Music" in OBS, for OBS's line ("33.0.3 · overlay and music sources connected").
 */
export function connectionRows(
  report: HealthReport,
  obs: ObsWindowState | null,
  auth: TwitchAuthState | null,
  music: MusicRouting["source"] | null = null,
  services: ServiceFacts = {},
): ConnectionRow[] {
  const named = new Set(GROUPS.flatMap((g) => g.checks));
  // A service with its own row is not news in ShowSteward's.
  const ownRow = (name: string): boolean =>
    (donationOfCheck(name) !== null && Boolean(services.donations)) ||
    (name === "Plex" && Boolean(services.plex)) ||
    (name === "remote controls" && Boolean(services.remote)) ||
    (name === LOOKS_CHECK && lookNews(services.looks ?? null, services.alertLooks ?? null).length > 0);
  const groups = [
    ...GROUPS.map((g) => ({ ...g, list: report.checks.filter((c) => g.checks.includes(c.name)) })),
    { key: "app" as const, title: "ShowSteward", checks: [], list: report.checks.filter((c) => !named.has(c.name) && !ownRow(c.name)) },
  ];
  const rows: ConnectionRow[] = [];
  const fixMore = {
    donations: services.donations ?? null,
    plex: services.plex ?? null,
    looks: services.looks ?? null,
    alertLooks: services.alertLooks ?? null,
  };
  for (const group of groups) {
    if (group.key === "app") rows.push(...serviceRows(services));
    if (group.list.length === 0) continue;
    // ShowSteward's own row is about faults: an optional part not set up (Ko-fi, Plex) is no news there.
    const list = group.key === "app" ? group.list.map((c) => (c.state === "off" ? { ...c, state: "ok" as const } : c)) : group.list;
    const bad = worst(list)!;
    let fix: ConnectionRow["fix"] = null;
    for (const check of [...group.list].sort((a, b) => RANK[b.state] - RANK[a.state])) {
      const what = healthFix(check, obs, auth, fixMore);
      if (what) {
        fix = { check: check.name, what };
        break;
      }
    }
    rows.push({
      key: group.key,
      title: group.title,
      tone: TONE[bad.state],
      text: bad.state === "ok" ? goodLine(group.key, obs, auth, { overlay: group.list.some((c) => c.name === "overlay in OBS"), music }) : bad.reason,
      fix,
    });
  }
  return rows;
}

/**
 * D-04's own rows for the donation services set up, Plex once a server is chosen, Decks once something is paired, and
 * each widget and alert whose own look failed (S-O39, S-O71).
 */
export function serviceRows({ donations, plex, remote, looks, alertLooks, now = Date.now() }: ServiceFacts): ConnectionRow[] {
  const rows: ConnectionRow[] = lookNews(looks ?? null, alertLooks ?? null).map(({ key, title, text, route }) => ({
    key,
    title,
    tone: "warn",
    text,
    fix: { check: key, what: { kind: "open-studio", route, says: "See why" } },
    button: "See why",
  }));
  for (const service of donations?.services ?? []) {
    if (service.status === "off") continue;
    const fix = donationFix(service);
    rows.push({
      key: `donation-${service.provider}`,
      title: DONATION_PROVIDER_WORDS[service.provider],
      tone: service.status === "on" ? "good" : service.status === "connecting" ? "neutral" : "warn",
      text: donationLine(service, now),
      fix: fix ? { check: `donation-${service.provider}`, what: fix } : null,
    });
  }
  const server = plex?.server;
  if (plex && (server || plex.account.status === "needs-sign-in")) {
    const fix = plexFix(plex);
    const account = plex.account;
    const signedOut = account.status === "needs-sign-in";
    rows.push({
      key: "plex",
      title: "Plex",
      tone: signedOut || server?.connection === "offline" ? "warn" : server?.connection === "connected" ? "good" : "neutral",
      text:
        account.status === "needs-sign-in"
          ? account.reason
          : server?.connection === "offline"
            ? `"${server.name}" is offline. Its tracks are skipped until it's back.`
            : server?.connection === "connected"
              ? `Connected to "${server.name}"`
              : `Connecting to "${server?.name ?? "your server"}"`,
      fix: fix ? { check: "plex", what: fix } : null,
    });
  }
  if (remote) {
    const apps = remote.localApps.filter((a) => a.connected).map((a) => LOCAL_APP_NAMES[a.id]);
    const phones = remote.clients.filter((c) => c.kind === "device").length;
    const paired = phones > 0 ? `${phones} ${phones === 1 ? "phone" : "phones"} paired` : null;
    if (remote.problem)
      rows.push({
        key: "decks",
        title: "Decks",
        tone: "warn",
        text: remote.problem,
        fix: { check: "decks", what: { kind: "open-studio", route: "#decks", says: "Open Decks" } },
      });
    else if (apps.length > 0 || paired)
      rows.push({
        key: "decks",
        title: "Decks",
        tone: "good",
        text: apps.length > 0 && paired ? `${apps.join(" and ")}, and ${paired}` : apps.length > 0 ? `${apps.join(" and ")} connected` : paired!,
        fix: null,
      });
    else if (remote.localApps.length > 0)
      rows.push({
        key: "decks",
        title: "Decks",
        tone: "neutral",
        text: `${remote.localApps.map((a) => LOCAL_APP_NAMES[a.id]).join(" and ")} not connected now`,
        fix: null,
      });
  }
  return rows;
}

/** The first sentence of the Core's words: a row has one line, and the card or the page says the rest. */
const firstSentence = (text: string): string => /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;

/** "Listening · last donation 9 minutes ago"; the first of the Core's own words when something is wrong. */
function donationLine(service: DonationService, now: number): string {
  if (service.status === "on") return `Listening · ${service.last ? `last donation ${agoWords(service.last.at, now)}` : "no donations yet"}`;
  if (service.problem) return firstSentence(service.problem);
  return service.status === "connecting"
    ? "Not finished setting up"
    : service.status === "trouble"
      ? "Can't be reached just now. It keeps trying."
      : "Stopped until you put it right";
}

/** `sources`: the overlay check is among OBS's (and so good), and where the music source is. */
function goodLine(
  key: (typeof GROUPS)[number]["key"] | "app",
  obs: ObsWindowState | null,
  auth: TwitchAuthState | null,
  sources: { overlay: boolean; music: MusicRouting["source"] | null },
): string {
  switch (key) {
    case "twitch": {
      const name = auth?.broadcaster.status === "signed-in" ? auth.broadcaster.account?.displayName : undefined;
      return name ? `Signed in as ${name}` : "Working";
    }
    case "obs": {
      if (obs?.status !== "connected" || !obs.version) return "Working";
      const music = sources.music === "connected";
      const what =
        sources.overlay && music ? "overlay and music sources connected" : sources.overlay ? "overlay connected" : music ? "music source connected" : null;
      return what ? `${obs.version.obs} · ${what}` : `Connected · OBS ${obs.version.obs}`;
    }
    case "overlays":
      return "The overlay server is running";
    default:
      return "Everything else is working";
  }
}

// ---------- D-21 test menu ----------

/** D-21's list: what each test sends, and the toast it shows. "A sound" (D-54) plays the most played sound at once. */
export const TEST_SENDS = [
  { kind: "follow", label: "Follow", icon: "heart" },
  { kind: "sub", label: "Subscription", icon: "star" },
  { kind: "resub", label: "Resub", icon: "repeat" },
  { kind: "gift", label: "Gift subs", icon: "gift" },
  { kind: "cheer", label: "Cheer", icon: "zap" },
  { kind: "raid", label: "Raid", icon: "send" },
  { kind: "donation", label: "Donation", icon: "dollar" },
  { kind: "sound", label: "A sound", icon: "volume" },
  { kind: "chat", label: "Chat lines", icon: "chat" },
] as const;
export type TestSend = (typeof TEST_SENDS)[number]["kind"];

// ---------- X-06 settings that could not be read ----------

export interface StartupLook {
  /** Some part was put back from a backup: "Restore the last good backup" is the suggestion. */
  restored: boolean;
  /** The newest backup used, for "Restore the last good backup"'s line. */
  backupAt: number | null;
  /** "Alerts, commands, timers and rules and Taking turns". */
  parts: string;
  /** Parts with no good backup, started from the defaults. */
  resetParts: string;
  /** The mock-up's "Not affected" chips, each shown only when its files were read fine. */
  unaffected: string[];
  details: string;
}

/** What each "Not affected" chip depends on. */
const UNAFFECTED: readonly { label: string; areas: readonly string[] }[] = [
  { label: "Twitch sign-in", areas: ["twitch"] },
  { label: "Animations and sounds", areas: ["assets", "media-import"] },
];

const listOf = (words: readonly string[]): string => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

export function startupLook(report: StartupReport): StartupLook {
  const restored = report.areas.filter((a) => a.state === "restored");
  const reset = report.areas.filter((a) => a.state === "reset");
  const times = restored.map((a) => a.backupAt).filter((t): t is number => t !== null);
  return {
    restored: restored.length > 0,
    backupAt: times.length > 0 ? Math.min(...times) : null,
    parts: listOf(report.areas.map((a) => a.label)),
    resetParts: listOf(reset.map((a) => a.label)),
    unaffected: UNAFFECTED.filter((u) => !report.areas.some((a) => u.areas.includes(a.area))).map((u) => u.label),
    details: report.areas
      .map((a) => `${a.area}.json: ${a.reason}${a.keptAs ? ` · damaged copy saved as ${a.keptAs}` : " · the damaged copy could not be moved aside"}`)
      .join("\n"),
  };
}

/** The toast after Continue on X-06, from what the Core did: a backup chosen in the Studio meanwhile leaves nothing to start fresh. */
export function startupDone(choice: "keep" | "fresh", answer: StartupReport): string {
  if (answer.areas.length === 0) return "Nothing to change: those settings already came from the backup you chose";
  if (choice === "fresh") return "Those settings start fresh";
  return answer.areas.some((a) => a.state === "restored") ? "Your settings were put back from the backup" : "Carrying on with the settings as they are";
}

/** "Tuesday 15 December 2026, 23:12". */
export function backupWhen(at: number, clock: (ms: number) => string): string {
  const day = weekdayDate(at, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${day}, ${clock(at)}`;
}

// ---------- X-09 "What's new" after an update ----------

/** Whether the window last ran as an older version, in semantic-version order: 2.1.0 is newer than 2.1.0-beta.2, which is newer than 2.1.0-beta.1. */
export function isNewerVersion(current: string, last: string | null): boolean {
  if (!last || current === last) return false;
  const dash = (v: string): number => (v.includes("-") ? v.indexOf("-") : v.length);
  const parts = (v: string): number[] =>
    v
      .slice(0, dash(v))
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const pre = (v: string): string => v.slice(dash(v) + 1);
  const a = parts(current);
  const b = parts(last);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  // Same numbers: a release is newer than its pre-releases, and later pre-releases than earlier ones.
  const [p, q] = [pre(current), pre(last)];
  if (!p || !q) return !p && !!q;
  return p.localeCompare(q, "en", { numeric: true }) > 0;
}

// ---------- X-11 tips ----------

/** X-11's three tips, each pointing at one thing on the dashboard (a CSS selector). */
export const TIPS = [
  {
    target: "#top-pill",
    title: "This pill tells you everything is connected",
    text: "Green means Twitch, OBS and your overlays are all fine. If something drops, it changes colour; click it to see what and fix it.",
  },
  {
    target: "#activity-test-button",
    title: "Test sends a pretend alert",
    text: "See and hear a follow, sub or donation in OBS without going live. Nothing is sent to Twitch.",
  },
  {
    target: '#rail [aria-label^="Open Studio"]',
    title: "Studio has your settings and editors",
    text: "Alerts, commands, rules, animations and the rest are set up there. The dashboard is for while you're live.",
  },
] as const;
