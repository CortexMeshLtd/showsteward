/**
 * What the package screens show (mock-ups S-A13 Export and S-A14 Import), worked out from
 * `animationPackages.plan` and the open dialog's check. Also their routes and titles. Pure, so it is
 * tested alone.
 *
 * Routes (in Animation Studio's frame):
 *   #animations/export/<id>   S-A13, for one of the streamer's own animations
 *   #animations/import        S-A14, for the file last chosen with "Import"
 *   #animations/import/opened S-A14, for the file ShowSteward was opened with (double-clicked); the
 *                             screen takes it from the window process, then moves to #animations/import
 */
import {
  builtInFont,
  FALLBACK_FONT,
  PACKAGE_LICENCE_WORDS,
  type PackageIncoming,
  type PackageInspection,
  type PackagePlan,
  type PackagePlanMedia,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";

export type PackageRoute = { kind: "export"; id: string } | { kind: "import"; given?: true };

export function packageRoute(hash: string): PackageRoute | null {
  if (hash === "#animations/import") return { kind: "import" };
  if (hash === "#animations/import/opened") return { kind: "import", given: true };
  const match = /^#animations\/export\/([^/]+)$/.exec(hash);
  if (!match) return null;
  try {
    return { kind: "export", id: decodeURIComponent(match[1]!) };
  } catch {
    return null;
  }
}

/** The title bar: "Studio · Export", "Studio · Import". */
export function packageTitle(hash: string): string | null {
  const route = packageRoute(hash);
  return route ? (route.kind === "export" ? "Studio · Export" : "Studio · Import") : null;
}

export const exportRoute = (id: string): string => `#animations/export/${encodeURIComponent(id)}`;

const KB = 1024;
const MB = 1024 * 1024;

/** "9 KB", "134 KB", "3.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1000 * KB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / KB))} KB`;
}

/** "a", "a and b", "a, b and c". */
export function andList(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]!}`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

// ---------- S-A13 "What is included" ----------

/** Pictures, videos, sounds and fonts, as S-A13 and S-A14 count them (moving pictures are pictures). */
type Sort = "picture" | "video" | "sound" | "font";
const sortOf = (kind: PackagePlanMedia["kind"]): Sort => (kind === "sound" ? "sound" : kind === "video" ? "video" : kind === "font" ? "font" : "picture");
const SORT_ICON: Readonly<Record<Sort, IconName>> = { picture: "image", video: "video", sound: "volume", font: "type" };
const SORT_WORDS: Readonly<Record<Sort, [string, string]>> = {
  picture: ["picture", "pictures"],
  video: ["video", "videos"],
  sound: ["sound", "sounds"],
  font: ["font", "fonts"],
};
/** S-A13's list order. */
const ROW_ORDER: readonly Sort[] = ["picture", "video", "sound"];

/** S-A13: what people without a font see instead; the fallback font the player loads when its file ships. */
const fallbackWords = (): string => {
  const font = builtInFont(FALLBACK_FONT);
  return font?.asset ? font.family : "their computer's usual font";
};

export interface IncludedRow {
  key: string;
  icon: IconName;
  title: string;
  text: string;
  bytes: number;
  /** The files the row stands for; empty for rows that cannot be ticked. */
  refs: readonly string[];
  /** "fixed": always in (the animation); "choice": can be unticked; "out": cannot go in. */
  tick: "fixed" | "choice" | "out";
  sort: Sort | null;
}

/** "6 layers, timing, movement, text settings and sample values". */
export function animationParts(animation: PackagePlan["animation"]): string {
  const parts = [plural(animation.layers, "layer", "layers"), "timing", "movement"];
  if (animation.textLayers > 0) parts.push("text settings");
  if (animation.hasSamples) parts.push("sample values");
  return andList(parts);
}

/** S-A13's rows, in its order: the animation, its pictures, videos and sounds, then what is left out. */
export function includedRows(plan: PackagePlan): IncludedRow[] {
  const rows: IncludedRow[] = [
    {
      key: "animation",
      icon: "film",
      title: "The animation",
      text: animationParts(plan.animation),
      bytes: plan.animation.bytes,
      refs: [],
      tick: "fixed",
      sort: null,
    },
  ];
  // Pictures, then videos, then sounds; in each, the built-in ones together in one row, then each of the streamer's own.
  for (const sort of ROW_ORDER) {
    const items = plan.media.filter((m) => sortOf(m.kind) === sort);
    const builtIn = items.filter((m) => m.origin === "built-in");
    if (builtIn.length > 0) {
      const seeThrough = sort === "video" && builtIn.every((m) => m.alpha === true);
      rows.push({
        key: `built-in-${sort}`,
        icon: SORT_ICON[sort],
        title: builtIn.map((m) => m.name).join(", "),
        text: `Built-in ${seeThrough ? "see-through " : ""}${SORT_WORDS[sort][builtIn.length > 1 ? 1 : 0]}`,
        bytes: builtIn.reduce((sum, m) => sum + m.bytes, 0),
        refs: builtIn.map((m) => m.ref),
        tick: "choice",
        sort,
      });
    }
    for (const media of items.filter((m) => m.origin !== "built-in")) {
      rows.push({
        key: `mine-${media.ref}`,
        icon: SORT_ICON[sort],
        title: media.name,
        text: `Your ${sort === "video" && media.alpha === true ? "see-through video" : SORT_WORDS[sort][0]}`,
        bytes: media.bytes,
        refs: [media.ref],
        tick: "choice",
        sort,
      });
    }
  }
  // The fonts that can go in (S-A13 "Bungee"): built-in ones, then the streamer's own font files.
  for (const font of plan.fonts.filter((f) => f.packable)) {
    const builtIn = font.origin === "built-in";
    rows.push({
      key: `font-${font.origin}-${font.ref}`,
      icon: "type",
      title: builtIn ? font.family : font.name,
      text: builtIn ? "Built-in font" : "Your font",
      bytes: font.bytes,
      refs: [font.ref],
      tick: "choice",
      sort: "font",
    });
  }
  for (const ref of plan.missing) {
    rows.push({
      key: `missing-${ref}`,
      icon: "ban",
      title: "A file that is no longer in your media library",
      text: "The layers that used it are left out.",
      bytes: 0,
      refs: [],
      tick: "out",
      sort: null,
    });
  }
  // The fonts that cannot (S-A13 "Segoe UI"), with what people without them see.
  const instead = `people without it will see ${fallbackWords()} instead.`;
  for (const font of plan.fonts.filter((f) => !f.packable)) {
    const why =
      font.origin === "system"
        ? `A font from this computer. It cannot be packed in, so ${instead}`
        : font.origin === "built-in"
          ? `A built-in font whose file this copy of ShowSteward does not have, so it cannot be packed in; ${instead}`
          : `Your font file is no longer in your media library, so it cannot be packed in; ${instead}`;
    rows.push({ key: `font-${font.origin}-${font.ref}`, icon: "ban", title: font.family, text: why, bytes: 0, refs: [], tick: "out", sort: null });
  }
  return rows;
}

/** What "Export file" sends for what the streamer unticked: the files' refs and the fonts' refs apart. */
export function leftOut(rows: readonly IncludedRow[], leaveOut: ReadonlySet<string>): { leaveOut: string[]; leaveOutFonts: string[] } {
  const out = (fonts: boolean): string[] =>
    rows.filter((r) => r.tick === "choice" && (r.sort === "font") === fonts).flatMap((r) => r.refs.filter((ref) => leaveOut.has(ref)));
  return { leaveOut: out(false), leaveOutFonts: out(true) };
}

/** Whether a row goes in, given the files the streamer unticked. */
export const rowIncluded = (row: IncludedRow, leaveOut: ReadonlySet<string>): boolean =>
  row.tick === "fixed" || (row.tick === "choice" && row.refs.every((ref) => !leaveOut.has(ref)));

/** S-A13 "3.4 MB in total": what goes in. */
export function includedBytes(rows: readonly IncludedRow[], leaveOut: ReadonlySet<string>): number {
  return rows.reduce((sum, row) => (rowIncluded(row, leaveOut) ? sum + row.bytes : sum), 0);
}

// ---------- S-A14 ----------

/** S-A14's credit line under the name: the licence in quotes, or the sender's own words for "Something else". */
export function licenceLine(inspection: Pick<PackageInspection & { ok: true }, "licence" | "note">): string {
  if (inspection.licence === "other") return inspection.note ? `"${inspection.note}"` : "";
  return `"${PACKAGE_LICENCE_WORDS[inspection.licence]}"`;
}

/** How a {variable} reads in S-A14 "Uses the name, the raider count and a message." */
const VARIABLE_WORDS: Readonly<Record<string, string>> = {
  user: "the name",
  viewers: "the raider count",
  message: "a message",
  amount: "the amount",
  bits: "the bits",
  months: "the months",
  tier: "the tier",
  count: "the number of gifts",
  currency: "the currency",
  recipient: "who got the gift",
  reward: "the reward",
  input: "what the viewer typed",
  level: "the Hype Train level",
};

/** "Uses the name, the raider count and a message. 9 layers." */
export function usesLine(incoming: Pick<PackageIncoming, "variables" | "layers">): string {
  const words = incoming.variables.map((v) => VARIABLE_WORDS[v] ?? `{${v}}`);
  const layers = `${plural(incoming.layers, "layer", "layers")}.`;
  return words.length > 0 ? `Uses ${andList(words)}. ${layers}` : layers;
}

/** S-A14 "Sizes are sensible: 7 files, 5.3 MB once unpacked." */
export const sizesLine = (files: number, unpackedBytes: number): string =>
  `Sizes are sensible: ${plural(files, "file", "files")}, ${sizeText(unpackedBytes)} once unpacked.`;

/** S-A14 "Fonts included: 1 (Bangers)." */
export function fontsLine(fonts: readonly { family: string }[]): string {
  if (fonts.length === 0) return "Fonts included: none.";
  return `Fonts included: ${fonts.length} (${fonts.map((f) => f.family).join(", ")}).`;
}

/** How a streamer names a video's size: "1440p", "4K". */
const videoSize = (height: number): string => (height >= 4320 ? "8K" : height >= 2160 ? "4K" : `${height}p`);

/** S-A14's re-saving, as the inspection says it (absent from an older Core: not re-saved). */
export type ResaveStatus = { available: boolean; reason: string | null; drawings: number };
const NO_RESAVE: ResaveStatus = { available: false, reason: null, drawings: 0 };

/**
 * S-A14 "Every file is what it says it is. Each one was opened and re-saved by ShowSteward.",
 * said before adding, when it has not happened yet: it happens as the files are added. Drawings
 * (SVG) are text, so they are checked line by line instead. Without the converter, nothing is re-saved.
 */
export function resaveLine(resave: ResaveStatus | undefined, mediaFiles: number): { text: string; ok: boolean } {
  const r = resave ?? NO_RESAVE;
  const lead = "Every file is what it says it is.";
  if (mediaFiles === 0) return { text: lead, ok: true };
  if (!r.available)
    return { text: `${lead} ShowSteward's converter is missing from this copy, so the files are added as they are, without being re-saved.`, ok: false };
  if (r.drawings >= mediaFiles)
    return {
      text: `${lead} ${mediaFiles === 1 ? "It is a drawing (SVG), checked" : "They are drawings (SVG), each checked"} line by line by ShowSteward.`,
      ok: true,
    };
  if (r.drawings > 0)
    return { text: `${lead} Each one is opened and re-saved by ShowSteward as it is added, except drawings (SVG), which are checked line by line.`, ok: true };
  return { text: `${lead} Each one is opened and re-saved by ShowSteward as it is added.`, ok: true };
}

