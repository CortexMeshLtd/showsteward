/**
 * The media asset store as windows see it (roadmap 7.2; mock-ups S-A03 Asset browser, S-A04 Asset
 * importer, S-A09 Sound configuration): the shapes behind the `assets.*` methods.
 *
 * An asset is a picture, moving picture, video, sound or font that animations and alerts use by
 * id. The overlay page loads it from the overlay server at `/assets/<id>` (a font through the
 * FontFace API, S-A10).
 *
 * - "mine": files the streamer added. ShowSteward keeps its own copy in the data folder's media
 *   directory; the id comes from the file's content, so the same file added twice is kept once.
 * - "built-in": files that ship with ShowSteward. They cannot be renamed or removed, and each one
 *   carries its credits and licence (decision record 15: all bundled media must have redistribution
 *   rights on record).
 *
 * Files are recognised by their content, never by their name. Results are what the Core holds;
 * params are checked for shape and size only, and the Core answers a bad value with a sentence a
 * streamer can read.
 */
import { z } from "zod";
import { assetIdSchema } from "./animation.js";
import { assetConversionSchema, assetOriginalSchema } from "./asset-conversion.js";

const MB = 1024 * 1024;

/** What an asset is, for the S-A03 tabs and for which layers may use it. */
export const ASSET_KINDS = ["image", "animated-image", "video", "sound", "font"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** The file formats the store accepts, as recognised from the file's content. */
export const ASSET_FORMATS = ["png", "apng", "jpeg", "webp", "gif", "svg", "webm", "mp4", "mp3", "ogg", "wav", "ttf", "otf", "woff2"] as const;
export type AssetFormat = (typeof ASSET_FORMATS)[number];

/** S-A03 "All / Built-in / Mine". */
export const ASSET_ORIGINS = ["built-in", "mine"] as const;
export type AssetOrigin = (typeof ASSET_ORIGINS)[number];

/**
 * S-A04's label for a sound (and any file with sound): whether the streamer has the right to play it
 * on stream. ShowSteward cannot check this; built-in sounds are always "stream-safe".
 */
export const STREAM_SAFETY = ["stream-safe", "unchecked", "do-not-stream"] as const;
export type StreamSafety = (typeof STREAM_SAFETY)[number];

/**
 * The store's limits. There are no figures in the plan; these are chosen so that anything a
 * streamer would sensibly put on stream fits, and nothing that would stall OBS or fill the disk does.
 */
export const ASSET_LIMITS = {
  /** Largest file per kind, bytes. */
  maxBytes: {
    image: 25 * MB,
    "animated-image": 50 * MB,
    video: 200 * MB,
    sound: 50 * MB,
    /** S-A04 takes TTF, OTF and WOFF2; even large families with many scripts stay under this. */
    font: 20 * MB,
  } as const satisfies Record<AssetKind, number>,
  /** SVG is read whole to check it is safe. */
  maxSvgBytes: 2 * MB,
  /** Widest or tallest picture or video, px (a decoded 8192 x 8192 picture is already 256 MB). */
  maxSide: 8192,
  /** Longest sound or video, ms. */
  maxDurationMs: 10 * 60 * 1000,
  /** Most frames in a moving picture. */
  maxFrames: 5000,
  /** Most files of the streamer's own (the list must fit one IPC message). */
  maxAssets: 2000,
  maxNameLength: 80,
  maxPathLength: 4096,
} as const;

/**
 * Where a built-in file came from and the right to ship it (roadmap 7.3: "every bundled file has a
 * recorded source and licence"). Shown on a notices screen.
 */
export const assetCreditsSchema = z.object({
  /** The work's own title: "Soft chime". */
  title: z.string().min(1).max(200),
  /** Who made it, as they ask to be credited. */
  author: z.string().min(1).max(200),
  /** Where it was found: a web address, or "Made for ShowSteward". */
  source: z.string().min(1).max(500),
  /** An SPDX licence id where there is one: "CC0-1.0", "CC-BY-4.0", "OFL-1.1"; or "Own work". */
  licence: z.string().min(1).max(100),
  licenceUrl: z.string().max(500).nullable(),
  /** Changes made (trimmed, converted to OGG), or anything else the licence asks to be said. */
  notes: z.string().max(1000).nullable(),
});
export type AssetCredits = z.output<typeof assetCreditsSchema>;

/** One asset, as S-A03 shows it. */
export const assetSchema = z.object({
  id: assetIdSchema,
  /** The name the streamer sees ("channel-logo.png", "Soft chime"); can be changed for their own files. */
  name: z.string().min(1).max(ASSET_LIMITS.maxNameLength),
  origin: z.enum(ASSET_ORIGINS),
  kind: z.enum(ASSET_KINDS),
  format: z.enum(ASSET_FORMATS),
  /** The content type the overlay server sends. */
  mime: z.string().max(64),
  bytes: z.number().int().min(0),
  /** Pixels; null for sounds and fonts, or when they could not be read. */
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  /** Sounds, videos and moving pictures; null when it could not be read cheaply. */
  durationMs: z.number().int().min(0).nullable(),
  /** S-A03 "see-through": true when it has transparency, false when it has none, null when unknown or a sound. */
  alpha: z.boolean().nullable(),
  streamSafety: z.enum(STREAM_SAFETY),
  /** When it was added, ms since the Unix epoch; null for built-in files. */
  addedAt: z.number().int().min(0).nullable(),
  /** Built-in files only. */
  credits: assetCreditsSchema.nullable(),
  /** S-A03 "Used in 3 animations": how many animations, alerts and rules use it. */
  useCount: z.number().int().min(0),
  /** The streamer's own files that ShowSteward converted on import: what it did (S-A04). */
  conversion: assetConversionSchema.nullable().optional(),
});
export type Asset = z.output<typeof assetSchema>;

/** One thing that uses an asset (S-A03 "Used in"). */
export const assetUseSchema = z.object({
  /**
   * What it is: an alert (S-09), a chat command or timed message, another rule, an animation, an
   * overlay theme of the streamer's own (decision 37), a widget on the overlay (an Image widget's picture), a show
   * of the running order (S-38), a sound viewers play with #name (decision 66), or a profile not in use (S-02), whose
   * set-up uses it: `id` is the profile's. Or a widget's own look (decision 72).
   */
  where: z.enum(["alert", "command", "timer", "reward", "rule", "animation", "theme", "overlay", "show", "sound", "profile", "look"]),
  /** The alert's, rule's, animation's, theme's or widget's id, to open it. */
  id: z.string().max(128),
  name: z.string().max(200),
});
export type AssetUse = z.output<typeof assetUseSchema>;

const MAX_LISTED = ASSET_LIMITS.maxAssets + 500;

export const assetsListParamsSchema = z.object({
  kind: z.enum(ASSET_KINDS).optional(),
  origin: z.enum(ASSET_ORIGINS).optional(),
});

export const assetsListSchema = z.object({
  /** Built-in first, then the streamer's own, newest first. */
  assets: z.array(assetSchema).max(MAX_LISTED),
  /** S-A03 "Your files use 184 MB on this computer": the streamer's own files, whatever the filter. */
  totalBytes: z.number().int().min(0),
  limits: z.object({
    maxBytes: z.object({
      image: z.number().int(),
      "animated-image": z.number().int(),
      video: z.number().int(),
      sound: z.number().int(),
      font: z.number().int(),
    }),
    maxSvgBytes: z.number().int(),
    maxSide: z.number().int(),
    maxDurationMs: z.number().int(),
    maxAssets: z.number().int(),
    maxNameLength: z.number().int(),
  }),
});
export type AssetsList = z.output<typeof assetsListSchema>;

export const assetTargetSchema = z.object({ id: assetIdSchema });

/** `assets.import`: a file the streamer picked. The window's file dialog gives the path. */
export const assetImportParamsSchema = z.object({
  path: z.string().min(1).max(ASSET_LIMITS.maxPathLength),
  /** Default: the file's own name. */
  name: z
    .string()
    .max(ASSET_LIMITS.maxNameLength * 4)
    .optional(),
  /** S-A04's label. Default "unchecked". */
  streamSafety: z.enum(STREAM_SAFETY).optional(),
  /** S-O07: added for a theme of the streamer's own, so it goes when no theme uses it any more. */
  forTheme: z.boolean().optional(),
});

/**
 * S-A04: each file says plainly what happened to it. Added: the asset, whether the same file was
 * already there (then it is kept once, under its first name), and warnings that do not stop it
 * being used. Not added: why, in words a streamer can act on.
 */
export const assetImportResultSchema = z.discriminatedUnion("added", [
  z.object({
    added: z.literal(true),
    asset: assetSchema,
    duplicate: z.boolean(),
    warnings: z.array(z.string().max(500)).max(10),
    /** What converting did; null or missing when the file was added as it was. */
    conversion: assetConversionSchema.nullable().optional(),
  }),
  z.object({ added: z.literal(false), reason: z.string().max(500) }),
]);
export type AssetImportResult = z.output<typeof assetImportResultSchema>;

export const assetRenameParamsSchema = z.object({ id: assetIdSchema, name: z.string().max(ASSET_LIMITS.maxNameLength * 4) });
export const assetStreamSafetyParamsSchema = z.object({ id: assetIdSchema, streamSafety: z.enum(STREAM_SAFETY) });

/** `assets.remove`: refused while anything uses it ("so nothing breaks on stream", S-A03). */
export const assetRemoveResultSchema = z.discriminatedUnion("removed", [
  z.object({ removed: z.literal(true) }),
  z.object({ removed: z.literal(false), reason: z.string().max(500), usedBy: z.array(assetUseSchema).max(1000) }),
]);
export type AssetRemoveResult = z.output<typeof assetRemoveResultSchema>;

export const assetUsageSchema = z.object({ usedBy: z.array(assetUseSchema).max(1000) });

// ---- The Core's own index (settings area "assets"); not sent to windows ----

/** One of the streamer's files as the Core records it. */
export const storedAssetSchema = z.object({
  id: assetIdSchema,
  name: z.string().min(1).max(ASSET_LIMITS.maxNameLength),
  kind: z.enum(ASSET_KINDS),
  format: z.enum(ASSET_FORMATS),
  bytes: z.number().int().min(0),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  durationMs: z.number().int().min(0).nullable(),
  alpha: z.boolean().nullable(),
  streamSafety: z.enum(STREAM_SAFETY),
  addedAt: z.number().int().min(0),
  /** Converted on import: what was done, and the original that was kept. */
  conversion: assetConversionSchema.optional(),
  original: assetOriginalSchema.optional(),
  /** Added for a theme of the streamer's own, so it goes when no theme uses it any more. */
  forTheme: z.boolean().optional(),
});
export type StoredAsset = z.output<typeof storedAssetSchema>;

export const assetsIndexSchema = z.object({ items: z.array(storedAssetSchema).max(ASSET_LIMITS.maxAssets) });
export type AssetsIndex = z.output<typeof assetsIndexSchema>;

/** The content type served for each format. APNG is served as PNG, which every browser plays. */
export const ASSET_MIME: Readonly<Record<AssetFormat, string>> = {
  png: "image/png",
  apng: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  webm: "video/webm",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  ttf: "font/ttf",
  otf: "font/otf",
  woff2: "font/woff2",
};

/** The file extension the store gives each format. */
export const ASSET_EXTENSIONS: Readonly<Record<AssetFormat, string>> = {
  png: "png",
  apng: "png",
  jpeg: "jpg",
  webp: "webp",
  gif: "gif",
  svg: "svg",
  webm: "webm",
  mp4: "mp4",
  mp3: "mp3",
  ogg: "ogg",
  wav: "wav",
  ttf: "ttf",
  otf: "otf",
  woff2: "woff2",
};

/** Where the overlay page (and a window, through its own route) loads an asset. */
export const assetPath = (id: string): string => `/assets/${encodeURIComponent(id)}`;

// ---- ShowSteward's own sounds ----

export interface BuiltInSound {
  /** What an alert or rule names it by: `{ source: "library", id }`. */
  readonly id: string;
  /** "Soft chime" (S-09, S-10, S-A09). */
  readonly name: string;
  /** Its file among the built-in assets (packages/core/src/assets/built-in.ts), served at /assets/<asset>. */
  readonly asset: string;
}

/**
 * The sounds that ship with ShowSteward, named as S-09 and S-11 word them. Every place that offers
 * a sound reads this list (S-10's Sound menu through `alerts.catalogue`, rules and commands through
 * the overlay's animation action), and each one's file and credits are a built-in asset: the
 * manifest test checks every entry here has one. The alert each was made for (S-09) is in the
 * built-in folder's SOURCES.md; which animation brings which sound is the animation catalogue's.
 */
export const BUILT_IN_SOUNDS: readonly BuiltInSound[] = [
  { id: "soft-chime", name: "Soft chime", asset: "soft-chime.ogg" },
  { id: "curtain-up", name: "Curtain up", asset: "curtain-up.ogg" },
  { id: "ticket-booth", name: "Ticket booth", asset: "ticket-booth.ogg" },
  { id: "coin-drop", name: "Coin drop", asset: "coin-drop.ogg" },
  { id: "crowd-arrives", name: "Crowd arrives", asset: "crowd-arrives.ogg" },
  { id: "applause", name: "Applause", asset: "applause.ogg" },
  { id: "whistle", name: "Whistle", asset: "whistle.ogg" },
  { id: "fanfare", name: "Fanfare", asset: "fanfare.ogg" },
  { id: "airhorn", name: "Airhorn", asset: "airhorn.ogg" },
  { id: "party-pop", name: "Party pop", asset: "party-pop.ogg" },
  { id: "whoosh", name: "Whoosh", asset: "whoosh.ogg" },
  { id: "ta-da", name: "Ta-da", asset: "ta-da.ogg" },
  { id: "crowd-cheer", name: "Crowd cheer", asset: "crowd-cheer.ogg" },
  { id: "whoopee", name: "Whoopee", asset: "whoopee.ogg" },
  { id: "boing", name: "Boing", asset: "boing.ogg" },
  { id: "slide-whistle", name: "Slide whistle", asset: "slide-whistle.ogg" },
  { id: "rimshot", name: "Rimshot", asset: "rimshot.ogg" },
  { id: "clown-horn", name: "Clown horn", asset: "clown-horn.ogg" },
  { id: "sad-trombone", name: "Sad trombone", asset: "sad-trombone.ogg" },
];
