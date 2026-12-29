/**
 * Words and sorting for the media library screens (mock-ups S-A03 Asset browser and S-A04 Asset
 * importer) and the asset picker. Pure, so it is tested alone.
 */
import { spell } from "@showsteward/ui";
import { animationRouteById } from "../animations/animation-routes.js";
import type { Asset, AssetFormat, AssetImportJob, AssetKind, AssetUse } from "@showsteward/protocol";

/** S-A03's kinds of file, each with a pill; "all" shows them one under the other. */
export type AssetKindTab = "img" | "vid" | "snd" | "fnt";
export type AssetTab = "all" | AssetKindTab;
export const ASSET_TABS: readonly { tab: AssetKindTab; label: string; kinds: readonly AssetKind[] }[] = [
  { tab: "img", label: "Pictures", kinds: ["image", "animated-image"] },
  { tab: "vid", label: "Videos", kinds: ["video"] },
  { tab: "snd", label: "Sounds", kinds: ["sound"] },
  { tab: "fnt", label: "Fonts", kinds: ["font"] },
];

/** S-A03 "Mine only" and "Built-in only"; "all" with neither pressed. */
export type OriginFilter = "all" | "built-in" | "mine";

export function filterAssets(assets: readonly Asset[], tab: AssetTab, origin: OriginFilter, search: string): Asset[] {
  const kinds = ASSET_TABS.flatMap((t) => (tab === "all" || t.tab === tab ? t.kinds : []));
  const words = search.trim().toLowerCase();
  return assets.filter((a) => kinds.includes(a.kind) && (origin === "all" || a.origin === origin) && (!words || a.name.toLowerCase().includes(words)));
}

const FORMAT_WORDS: Readonly<Record<AssetFormat, string>> = {
  png: "PNG",
  apng: "PNG, moving",
  jpeg: "JPG",
  webp: "WebP",
  gif: "GIF",
  svg: "SVG",
  webm: "WebM",
  mp4: "MP4",
  mp3: "MP3",
  ogg: "OGG",
  wav: "WAV",
  ttf: "TTF",
  otf: "OTF",
  woff2: "WOFF2",
};

/** "WebP"; "WebM, see-through" for a video with transparency (S-A03). */
export function formatWords(asset: Pick<Asset, "format" | "kind" | "alpha">): string {
  const base = FORMAT_WORDS[asset.format];
  return asset.kind === "video" && asset.alpha ? `${base}, see-through` : base;
}

/** "38 KB", "1.1 MB", "184 MB". */
export function bytesWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1000) return `${Math.max(1, Math.round(kb))} KB`;
  const mb = kb / 1024;
  if (mb < 10) return `${(Math.round(mb * 10) / 10).toFixed(1)} MB`;
  if (mb < 1000) return `${Math.round(mb)} MB`;
  return `${(Math.round((mb / 1024) * 10) / 10).toFixed(1)} GB`;
}

/** "2.4 s". */
export function lengthWords(ms: number | null): string | null {
  if (ms === null) return null;
  return `${(Math.round(ms / 100) / 10).toFixed(1)} s`;
}

const pixels = (a: Pick<Asset, "width" | "height">): string | null => (a.width && a.height ? `${a.width} × ${a.height}` : null);
const ORIGIN_WORDS = { "built-in": "Built-in", mine: "Mine" } as const;

/** S-A03's line under a card: "Built-in · WebP · 512 × 512 · 38 KB"; a sound: "Mine · WAV · 2.1 s · 370 KB". */
export function metaLine(asset: Asset): string {
  const size = asset.kind === "sound" ? lengthWords(asset.durationMs) : pixels(asset);
  return [ORIGIN_WORDS[asset.origin], formatWords(asset), size, bytesWords(asset.bytes)].filter(Boolean).join(" · ");
}

/** S-A03's line under a font: "Built-in · WOFF2 · 38 KB". */
export const fontLine = (font: Asset): string => [ORIGIN_WORDS[font.origin], formatWords(font), bytesWords(font.bytes)].join(" · ");
/** The text S-A03 shows each font in. */
export const FONT_SAMPLE = "mossy_owl just followed";

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * S-A03 "Used in 3 animations", from what uses it when that is known ("Used in 1 animation and 1
 * alert"), otherwise from the count alone ("Used in 2 places").
 */
export function usedWords(useCount: number, uses?: readonly AssetUse[]): string {
  if (useCount === 0 && (!uses || uses.length === 0)) return "Not used";
  if (!uses) return `Used in ${count(useCount, "place", "places")}`;
  const by = (where: AssetUse["where"]) => uses.filter((u) => u.where === where).length;
  const parts = [
    [by("animation"), "animation", "animations"],
    [by("alert"), "alert", "alerts"],
    [by("command"), "command", "commands"],
    [by("timer"), "timed message", "timed messages"],
    [by("reward"), "channel reward", "channel rewards"],
    [by("rule"), "rule", "rules"],
    [by("theme"), "overlay theme", "overlay themes"],
    [by("overlay"), "overlay widget", "overlay widgets"],
    [by("look"), "widget's or alert's HTML", "widgets' and alerts' HTML"],
    [by("show"), "running order", "running orders"],
    [by("sound"), "sound", "sounds"],
    [by("profile"), "profile not in use", "profiles not in use"],
  ] as const;
  const words = parts.filter(([n]) => n > 0).map(([n, one, many]) => count(n, one, many));
  if (words.length === 0) return "Not used";
  return `Used in ${words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`}`;
}

/** Where a use opens: each in its own editor, and timed messages, rewards and other rules in the rule editor (S-17). */
export function assetUseHref(use: AssetUse): string {
  switch (use.where) {
    case "animation":
      return animationRouteById(use.id);
    case "alert":
      return `#alerts/${encodeURIComponent(use.id)}`;
    case "command":
      return `#commands/${encodeURIComponent(use.id)}`;
    case "theme":
      return `#overlay-themes/${encodeURIComponent(use.id)}/files`;
    case "overlay":
      return `#overlay-layout/-/${encodeURIComponent(use.id)}`;
    case "look":
      // Decision 76: it is in one of the themes, which the use's name says.
      return "#overlay-themes";
    case "show":
      return `#running-order/${encodeURIComponent(use.id)}`;
    case "sound":
      return `#sounds/${encodeURIComponent(use.id)}`;
    case "profile":
      // Switch to it there to change what it uses.
      return "#import-export";
    case "timer":
    case "reward":
    case "rule":
      return `#automation/rule/${encodeURIComponent(use.id)}`;
  }
}