/** S-A14 "One video was 1440p. It was scaled to 1080p to keep OBS smooth.", said before adding; null when no video is larger than 1080p. */
export function largeVideosLine(videos: readonly { height: number }[], resave?: ResaveStatus): string | null {
  if (videos.length === 0) return null;
  const one = videos.length === 1;
  const what = one ? `One video is ${videoSize(videos[0]!.height)}.` : `${videos.length} videos are larger than 1080p.`;
  if (!(resave ?? NO_RESAVE).available)
    return `${what} ${one ? "It is" : "They are"} added as ${one ? "it is" : "they are"}, because ShowSteward cannot re-save files on this computer.`;
  return `${what} ${one ? "It" : "They"} will be scaled to 1080p to keep OBS smooth.`;
}

/** After adding: S-A14's two lines in the past tense, as they turned out ("Each one was opened and re-saved by ShowSteward."). */
export function addedLines(result: { resaved?: number | undefined; scaled?: number | undefined }, videos: readonly { height: number }[]): string | undefined {
  const lines: string[] = [];
  const resaved = result.resaved ?? 0;
  if (resaved > 0) lines.push(resaved === 1 ? "It was opened and re-saved by ShowSteward." : "Each one was opened and re-saved by ShowSteward.");
  const scaled = result.scaled ?? 0;
  if (scaled === 1 && videos.length === 1) lines.push(`One video was ${videoSize(videos[0]!.height)}. It was scaled to 1080p to keep OBS smooth.`);
  else if (scaled > 0) lines.push(`${plural(scaled, "video was", "videos were")} scaled to 1080p to keep OBS smooth.`);
  return lines.length > 0 ? lines.join(" ") : undefined;
}

