/** Wording for the Studio's App pages (S-02, S-23, S-24, S-25, X-14, X-15). Pure, so it is tested alone. */
import {
  DONATION_PROVIDER_WORDS,
  DONATION_PROVIDERS,
  RESTORABLE_AREAS,
  type BackupReason,
  type DonationProviderId,
  type DonationService,
  type DonationsState,
  type HealthCheckReport,
  type HealthOff,
  type HealthReport,
  type LogLine,
  type AlertLookState,
  type LookListState,
  type ObsWindowState,
  type PlexState,
  type ProfileEntry,
  type ProfileImportResult,
  type ProfilesResult,
  type ProfileStop,
  type RestoreChange,
  type SettingsBackup,
  type TwitchAuthState,
} from "@showsteward/protocol";
import type { AboutInfo } from "../../bridge/app-pages-api.js";
import type { ConnectionState } from "../../bridge/api.js";
import { timeOfDay } from "../clock.js";
import { CONNECTION_LOOK } from "../status/format.js";
import { serviceRoute } from "../donations/donations-format.js";
import { lookNews } from "../alert-looks/alert-look-routes.js";
import { LOOKS_CHECK, THEMES_ROUTE } from "../overlays/look-routes.js";
import { dateLocale, weekdayDate } from "../language.js";

/**
 * Decision 32's disclaimer, word for word (docs/v2/decisions/release.md). It appears here and on the
 * setup wizard's last step, and nowhere else: no other licence or rights notes about what a
 * streamer adds.
 */
export const RIGHTS_DISCLAIMER = {
  title: "What you put on stream is up to you.",
  text: "ShowSteward doesn't check the rights to the music, sounds, pictures, videos or fonts you add. Use things you made, or have permission to use on stream.",
} as const;

