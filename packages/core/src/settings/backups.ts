/**
 * Backup file naming and retention. Pure functions; the store does the file work.
 *
 * Backups live in `<root>/backups/` and are named
 *   `<area>.<stamp>.<reason>.json`        e.g. `app.20261217T101530123Z.rolling.json`
 *   `<area>.<stamp>-<n>.<reason>.json`    when two land in the same millisecond
 * where `<stamp>` is UTC `YYYYMMDDTHHMMSSmmmZ`, and `<reason>` is one of
 *   `rolling`              taken before a save, at most once an hour per area
 *   `pre-migration-v<N>`   the untouched version-N file, taken before migrating it
 *   `pre-import`           taken before a profile import replaces the area
 *   `pre-restore`          taken before a backup is restored over the area (X-14), so it can be undone
 *   `pre-switch`           taken before another profile's set-up takes the area's place (S-02 Profiles)
 *   `manual`               X-14 `Back up now`
 *   `latest`               what was saved last, for a damaged file: written again soon after a change, and one per area.
 *                          The others hold what was there before a change, so none of them has the newest work. It is
 *                          not one of the backups the streamer sees, and doesn't count as one below
 *
 * Retention (applied after every new backup of an area, all reasons alike): keep the
 * 10 newest, plus the newest backup of each of the 7 most recent days that have one.
 * Everything else for that area is deleted. So a burst of saves never pushes out last
 * week's copies, and a folder never holds more than 17 backups per area. An area with
 * `oneBackup` keeps the newest alone.
 *
 * Corrupt files moved aside sit in the root as `<area>.corrupt-<stamp>.json`; the 3
 * newest per area are kept.
 */
export const KEEP_RECENT = 10;
export const KEEP_DAYS = 7;
export const KEEP_CORRUPT = 3;
export const ROLLING_BACKUP_INTERVAL_MS = 60 * 60 * 1000;
export const LATEST = "latest";
/** How long after a change `latest` is written: many changes in a row are one write. */
export const LATEST_AFTER_MS = 30_000;
/** The same for the one backup of a list of people, which can be megabytes and changes all the time. */
export const LATEST_LIST_AFTER_MS = 10 * 60_000;

export interface BackupInfo {
  name: string;
  area: string;
  stamp: string;
  seq: number;
  reason: string;
  /** Milliseconds since the epoch, from the stamp. */
  time: number;
}

export function formatStamp(date: Date): string {
  return date.toISOString().replace(/[-:.]/g, ""); // 2026-12-17T10:15:30.123Z -> 20261217T101530123Z
}

function stampToTime(stamp: string): number {
  const iso = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z$/;
  return iso.test(stamp) ? Date.parse(stamp.replace(iso, "$1-$2-$3T$4:$5:$6.$7Z")) : Number.NaN;
}

export function backupName(area: string, stamp: string, reason: string, seq = 0): string {
  return `${area}.${stamp}${seq > 0 ? `-${seq}` : ""}.${reason}.json`;
}

const BACKUP = /^([a-z][a-z0-9-]*)\.(\d{8}T\d{9}Z)(?:-(\d+))?\.([a-z0-9-]+)\.json$/;

export function parseBackupName(name: string): BackupInfo | null {
  const m = BACKUP.exec(name);
  if (!m) return null;
  const time = stampToTime(m[2]!);
  if (Number.isNaN(time)) return null;
  return { name, area: m[1]!, stamp: m[2]!, seq: Number(m[3] ?? 0), reason: m[4]!, time };
}

/** The area's backups, newest first. */
export function backupsFor(area: string, names: readonly string[]): BackupInfo[] {
  return names
    .map(parseBackupName)
    .filter((b): b is BackupInfo => b !== null && b.area === area)
    .sort((a, b) => b.time - a.time || b.seq - a.seq);
}

/** Names to delete so the area keeps KEEP_RECENT newest plus one per day for KEEP_DAYS days. */
export function backupsToPrune(area: string, names: readonly string[]): string[] {
  const all = backupsFor(area, names).filter((b) => b.reason !== LATEST);
  const keep = new Set(all.slice(0, KEEP_RECENT).map((b) => b.name));
  const days = new Set<string>();
  for (const b of all) {
    const day = b.stamp.slice(0, 8);
    if (days.has(day)) continue;
    if (days.size >= KEEP_DAYS) break;
    days.add(day);
    keep.add(b.name);
  }
  return all.filter((b) => !keep.has(b.name)).map((b) => b.name);
}

export const corruptName = (area: string, stamp: string): string => `${area}.corrupt-${stamp}.json`;

/** Corrupt copies of the area to delete, keeping the newest. */
export function corruptToPrune(area: string, names: readonly string[], keep = KEEP_CORRUPT): string[] {
  const prefix = `${area}.corrupt-`;
  return names
    .filter((n) => n.startsWith(prefix) && n.endsWith(".json"))
    .sort()
    .reverse()
    .slice(keep);
}