/** S-A14 while adding: "Re-saving 2 of 6: raid-intro.webm · 62%. About 40 seconds left." */
export function importingLine(
  progress: { file: number; files: number; name: string; progress: number | null; secondsLeft: number | null; heldWhileLive?: boolean },
  resaving: boolean,
): string {
  if (progress.files === 0 || progress.file === 0) return "Adding it to your library.";
  if (progress.heldWhileLive)
    return `${progress.file} of ${progress.files}: ${progress.name} is a video. It will be converted when your stream ends, so the stream keeps all of the computer's power.`;
  const verb = resaving ? "Re-saving" : "Adding";
  const percent = progress.progress === null ? "" : ` · ${Math.round(progress.progress * 100)}%`;
  const left = progress.secondsLeft === null ? "" : ` ${timeLeft(progress.secondsLeft)}`;
  return `${verb} ${progress.file} of ${progress.files}: ${progress.name}${percent}.${left}`;
}

/** "About 40 seconds left." (as S-A04 says it). */
function timeLeft(seconds: number): string {
  if (seconds < 10) return "A few seconds left.";
  if (seconds < 55) return `About ${Math.round(seconds / 10) * 10} seconds left.`;
  if (seconds < 90) return "About a minute left.";
  return `About ${Math.round(seconds / 60)} minutes left.`;
}

/** The S-A14 tiles: "Animation 1", "Pictures 3", "Videos 1", "Sounds 2". */
export function countTiles(counts: { animations: number; pictures: number; videos: number; sounds: number }): { label: string; value: number }[] {
  return [
    { label: counts.animations === 1 ? "Animation" : "Animations", value: counts.animations },
    { label: "Pictures", value: counts.pictures },
    { label: "Videos", value: counts.videos },
    { label: "Sounds", value: counts.sounds },
  ];
}

/** The refused banner's words (S-A14): what the Core said, then what to do. */
export const refusedText = (reason: string): string =>
  `${reason} Nothing from it was copied to your computer. If a friend sent it, ask them to export it again from ShowSteward.`;