const DAY_MS = 24 * 60 * 60_000;
const time = (d: Date): string => timeOfDay(d);
const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** X-14's "Today, 19:02", "Yesterday, 23:40", "Tuesday 15 December, 23:12". */
export function whenWords(at: number, now: number): string {
  const d = new Date(at);
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(d)) / DAY_MS);
  if (days === 0) return `Today, ${time(d)}`;
  if (days === 1) return `Yesterday, ${time(d)}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `${weekdayDate(d, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })}, ${time(d)}`;
}

const REASON_WORDS: Readonly<Record<BackupReason, string>> = {
  rolling: "Taken before a change",
  "pre-import": "Taken before an import",
  "pre-restore": "Taken before a restore",
  "pre-migration": "Taken before an update",
  "pre-switch": "Taken before switching profile",
  manual: "Backed up by hand",
  other: "Taken automatically",
};
export const reasonWords = (reason: BackupReason): string => REASON_WORDS[reason];

/** One moment in X-14's list: the backups taken in the same minute (an import or "Back up now" backs up several parts at once). */
export interface BackupPoint {
  key: string;
  time: number;
  backups: SettingsBackup[];
  /** The reason shared by all, or "other" when they differ. */
  reason: BackupReason;
}

/** The order a point lists its parts in. */
const AREA_ORDER = Object.keys(RESTORABLE_AREAS);

export function backupPoints(backups: readonly SettingsBackup[]): BackupPoint[] {
  const points: BackupPoint[] = [];
  for (const backup of backups) {
    const minute = Math.floor(backup.time / 60_000);
    const point = points.find((p) => Math.floor(p.time / 60_000) === minute && !p.backups.some((b) => b.area === backup.area));
    if (point) {
      point.backups.push(backup);
      if (point.reason !== backup.reason) point.reason = "other";
    } else points.push({ key: backup.name, time: backup.time, backups: [backup], reason: backup.reason });
  }
  for (const point of points) point.backups.sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area));
  return points;
}

/** An import replaces some thirty parts: the line names this many things, and the list of parts to restore has them all. */
const LINE_ITEMS = 8;

/** X-14's line under a point: "15 alerts · 23 commands · 4 rules", with a part's name where there is nothing to count ("Updates"). */
export function pointLine(point: BackupPoint): string {
  const items = point.backups.flatMap((b) => (b.summary.length > 0 ? b.summary : [b.label]));
  const more = items.length - LINE_ITEMS;
  return more > 1 ? `${items.slice(0, LINE_ITEMS).join(" · ")} and ${more} more` : items.join(" · ");
}

/** "Only overlay layouts and alert sounds": a part's label inside a sentence, with names like OBS and ShowSteward left as they are. */
export const onlyWords = (label: string): string => `Only ${label.replace(/^[A-Z][a-z]*(?![\w])/, (word) => word.toLowerCase())}`;

/** The newest point that holds exactly what the settings hold now: X-14's "Current" chip. */
export function currentPoint(points: readonly BackupPoint[]): string | null {
  return points.find((p) => p.backups.every((b) => b.current))?.key ?? null;
}

export const CHANGE_CHIPS: Readonly<Record<RestoreChange["kind"], { text: string; tone: "bad" | "warn" | "good" | "info" | undefined }>> = {
  removed: { text: "Removed", tone: "bad" },
  back: { text: "Goes back", tone: "warn" },
  returns: { text: "Comes back", tone: "info" },
  kept: { text: "Kept", tone: "good" },
  same: { text: "No change", tone: undefined },
};

/** X-14's confirmation sentence. */
export function restoreSentence(changes: readonly RestoreChange[], restart: boolean): string {
  const count = (kind: RestoreChange["kind"]): number => changes.filter((c) => c.kind === kind).length;
  const parts: string[] = [];
  const n = (k: number, one: string, many: string): string => `${k === 1 ? "One" : k} ${k === 1 ? one : many}`;
  if (count("removed")) parts.push(`${n(count("removed"), "thing made since then is", "things made since then are")} removed`);
  if (count("returns")) parts.push(`${n(count("returns"), "thing deleted since then comes", "things deleted since then come")} back`);
  if (count("back")) parts.push(`${n(count("back"), "thing goes", "things go")} back to how ${count("back") === 1 ? "it was" : "they were"}`);
  const what = parts.length > 0 ? `${parts.join(", ").replace(/, ([^,]*)$/, " and $1")}. ` : "";
  return `${what}What you have now is backed up first, so you can come straight back.${restart ? " Some of it takes effect when ShowSteward next starts." : ""}`;
}

/** One check on S-23. `old`: what it found before the background service went away, which may have changed since. */
export interface ShownCheck {
  check: HealthCheckReport;
  old: boolean;
}

/** S-23's first check while the background service is gone: the service itself, which runs all the others. */
export function serviceGone(connection: ConnectionState | null): HealthCheckReport | null {
  if (connection === null || connection === "connected") return null;
  const look = CONNECTION_LOOK[connection];
  return { name: "background service", state: "failed", reason: `${look.title}. ${look.text}` };
}

/** S-23's list: the checks as last run, under the background service itself when it is gone. */
export function shownChecks(report: HealthReport | null, connection: ConnectionState | null): ShownCheck[] {
  const gone = serviceGone(connection);
  const checks = (report?.checks ?? []).map((check) => ({ check, old: gone !== null }));
  return gone ? [{ check: gone, old: false }, ...checks] : checks;
}

/** S-23's tiles: "Not set up" is counted apart from Passed (decision 62, UX-097). */
export function healthTotals(report: Pick<HealthReport, "checks">): { passed: number; notSetUp: number; warnings: number; problems: number } {
  return {
    passed: report.checks.filter((c) => c.state === "ok").length,
    notSetUp: report.checks.filter((c) => c.state === "off").length,
    warnings: report.checks.filter((c) => c.state === "degraded").length,
    problems: report.checks.filter((c) => c.state === "failed").length,
  };
}

/** S-23's order (UX-096): problems, then warnings, then what is not set up, then what passed. Stable within each. */
const ORDER: Readonly<Record<HealthCheckReport["state"], number>> = { failed: 0, degraded: 1, off: 2, ok: 3 };

export function orderedChecks<T extends { check: HealthCheckReport }>(shown: readonly T[]): T[] {
  return shown
    .map((c, i) => ({ c, i }))
    .sort((a, b) => ORDER[a.c.check.state] - ORDER[b.c.check.state] || a.i - b.i)
    .map(({ c }) => c);
}

/**
 * A check whose row offers Fix is a warning, whatever its own state says (UX-097: never Pass beside Fix). Used for the
 * overlay check, whose Fix comes from the layouts' state (X-20) rather than from the Core's check.
 */
export function withFix(check: HealthCheckReport, fixable: boolean): HealthCheckReport {
  return fixable && (check.state === "ok" || check.state === "off") ? { ...check, state: "degraded" } : check;
}

/** "Logs, Settings, Overlay and 10 more": the folded line of passed checks. */
export function passedNames(checks: readonly HealthCheckReport[], shown = 9): string {
  const names = checks.map(checkTitle);
  if (names.length <= shown) return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
  return `${names.slice(0, shown).join(", ")} and ${names.length - shown} more`;
}

/** The Core's name for the check of the overlay in the scene on air (core obs-sources/on-air.ts). */
export const OVERLAY_CHECK = "overlay in OBS";

/** "Live events" from "live events"; the checks keep the names the Core gives them. */
export const checkTitle = (check: HealthCheckReport): string => check.name.charAt(0).toUpperCase() + check.name.slice(1);

export const CHECK_LOOK: Readonly<
  Record<HealthCheckReport["state"], { chip: string; tone: "good" | "neutral" | "warn" | "bad"; icon: "check" | "minus" | "alert" }>
> = {
  ok: { chip: "Pass", tone: "good", icon: "check" },
  off: { chip: "Not set up", tone: "neutral", icon: "minus" },
  degraded: { chip: "Warning", tone: "warn", icon: "alert" },
  failed: { chip: "Problem", tone: "bad", icon: "alert" },
};

/** An "off" check's chip, said exactly: "Not set up", "Switched off", "Closed" (OBS) or "Not checked" (waiting on another). */
export const OFF_WORDS: Readonly<Record<HealthOff, string>> = {
  "not-set-up": "Not set up",
  "switched-off": "Switched off",
  closed: "Closed",
  waiting: "Not checked",
};

/** The chip on a check's row. */
export const checkChip = (check: HealthCheckReport): string => (check.state === "off" ? OFF_WORDS[check.off ?? "not-set-up"] : CHECK_LOOK[check.state].chip);

/** "All checks run again. 9 passed, 2 not set up, 2 warnings." */
export function checksToast(report: HealthReport): string {
  const { passed, notSetUp, warnings, problems } = healthTotals(report);
  const plural = (k: number, word: string): string => `${k} ${word}${k === 1 ? "" : "s"}`;
  return `All checks run again. ${passed} passed, ${notSetUp > 0 ? `${notSetUp} not set up, ` : ""}${plural(warnings, "warning")}${problems > 0 ? `, ${plural(problems, "problem")}` : ""}.`;
}

/** One line of the recent log as text: "20:43:11  alerts  played …". */
export function logText(line: LogLine): string {
  const at = new Date(line.time);
  const clock = Number.isNaN(at.getTime()) ? line.time : timeOfDay(at, true);
  return `${clock}  ${line.scope.replace(/^core\.?/, "") || "app"}  ${line.message}`;
}

/** S-24 "Copy version details". */
export function versionDetails(about: AboutInfo): string {
  return [
    `ShowSteward ${about.version}${about.installed ? "" : " (run from source)"}${about.builtAt ? `, built ${about.builtAt.slice(0, 10)}` : ""}`,
    `${about.system} ${about.arch}`,
    `Electron ${about.electron}, Chromium ${about.chrome}, Node ${about.node}`,
  ].join("\n");
}

/** S-02's first switch, by system. */
export const startupLabel = (system: string): { title: string; text: string } =>
  system === "macOS"
    ? { title: "Open at login", text: "ShowSteward opens quietly in the menu bar when you log in to your Mac." }
    : { title: "Start with Windows", text: "ShowSteward opens quietly in the tray when you sign in to Windows." };

/** X-15's licence filter. */
export const LICENCE_GROUPS = ["All", "MIT", "ISC", "Apache", "Other"] as const;
export type LicenceGroup = (typeof LICENCE_GROUPS)[number];

/** Which of X-15's filter buttons a stated licence falls under. */
export function licenceGroup(licence: string): Exclude<LicenceGroup, "All"> {
  const plain = licence.trim().replace(/^\((.*)\)$/, "$1");
  if (plain === "MIT") return "MIT";
  if (plain === "ISC") return "ISC";
  if (/^Apache(-2\.0)?$/i.test(plain)) return "Apache";
  return "Other";
}

/** X-15's search and filter: by name, what it is for, or licence. */
export function filterNotices<T extends { title: string; what: string; licence: string }>(items: readonly T[], search: string, group: LicenceGroup): T[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(
    (n) => (group === "All" || licenceGroup(n.licence) === group) && words.every((w) => `${n.title} ${n.what} ${n.licence}`.toLowerCase().includes(w)),
  );
}

/** S-24's version line: "Version 2.0.3 for Windows · built 9 December 2026". */
export function versionLine(about: AboutInfo): string {
  const built = about.builtAt ? new Date(about.builtAt) : null;
  const when =
    built && !Number.isNaN(built.getTime()) ? ` · built ${built.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" })}` : "";
  return `Version ${about.version} for ${about.system}${when}${about.installed ? "" : " · run from source"}`;
}