/** Things that make a sound, so they can be played. */
export const hasSound = (asset: Pick<Asset, "kind">): boolean => asset.kind === "sound" || asset.kind === "video";

/** The icon S-A04 shows before a file: from what it turned out to be, or until then from its name. */
export function fileIcon(name: string, kind?: AssetKind): "image" | "video" | "volume" | "type" | "alert" {
  if (kind) return kind === "video" ? "video" : kind === "sound" ? "volume" : kind === "font" ? "type" : "image";
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["png", "apng", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext)) return "image";
  if (["webm", "mp4", "mov", "mkv", "avi"].includes(ext)) return "video";
  if (["mp3", "ogg", "wav", "flac", "m4a", "aac"].includes(ext)) return "volume";
  if (["ttf", "otf", "woff", "woff2"].includes(ext)) return "type";
  return "alert";
}

/** S-A04's drop area line. MOV and FLAC are converted as they are added, and fonts are taken as they are. */
export const DROP_FORMATS: readonly (readonly string[])[] = [
  ["PNG", "JPG", "WebP", "GIF"],
  ["MP4", "MOV", "WebM"],
  ["MP3", "WAV", "OGG", "FLAC"],
  ["TTF", "OTF", "WOFF2"],
];

/**
 * One file in S-A04's list: an import job from the Core (`assets.imports`), or a file the Core never
 * got because asking for it failed (id "local-…", state "not-added").
 */
export type ImportRow = AssetImportJob;

/** True once a file has finished: added, not added or cancelled. */
export const finished = (row: Pick<ImportRow, "state">): boolean => row.state === "added" || row.state === "not-added" || row.state === "cancelled";

/** True while a file can still be cancelled (S-A04's X). */
export const cancellable = (row: Pick<ImportRow, "state">): boolean => row.state === "waiting" || row.state === "checking" || row.state === "converting";

/** "About 40 seconds left.", "About a minute left.", "About 3 minutes left."; null when it cannot be told yet. */
export function timeLeftWords(seconds: number | null): string | null {
  if (seconds === null) return null;
  if (seconds < 10) return "A few seconds left.";
  if (seconds < 55) return `About ${Math.round(seconds / 10) * 10} seconds left.`;
  if (seconds < 90) return "About a minute left.";
  if (seconds < 3600) return `About ${Math.round(seconds / 60)} minutes left.`;
  const hours = Math.round(seconds / 360) / 10;
  return `About ${hours === 1 ? "an hour" : `${hours} hours`} left.`;
}

/** S-A04's line under a file: what the Core says, and while converting, about how long is left. */
export function importLine(row: Pick<ImportRow, "state" | "message" | "secondsLeft">): string {
  if (row.state !== "converting") return row.message;
  const left = timeLeftWords(row.secondsLeft);
  return left ? `${row.message} ${left}` : row.message;
}

/** S-A04's chip after the name: "Added", "Converting · 62%", "Waiting", "Not added". */
export function importChip(row: Pick<ImportRow, "state" | "progress" | "result">): {
  text: string;
  tone: "good" | "warn" | "bad" | null;
  icon: "check" | null;
} {
  switch (row.state) {
    case "waiting":
      return { text: "Waiting", tone: null, icon: null };
    case "checking":
      return { text: "Checking", tone: "warn", icon: null };
    case "converting":
      return { text: row.progress === null ? "Converting" : `Converting · ${Math.round(row.progress * 100)}%`, tone: "warn", icon: null };
    case "added":
      return { text: row.result?.added && row.result.duplicate ? "Already added" : "Added", tone: "good", icon: "check" };
    case "not-added":
      return { text: "Not added", tone: "bad", icon: null };
    case "cancelled":
      return { text: spell("Cancelled"), tone: null, icon: null };
  }
}

/** S-A04's chip "2 of 7 still working"; null once nothing is working. */
export function workingWords(rows: readonly Pick<ImportRow, "state">[]): string | null {
  const working = rows.filter((r) => !finished(r)).length;
  return working === 0 ? null : `${working} of ${rows.length} still working`;
}
