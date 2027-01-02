/**
 * The words of a whole restore (decision 67): X-21 in the Studio, W-28 in setup and X-22 "Back on air" on Home. Pure, so
 * they are tested alone. Every sentence says only what the Core sent (lesson 51).
 */
import {
  groupLayoutName,
  type BackupAfterRestore,
  type BackupFile,
  type BackupPreview,
  type BackupSignIn,
  type ObsSourceCheck,
  type OverlayFix,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { inObsLine, sourceProblems } from "../overlays/layout-obs-format.js";
import { ownScenes, sourceNameIn, type GroupLayoutsState } from "../overlays/layouts-format.js";
import { dayMonthWords, weekdayDayMonthWords } from "../language.js";

/** X-14 in the Studio: an automatic backup, opened from Backups and moving. */
export const RESTORE_HASH = "#import-export/backups";
/** X-21 in the Studio: opened from X-14's "Restore a whole backup". */
export const WHOLE_RESTORE_HASH = "#import-export/restore-whole";
/** W-28 in the setup wizard: opened from W-01's main choice and W-19's card. */
export const SETUP_RESTORE_HASH = "#setup/restore";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number): string => String(n).padStart(2, "0");
const parse = (iso: string): Date | null => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : at;
};

/** "22 December 2026, 23:14", in the computer's own time; "an unknown date" when it can't be read. */
export function backupDateWords(iso: string): string {
  const at = parse(iso);
  if (!at) return "an unknown date";
  return `${dayMonthWords(at.getDate(), MONTHS[at.getMonth()] ?? "", at.getFullYear())}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The list's line: "Today, 23:14", "Yesterday, 22:58", "Sunday 20 December, 22:58", or with the year when it isn't this one. */
export function backupListWhen(iso: string, now: number): string {
  const at = parse(iso);
  if (!at) return "An unknown date";
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date(now)) - day(at)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const year = at.getFullYear() === new Date(now).getFullYear() ? undefined : at.getFullYear();
  return `${weekdayDayMonthWords(DAYS[at.getDay()] ?? "", at.getDate(), MONTHS[at.getMonth()] ?? "", year)}, ${time}`;
}

/** "640 MB", "1.3 GB", "12 KB". */
export function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, "")} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A backup in the list: "640 MB · comedymonkey", and whether this copy made it. */
export function fileLine(file: Pick<BackupFile, "bytes" | "channel" | "ours">): string {
  return [sizeWords(file.bytes), file.channel || null, file.ours ? null : "not made by this copy"].filter(Boolean).join(" · ");
}

/** The one warning (the owner's words, 2026-12-22). */
export function warningWords(preview: Pick<BackupPreview, "madeAt" | "channel">): { title: string; text: string } {
  return {
    title: `This replaces everything in ShowSteward with this backup from ${backupDateWords(preview.madeAt)}${preview.channel ? ` (${preview.channel})` : ""}.`,
    text: "ShowSteward first saves a whole backup of what is here now, so you can undo it.",
  };
}

/** In place of the warning on a copy with nothing set up yet: there is nothing to replace, and no backup of it is taken. */
export const NOTHING_HERE = "Nothing is set up on this PC yet, so nothing here is replaced.";

/** "Made by ShowSteward 2.0.4 for comedymonkey, on another PC." */
export function madeByWords(preview: Pick<BackupPreview, "version" | "channel" | "otherPc">): string {
  return `Made by ShowSteward ${preview.version || "(version not known)"}${preview.channel ? ` for ${preview.channel}` : ""}${preview.otherPc ? ", on another PC" : ""}.`;
}

/** What comes back besides the settings: "212 of your files, 590 MB", "3 animations of your own". */
export function extrasWords(preview: Pick<BackupPreview, "files" | "filesBytes" | "animations">): string[] {
  return [
    preview.files > 0 ? `${preview.files} of your ${preview.files === 1 ? "file" : "files"}, ${sizeWords(preview.filesBytes)}` : null,
    preview.animations > 0 ? `${preview.animations} ${preview.animations === 1 ? "animation" : "animations"} of your own` : null,
  ].filter((w): w is string => w !== null);
}

/** "Found in OneDrive" (W-01, W-19, W-28): only a label, from the folder's name, never a reason to act. */
export function foundWhere(path: string): string {
  if (/[\\/]OneDrive[^\\/]*[\\/]/i.test(path)) return "OneDrive";
  if (/[\\/]Dropbox[^\\/]*[\\/]/i.test(path)) return "Dropbox";
  if (/[\\/](My Drive|Google Drive)[\\/]/i.test(path)) return "Google Drive";
  return "Documents";
}

/** The other channel's question, asked before the preview (X-21). */
export function otherChannelWords(preview: Pick<BackupPreview, "channel" | "otherChannel">): { title: string; body: string } | null {
  if (!preview.otherChannel || !preview.channel) return null;
  return {
    title: "This backup is from another channel",
    body: `It was made for ${preview.channel}, and you're signed in here as ${preview.otherChannel}. Restoring it replaces everything here with ${preview.channel}'s set-up.`,
  };
}

// ---------------------------------------------------------------- X-22 "Back on air"

export interface SignInLook {
  name: string;
  icon: IconName;
  /** Where its sign-in is: a Studio route. */
  route: string;
  /** Under the name: how it is signed in again. */
  how: string;
}

/** Every service a backup can name (a new one breaks the build, lesson 27). */
export const SIGN_IN_LOOK: Readonly<Record<BackupSignIn, SignInLook>> = {
  twitch: { name: "Twitch", icon: "tv", route: "#twitch", how: "Everything else needs this first: chat, alerts and events." },
  obs: { name: "OBS", icon: "obs", route: "#obs", how: "Type OBS's password again, if it has one." },
  plex: { name: "Plex", icon: "music", route: "#music/connect-plex", how: "Sign in on Plex's own page again." },
  kofi: { name: "Ko-fi", icon: "coin", route: "#integrations/kofi", how: "Make a new link and paste it into Ko-fi." },
  throne: { name: "Throne", icon: "gift", route: "#integrations/throne", how: "Make a new link and paste it into Throne." },
  bmac: { name: "Buy Me a Coffee", icon: "heart", route: "#integrations/bmac", how: "Make a new link and paste it into Buy Me a Coffee." },
  streamelements: { name: "StreamElements", icon: "plug", route: "#integrations/streamelements", how: "Paste your token again." },
  streamlabs: { name: "Streamlabs", icon: "plug", route: "#integrations/streamlabs", how: "Sign in on Streamlabs' own page again." },
  patreon: { name: "Patreon", icon: "heart", route: "#integrations/patreon", how: "Sign in on Patreon's own page again." },
  fourthwall: { name: "Fourthwall", icon: "gift", route: "#integrations/fourthwall", how: "Sign in on Fourthwall's own page again." },
  tiltify: { name: "Tiltify", icon: "heart", route: "#integrations/tiltify", how: "Sign in on Tiltify's own page again." },
  discord: { name: "Discord", icon: "send", route: "#integrations/discord", how: "Paste the webhook address again." },
  hue: { name: "Philips Hue", icon: "bulb", route: "#integrations/hue", how: "Press the button on the bridge again." },
  "home-assistant": { name: "Home Assistant", icon: "home", route: "#integrations/home-assistant", how: "Sign in with Home Assistant again." },
};

/** The sign-ins the walk-through asks for: OBS has its own step, so it is left out of the first. Twitch first. */
export function signInsToMake(restore: Pick<NonNullable<BackupAfterRestore["restore"]>, "signIns">): BackupSignIn[] {
  const list = restore.signIns.filter((s) => s !== "obs");
  return [...list.filter((s) => s === "twitch"), ...list.filter((s) => s !== "twitch")];
}

export const WALK_STEPS = ["sign-ins", "obs", "look"] as const;
export type WalkStep = (typeof WALK_STEPS)[number];

/**
 * A step is settled once it, or every sign-in in it, is ticked or left for later. `scheduleOff`: scheduled backups are off
 * on this copy (they never come back with a backup), a line of the last step besides the Core's own.
 */
export function stepSettled(restore: NonNullable<BackupAfterRestore["restore"]>, step: WalkStep, scheduleOff = false): boolean {
  const marked = (name: string): boolean => restore.done.includes(name) || restore.later.includes(name);
  if (step === "sign-ins") return marked("sign-ins") || signInsToMake(restore).every(marked);
  if (step === "look") return marked("look") || (restore.look.length === 0 && !scheduleOff);
  return marked(step);
}

/** The step to show first: the first not settled; null when every step is. */
export function firstOpenStep(restore: NonNullable<BackupAfterRestore["restore"]>, scheduleOff = false): WalkStep | null {
  return WALK_STEPS.find((s) => !stepSettled(restore, s, scheduleOff)) ?? null;
}

/** The headline: what was restored. */
export function restoredWords(restore: Pick<NonNullable<BackupAfterRestore["restore"]>, "madeAt" | "channel" | "otherPc" | "undo">): string {
  if (restore.undo) return "Everything is back as it was before the restore.";
  return `Restored the backup from ${backupDateWords(restore.madeAt)}${restore.channel ? ` (${restore.channel})` : ""}${restore.otherPc ? ", made on another PC" : ""}.`;
}

/**
 * Where a "what else needs a look" line is put right. The lines are the Core's own words (backups/restore.ts); this only
 * suggests a page from them (a loose match suggests, never acts: lesson 93). Null: no page to offer.
 */
export function lookPlace(line: string): { route: string; label: string; icon: IconName } | null {
  if (/^\d+ steps? that run/.test(line)) return { route: "#automation", label: "Show them", icon: "eye" };
  // Its rule is in a profile that isn't in use: Profiles switches to it first.
  if (/^Type the key .+ in the profile ".*"\. A backup/.test(line)) return { route: "#import-export", label: "Open", icon: "layers" };
  if (/^Type the key .+ again in the running order /.test(line)) return { route: "#running-order", label: "Open", icon: "list" };
  if (/^Type the key |^\d+ more with a web request/.test(line)) return { route: "#automation", label: "Open", icon: "zap" };
  if (/^Your own HTML for/.test(line)) return { route: "#overlay-themes", label: "Look", icon: "palette" };
  if (/^AI assistants/.test(line)) return { route: "#assistants", label: "Open", icon: "sparkle" };
  if (/^Decks and remote controls/.test(line)) return { route: "#decks", label: "Open", icon: "grid" };
  if (/music folders? (isn't|aren't) on this computer/.test(line)) return { route: "#music/sources", label: "Find it", icon: "music" };
  if (/^\d+ music folders? (is|are) on (another computer|a network)/.test(line)) return { route: "#music/sources", label: "Look", icon: "music" };
  return null;
}

// ---------------------------------------------------------------- X-22's OBS step

/** One line of the OBS step: a layout's overlay source (or, before the swap, the one shared source). */
export interface ObsWalkRow {
  key: string;
  name: string;
  /** true: there and showing; false: something to put back; null: not known, or nothing to say. */
  ok: boolean | null;
  text: string;
}

/** What Put back does, with what the app already has: X-20's fixes, S-O20's scenes for a layout, W-06's Add to OBS. */
export interface ObsPutBack {
  fixes: { layout: string; scene: { name: string; uuid: string } | null; fix: OverlayFix }[];
  /** A layout whose source is in none of its scenes on this PC: its scenes are given it again (overlayLayouts.setScenes). */
  rescene: { layout: string; scenes: { name: string; uuid: string | null }[] }[];
  /** Before the swap: scenes the one shared source was in that no longer show it (obs.ensureSources). */
  legacy: { sceneUuid: string }[];
}

export interface ObsWalk {
  rows: ObsWalkRow[];
  putBack: ObsPutBack;
  /** How many lines Put back puts right. */
  missing: number;
  /** Nothing in OBS shows ShowSteward's overlay, and nothing says where it was: scenes are chosen in Connections, OBS. */
  noScenes: boolean;
}

/**
 * The OBS step (X-22): each layout's source, from the same checks as S-O02's In OBS line and X-20 (one judge, lesson 103),
 * and what Put back would do. Only what the state shows: nothing while it is not known. `others`: the groups of layouts
 * not in use (decision 77). Layouts of two groups with the same address number have one source, so one line.
 */
export function obsWalk(state: GroupLayoutsState | null, check: ObsSourceCheck | null, others: readonly GroupLayoutsState[] = []): ObsWalk {
  const putBack: ObsPutBack = { fixes: [], rescene: [], legacy: [] };
  const rows: ObsWalkRow[] = [];
  if (state && state.perLayout) {
    const seen = new Set<number>();
    for (const { group, layout } of [state, ...others].flatMap((g) => g.layouts.map((l) => ({ group: g, layout: l })))) {
      const name = layout.obs?.source ?? sourceNameIn(group, layout.name);
      const own = ownScenes(group, layout.id).filter((s) => s.inObs);
      const absent = group.obsOpen && layout.obs !== null && (layout.obs.source === null || layout.obs.scenes.length === 0) && own.length > 0;
      const rescene = { layout: layout.id, scenes: own.map((s) => ({ name: s.name, uuid: s.uuid })) };
      if (seen.has(layout.number)) {
        // Each is given its scenes again: some may not be on this PC, and the two are to stay on the same ones.
        if (absent && putBack.rescene.length > 0) putBack.rescene.push(rescene);
        continue;
      }
      seen.add(layout.number);
      const problems = sourceProblems(group, layout.id);
      if (problems.length > 0) {
        rows.push({ key: layout.id, name, ok: false, text: problems.map((p) => p.chip).join(", ") });
        for (const p of problems) putBack.fixes.push({ layout: layout.id, scene: p.press.scene, fix: p.press.fix });
        continue;
      }
      if (absent) {
        const called = group.groupName === undefined ? layout.name : groupLayoutName(group.groupName, layout.name);
        const until = group.offStream ? `${called} can't show until it is there.` : `Alerts skip ${called} until it is there.`;
        rows.push({ key: layout.id, name, ok: false, text: `Not in OBS on this PC. ${until}` });
        putBack.rescene.push(rescene);
        continue;
      }
      const line = inObsLine(group, layout.id);
      if (line.status?.tone === "good")
        rows.push({ key: layout.id, name, ok: true, text: `${line.status.text}, ${group.offStream ? "ready for when it is used" : "and showing"}` });
      else if (own.length > 0 || line.note) rows.push({ key: layout.id, name, ok: null, text: line.note ?? line.status?.text ?? "Not on any scene yet" });
    }
  } else if (check?.connected && check.overlay) {
    const hidden = check.hidden ?? [];
    for (const s of check.missing) putBack.legacy.push({ sceneUuid: s.sceneUuid });
    const ok = check.overlay.status === "ok" && check.missing.length === 0 && hidden.length === 0 && check.inScenes.length > 0;
    const shown = check.inScenes.length === 1 ? check.inScenes[0]!.sceneName : `${check.inScenes.length} scenes`;
    rows.push({
      key: "shared",
      name: check.overlay.name,
      ok: ok ? true : check.missing.length > 0 || hidden.length > 0 ? false : null,
      text: ok
        ? `In ${shown}, and showing`
        : check.missing.length > 0
          ? `Not in ${check.missing.map((s) => s.sceneName).join(", ")} any more`
          : hidden.length > 0
            ? `Hidden in ${hidden.map((s) => s.sceneName).join(", ")}`
            : (check.overlay.message ?? "Not on any scene yet"),
    });
  }
  const missing = rows.filter((r) => r.ok === false).length;
  const noScenes = rows.every((r) => r.ok !== true) && putBack.fixes.length + putBack.rescene.length + putBack.legacy.length === 0;
  return { rows, putBack, missing, noScenes };
}