/** ShowSteward's own licence (decision 14), named on S-24 and X-15; the text itself is on showsteward.com/licence. */
export const OWN_LICENCE = {
  name: "PolyForm Strict 1.0.0",
  summary:
    "With extra permissions from Cortex Mesh Ltd: free to use, including on streams that earn money. You can read the code and change it for yourself. Please don't redistribute or rebrand it.",
} as const;

/** S-25's "Set-up imported" message. */
export function importedText(done: Omit<ProfileImportResult, "profile"> & { profile?: ProfileImportResult["profile"] }): string {
  const parts: string[] = [];
  // With a new profile the set-up went into it: only the shared parts it replaced are counted.
  if (done.imported.length > 0 || !done.profile)
    parts.push(`${done.imported.length} ${done.imported.length === 1 ? "part" : "parts"} of your settings replaced`);
  if (done.animations > 0) parts.push(`${done.animations} ${done.animations === 1 ? "animation" : "animations"} added`);
  if (done.files > 0) parts.push(`${done.files} ${done.files === 1 ? "file" : "files"} added`);
  const refused =
    done.filesRefused.length > 0
      ? `${done.filesRefused.length} ${done.filesRefused.length === 1 ? "file was" : "files were"} not taken: ${done.filesRefused.join("; ")}`
      : "";
  const skipped =
    done.skipped > 0 ? `${parts.length > 0 ? "; " : ""}${done.skipped} that can't be brought to this PC ${done.skipped === 1 ? "was" : "were"} left out` : "";
  const line = parts.length > 0 || skipped ? `${parts.join(", ")}${skipped}.` : "";
  const lead = done.profile ? "Switch to it in Backups and moving, Profiles, when you want to use it." : "";
  return [lead, line ? `${line.charAt(0).toUpperCase()}${line.slice(1)}` : "", refused].filter((s) => s !== "").join(" ");
}

/** S-25's question before an import: how many of the file's steps wait to be looked at. */
export const waitingWords = (steps: number): string =>
  steps === 1
    ? "1 of its steps does nothing until you have opened and checked it."
    : `${steps} of its steps do nothing until you have opened and checked them.`;

/** S-25's message after an import: "Imported as a new profile: Friday night", or "Set-up imported" without one. */
export const importedTitle = (done: { profile?: ProfileImportResult["profile"] }): string =>
  done.profile ? `Imported as a new profile: ${done.profile.name}` : "Set-up imported";

/** S-02's line under a profile: "In use · 14 commands, 9 alerts, Marquee overlay". */
export function profileLine(entry: Pick<ProfileEntry, "inUse" | "summary" | "readable">): string {
  if (!entry.readable) return "Its set-up can't be found, so it can't be used";
  const held = entry.summary.length > 0 ? entry.summary.join(", ") : "No alerts or commands yet";
  return entry.inUse ? `In use · ${held}` : held;
}

/** A name no profile has yet, as the Core picks one: "New profile", else "New profile 2" and so on. */
export function freeProfileName(names: readonly string[], base: string, longest = 40): string {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const tail = ` ${n}`;
    const name = `${base.slice(0, longest - tail.length).trim()}${tail}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** What S-23's Fix button does: one of the Core's own actions, never a guess. */
export type HealthFix =
  | { kind: "obs-retry"; says: string }
  | { kind: "twitch-sign-in"; slot: "broadcaster" | "bot"; says: string }
  | { kind: "add-overlay"; scene: { name: string; uuid: string }; says: string }
  /** OBS's own browser has stopped: obs.restart, once the streamer has said yes. */
  | { kind: "obs-restart"; says: string }
  /** A donation service that can't be reached, or asks to be connected again: donations.retry. */
  | { kind: "donation-retry"; provider: DonationProviderId; says: string }
  /** What only its own page can put right (a sign-in, a new link, a campaign): that page in the Studio. */
  | { kind: "open-studio"; route: string; says: string }
  /** The Plex server is offline: X-04's card on the dashboard, with Retry and Remove this server. */
  | { kind: "plex-card"; says: string };

/** The services that send to a link the streamer pasted into them: the health check that speaks for each is its relay's (core.ts). */
const LINKED: readonly DonationProviderId[] = ["kofi", "throne", "bmac"];
const DONATION_CHECKS: Readonly<Record<string, DonationProviderId>> = Object.fromEntries(
  DONATION_PROVIDERS.map((p) => [LINKED.includes(p) ? `${DONATION_PROVIDER_WORDS[p]} relay` : DONATION_PROVIDER_WORDS[p], p]),
);

/** The donation service a health check is about; null for the others. */
export const donationOfCheck = (name: string): DonationProviderId | null => (Object.hasOwn(DONATION_CHECKS, name) ? DONATION_CHECKS[name]! : null);

/** The Fix for a donation service that is not working: try it again where that can help, or open its page. Null while it works. */
export function donationFix(service: DonationService): HealthFix | null {
  const name = DONATION_PROVIDER_WORDS[service.provider];
  if (service.status === "trouble") return { kind: "donation-retry", provider: service.provider, says: `Try ${name} again` };
  if (service.status === "needs-you" && service.needs === "connect-again")
    return { kind: "donation-retry", provider: service.provider, says: `Connect ${name} again` };
  if (service.status === "needs-you" || service.status === "connecting")
    return { kind: "open-studio", route: serviceRoute(service.provider), says: `Open ${name}` };
  return null;
}

/** The Fix for Plex: the dashboard card while the server is offline, the sign-in page when Plex signed ShowSteward out. */
export function plexFix(plex: PlexState): HealthFix | null {
  if (plex.account.status === "needs-sign-in") return { kind: "open-studio", route: "#music/connect-plex", says: "Sign in to Plex again" };
  if (plex.server?.connection === "offline") return { kind: "plex-card", says: `See what to do while "${plex.server.name}" is offline` };
  return null;
}

/** OBS problems that connecting again can clear once the streamer has done what the reason says (or by itself). */
const OBS_RETRY_FIXES: ReadonlySet<string> = new Set(["server-off", "not-reachable", "port-in-use", "unexpected"]);

/**
 * S-23's Fix button for a check, or null where nothing ShowSteward can do would fix it:
 *   OBS     not connected, for a reason connecting again can clear: obs.retry
 *   twitch  a sign-in that ended on Twitch's side: twitch.signIn for that account
 *   a check the Core marks "add-overlay" (overlay in OBS) while OBS is connected: X-20's question for the scene on air
 *           with a source for each layout, else obs.ensureSources, as the OBS panel's "Add the overlay to this scene"
 *   a check the Core marks "restart-obs" (the same one), while OBS is connected: obs.restart, which asks first
 *   a donation service  donationFix, from `more.donations`; any other trouble opens its page
 *   Plex    plexFix, from `more.plex`
 *   remote controls     a listener that could not start: the Decks page
 *   widget HTML         a widget or an alert that went back to the built-in HTML (O-34, S-O71): its place in its theme, from
 *                       `more.looks` and `more.alertLooks`
 */
export function healthFix(
  check: HealthCheckReport,
  obs: Pick<ObsWindowState, "status" | "problem" | "currentScene"> | null,
  auth: TwitchAuthState | null,
  more: { donations?: DonationsState | null; plex?: PlexState | null; looks?: LookListState | null; alertLooks?: AlertLookState | null } = {},
): HealthFix | null {
  if (check.state === "ok" || check.state === "off") return null;
  const provider = donationOfCheck(check.name);
  if (provider) {
    const service = more.donations?.services.find((s) => s.provider === provider);
    if (!service) return null;
    return donationFix(service) ?? { kind: "open-studio", route: serviceRoute(provider), says: `Open ${DONATION_PROVIDER_WORDS[provider]}` };
  }
  if (check.name === "Plex") return more.plex ? plexFix(more.plex) : null;
  if (check.name === "remote controls") return { kind: "open-studio", route: "#decks", says: "Open Decks" };
  if (check.name === LOOKS_CHECK)
    return { kind: "open-studio", route: lookNews(more.looks ?? null, more.alertLooks ?? null)[0]?.route ?? THEMES_ROUTE, says: "See why" };
  if (check.fix === "add-overlay" && obs?.status === "connected" && obs.currentScene)
    return { kind: "add-overlay", scene: { name: obs.currentScene.name, uuid: obs.currentScene.uuid }, says: "Add the overlay to this scene" };
  if (check.fix === "restart-obs" && obs?.status === "connected") return { kind: "obs-restart", says: "Restart OBS" };
  if (check.name === "OBS" && obs && obs.status !== "connected" && obs.problem && OBS_RETRY_FIXES.has(obs.problem.code))
    return { kind: "obs-retry", says: "Connect to OBS again" };
  if (check.name === "twitch" && auth) {
    if (auth.broadcaster.status === "needs-sign-in") return { kind: "twitch-sign-in", slot: "broadcaster", says: "Sign in to Twitch again" };
    if (auth.bot.status === "needs-sign-in") return { kind: "twitch-sign-in", slot: "bot", says: "Sign in to your bot account again" };
  }
  return null;
}

/**
 * Asks for a profile switch until it is answered: each question goes to the streamer, and a yes asks again allowing
 * exactly what it named, as something else may have started while it was open. Null when they say no; there is no
 * other way out without an answer.
 */
export async function switchAnswer(
  ask: (allow: ProfileStop[]) => Promise<ProfilesResult>,
  confirm: (question: Extract<ProfilesResult, { outcome: "ask" }>) => Promise<boolean>,
): Promise<Exclude<ProfilesResult, { outcome: "ask" }> | null> {
  let result = await ask([]);
  while (result.outcome === "ask") {
    if (!(await confirm(result))) return null;
    result = await ask(result.stops);
  }
  return result;
}
