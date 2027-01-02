/**
 * Animation packages: one `.showsteward-anim` file that carries animations and the media they use,
 * for sharing (roadmap 7.5; mock-ups S-A13 Export and S-A14 Import; architecture section 5 "Assets
 * and sharing"; decision records 5 and 15).
 *
 * ## The file
 *
 * A zip archive (PKWARE APPNOTE 6.3), written and read by ShowSteward's own code with nothing but
 * Node's zlib and crypto, in one fixed shape that the reader insists on:
 *
 *   manifest.json            what is inside: the names, the credit and licence, the sizes (below)
 *   animations/1.json ...    the animation documents, numbered from 1 in the manifest's order
 *   media/<sha256>           each picture, video or sound, named by the SHA-256 of its bytes
 *   fonts/<sha256>           each font file (TTF, OTF or WOFF2), named the same way
 *
 * - No other names, no folders of the sender's, no paths: a media file is found by its hash, and an
 *   animation refers to it by the asset id in the manifest's `ref`. The importer gives each file
 *   the id this computer's media library gives it, and rewrites the animation to match.
 * - Entries follow one another from the first byte, then the central directory, then its end
 *   record with no comment: nothing is hidden between or after them. No zip64, no encryption, no
 *   data descriptors, no extra fields, a fixed 1980-01-01 time on every entry (so nothing about
 *   when or where it was made leaks).
 * - JSON entries may be deflated; media and fonts are stored as they are (they are compressed
 *   already). Every entry's CRC-32 is checked, and every media file's SHA-256 against its name.
 * - It carries data only. Documents are checked with the animation schema and the checker for HTML and CSS (no
 *   scripts, no links); every media file is recognised by its content with the media library's
 *   own checks, and added through the media library's own import, so it is refused for the same
 *   reasons and labelled "Not checked" like any file the streamer adds.
 *
 * Fonts: `fonts` lists the font files the text uses, with the name, licence and designer of each.
 * An animation finds its file by `ref`: a built-in font by its id, a font file of the sender's by
 * the asset id its CSS brings it by. A font from the sender's computer is never packed: people without it see
 * the fallback font (FALLBACK_FONT, which the player loads for such text). Font files are
 * recognised by content with the media library's own checks and limits, and added through its own
 * import, like media. The licence and designer the importer shows are read from the font file
 * itself (or this ShowSteward's own record of a built-in font), not taken from the manifest.
 *
 * Versions: 1 reserved `fonts` and never wrote one. 2 fills it, with fields version 1 did not have
 * (`ref`, `format`, `designer`). A file with no fonts is still written as version 1, so a
 * ShowSteward that reads only version 1 opens it too; this one reads both.
 */
import { z } from "zod";
import { BUILT_IN_FONT_IDS } from "./animation-look.js";
import { ANIMATION_LIMITS, ANIMATION_MAX_BYTES, animationIdSchema, assetIdSchema } from "./animation.js";
import { ANIMATION_KINDS } from "./theme-animations.js";
import { ASSET_FORMATS, ASSET_KINDS, ASSET_LIMITS, STREAM_SAFETY } from "./assets.js";

const MB = 1024 * 1024;

export const PACKAGE_FORMAT = "showsteward-anim";
/** The newest version this ShowSteward writes and reads. */
export const PACKAGE_VERSION = 2;
/** The versions it reads. Version 1 is still written for a file with no fonts. */
export const PACKAGE_VERSIONS = [1, 2] as const;
export const PACKAGE_EXTENSION = ".showsteward-anim";
/** S-A13 "It needs ShowSteward 0.1.0-beta.8 or newer to open.": the first whose files hold HTML. Raised with whatever an older one can't open. */
export const PACKAGE_NEEDS_APP = "0.1.0-beta.8";

export const PACKAGE_LIMITS = {
  /** The whole file. */
  maxFileBytes: 256 * MB,
  /** Every entry unpacked, added up. */
  maxUnpackedBytes: 256 * MB,
  maxAnimations: 20,
  maxMedia: 100,
  maxFonts: 20,
  /** manifest.json, unpacked. */
  maxManifestBytes: 64 * 1024,
  /** One animation document, unpacked (the library's own limit). */
  maxAnimationBytes: ANIMATION_MAX_BYTES,
  /** One font file: the media library's own limit for fonts. */
  maxFontBytes: ASSET_LIMITS.maxBytes.font,
  maxNameLength: ANIMATION_LIMITS.maxNameLength,
  maxMadeByLength: 64,
  maxNoteLength: 300,
  /** How long an opened file waits for "Add to library", ms. */
  importKeepMs: 30 * 60 * 1000,
} as const;

/** The most entries a file can have: the manifest, the animations, the media and the fonts. */
export const PACKAGE_MAX_ENTRIES = 1 + PACKAGE_LIMITS.maxAnimations + PACKAGE_LIMITS.maxMedia + PACKAGE_LIMITS.maxFonts;

/** S-A13 "Credit and licence", in its order. Stored in the document's `credit.licence` too. */
export const PACKAGE_LICENCES = ["credit", "no-credit", "private", "other"] as const;
export type PackageLicence = (typeof PACKAGE_LICENCES)[number];
export const PACKAGE_LICENCE_WORDS: Readonly<Record<PackageLicence, string>> = {
  credit: "Free to use, please credit me",
  "no-credit": "Free to use, no credit needed",
  private: "Only for the person I send it to",
  other: "Something else (write below)",
};

/**
 * A name at most `max` letters long, cut at a word with "…" when it is longer (UX-084): never in the
 * middle of a word, so "…the crowd cheer" never arrives as "…the crowd che". A single word longer
 * than `max` is cut where it must be.
 */
export function cutAtWord(text: string, max: number): string {
  const letters = [...text];
  if (letters.length <= max) return text;
  if (max <= 1) return "…".slice(0, max);
  // Room for max - 1 letters and the "…". A space just after the room means it ends between words.
  const room = letters.slice(0, max - 1).join("");
  const space = room.search(/\s\S*$/);
  const kept = /\s/.test(letters[max - 1] ?? "") || space <= 0 ? room : room.slice(0, space);
  return `${kept.replace(/[\s,;:.\-–(]+$/u, "")}…`;
}

/**
 * The name an animation arrives under, from what S-A13's "Name shown in their library" holds: on
 * one line, spaces run together, at most PACKAGE_LIMITS.maxNameLength letters, cut at a word. The
 * export writes exactly this, and S-A13 shows it under the field.
 */
export function packageName(name: string): string {
  return cutAtWord(
    name
      .replace(/[\r\n\u2028\u2029]+/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    PACKAGE_LIMITS.maxNameLength,
  );
}

/** The longest name part of a file name S-A13 offers, before ".showsteward-anim". */
const FILE_NAME_LETTERS = 60;

/**
 * S-A13 "Your file": the file name a package is offered under, from the name shown in their
 * library, cut at a word (UX-084). "Marquee Lights: Follow (mine)" -> "marquee-lights-follow.showsteward-anim".
 */
export function packageFileName(name: string): string {
  const words = name
    .replace(/\((?:mine|copy)(?: \d+)?\)$/, "")
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let base = "";
  for (const word of words) {
    const next = base ? `${base}-${word}` : word;
    if (next.length > FILE_NAME_LETTERS) {
      // One word longer than the whole room: cut it, as nothing else can be done.
      if (!base) base = word.slice(0, FILE_NAME_LETTERS);
      break;
    }
    base = next;
  }
  return `${base || "animation"}${PACKAGE_EXTENSION}`;
}

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, "must be a SHA-256 in lower-case hex");
const nameSchema = z.string().min(1).max(PACKAGE_LIMITS.maxNameLength);
const licenceIdSchema = z.string().min(1).max(100).nullable();
/** Same rule as an animation's font family. */
const fontFamilySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/);

/** One picture, video or sound in the file. Its entry is `media/<sha256>`. */
export const packageMediaSchema = z.strictObject({
  sha256: sha256Schema,
  /** The asset id the file's animations use for it. */
  ref: assetIdSchema,
  /** Its name in the sender's media library ("channel-logo.png", "Gold star"). */
  name: nameSchema,
  kind: z.enum(ASSET_KINDS),
  format: z.enum(ASSET_FORMATS),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(Math.max(...Object.values(ASSET_LIMITS.maxBytes))),
  /** One of ShowSteward's own files. The importer uses this computer's copy when it has the same one. */
  builtIn: z.boolean(),
  /** The licence of a built-in file ("CC0-1.0"); null for the sender's own. */
  licence: licenceIdSchema,
});
export type PackageMedia = z.output<typeof packageMediaSchema>;

/** The font formats a file can carry: those the media library takes. */
export const PACKAGE_FONT_FORMATS = ["ttf", "otf", "woff2"] as const satisfies readonly (typeof ASSET_FORMATS)[number][];

/** One font file. Its entry is `fonts/<sha256>`. */
export const packageFontSchema = z
  .strictObject({
    sha256: sha256Schema,
    /** What the animations call it: a built-in font's id ("bungee") when `builtIn`, otherwise the asset id of the sender's font file. */
    ref: assetIdSchema,
    /** The family its text is shown by ("Bungee", "Bangers"). */
    family: fontFamilySchema,
    /** Its name in the sender's media library ("Bangers-Regular.ttf"), or the built-in font's family. */
    name: nameSchema,
    format: z.enum(PACKAGE_FONT_FORMATS),
    bytes: z.number().int().min(1).max(PACKAGE_LIMITS.maxFontBytes),
    /** One of ShowSteward's built-in fonts. The importer uses this computer's copy when it has one. */
    builtIn: z.boolean(),
    /** SPDX id of its licence ("OFL-1.1"): a built-in font's own, or what the font file says; null when it names none ShowSteward knows. */
    licence: licenceIdSchema,
    /** Who made it, as the built-in font's record or the font file says; null when it does not say. */
    designer: z.string().min(1).max(100).nullable(),
  })
  .refine((f) => !f.builtIn || (BUILT_IN_FONT_IDS as readonly string[]).includes(f.ref), {
    message: "a built-in font's ref must be a built-in font's id",
    path: ["ref"],
  });
export type PackageFont = z.output<typeof packageFontSchema>;

/** One animation. Its entry is `animations/<n>.json`, n counting from 1 in this list's order. */
export const packageAnimationSchema = z.strictObject({
  /** Must be the document's own name. */
  name: nameSchema,
  bytes: z.number().int().min(1).max(PACKAGE_LIMITS.maxAnimationBytes),
});

/** manifest.json. A version 1 file holds no fonts. */
export const packageManifestSchema = z
  .strictObject({
    format: z.literal(PACKAGE_FORMAT),
    version: z.literal(PACKAGE_VERSIONS),
    /** S-A13 "Name shown in their library": the name of the (first) animation as sent. */
    name: nameSchema,
    /** S-A13 "Made by"; may be empty. */
    madeBy: z.string().max(PACKAGE_LIMITS.maxMadeByLength),
    licence: z.enum(PACKAGE_LICENCES),
    /** S-A13's note beside the licence; may be empty. */
    note: z.string().max(PACKAGE_LIMITS.maxNoteLength),
    animations: z.array(packageAnimationSchema).min(1).max(PACKAGE_LIMITS.maxAnimations),
    media: z.array(packageMediaSchema).max(PACKAGE_LIMITS.maxMedia),
    fonts: z.array(packageFontSchema).max(PACKAGE_LIMITS.maxFonts),
  })
  .refine((m) => m.version >= 2 || m.fonts.length === 0, { message: "a version 1 file holds no fonts", path: ["fonts"] });
export type PackageManifest = z.output<typeof packageManifestSchema>;

// ---- The animationPackages.* methods ----

/** An opened file waiting for "Add to library". */
export const packageImportIdSchema = z.string().regex(/^[0-9a-f-]{36}$/, "must be an import id");

/** `animationPackages.plan`: what S-A13 shows before anything is written. */
export const packagePlanParamsSchema = z.object({ id: animationIdSchema });

/** One picture, video or sound the animation uses (S-A13 "What is included"). */
export const packagePlanMediaSchema = z.object({
  ref: assetIdSchema,
  name: z.string().max(ASSET_LIMITS.maxNameLength),
  kind: z.enum(ASSET_KINDS),
  origin: z.enum(["built-in", "mine"]),
  streamSafety: z.enum(STREAM_SAFETY),
  /** See-through (S-A13 "Built-in see-through video"); null when unknown. */
  alpha: z.boolean().nullable(),
  bytes: z.number().int().min(0),
});
export type PackagePlanMedia = z.output<typeof packagePlanMediaSchema>;

/** One font the animation's text uses (S-A13 "Bungee", "Segoe UI"). */
export const packagePlanFontSchema = z.object({
  /** What `leaveOutFonts` names it by: the built-in font's id or the asset id of the streamer's font file; the family for a font from the computer. */
  ref: z.string().max(128),
  family: z.string().max(64),
  /** Built into ShowSteward, a font file in the streamer's media library, or a font from this computer. */
  origin: z.enum(["built-in", "mine", "system"]),
  /** Its name in the media library ("Bangers-Regular.ttf"); the family for the others. */
  name: z.string().max(ASSET_LIMITS.maxNameLength),
  /** Its file can go in: a built-in font whose file this ShowSteward has, or the streamer's own file still in the media library. Never a font from the computer. */
  packable: z.boolean(),
  bytes: z.number().int().min(0),
  /** SPDX id ("OFL-1.1") of a built-in font; null for the others. */
  licence: z.string().max(100).nullable(),
});
export type PackagePlanFont = z.output<typeof packagePlanFontSchema>;

export const packagePlanSchema = z.object({
  animation: z.object({
    id: animationIdSchema,
    name: z.string().max(PACKAGE_LIMITS.maxNameLength),
    kind: z.enum(ANIMATION_KINDS),
    hasSamples: z.boolean(),
    /** The document as JSON. */
    bytes: z.number().int().min(0),
  }),
  /** What the form starts with. */
  defaults: z.object({
    name: z.string().max(PACKAGE_LIMITS.maxNameLength),
    madeBy: z.string().max(PACKAGE_LIMITS.maxMadeByLength),
    licence: z.enum(PACKAGE_LICENCES),
    note: z.string().max(PACKAGE_LIMITS.maxNoteLength),
  }),
  media: z.array(packagePlanMediaSchema).max(PACKAGE_LIMITS.maxMedia),
  /** Files the animation names that are no longer in the media library: always left out, with what shows or plays them. */
  missing: z.array(assetIdSchema).max(PACKAGE_LIMITS.maxMedia),
  /** The fonts its text uses: built-in ones, then the streamer's font files, then fonts from the computer. */
  fonts: z.array(packagePlanFontSchema).max(PACKAGE_LIMITS.maxMedia),
});
export type PackagePlan = z.output<typeof packagePlanSchema>;

/** The S-A13 form, as the window sends it. The main process adds the path from its save dialog. */
export const packageExportOptionsSchema = z.object({
  id: animationIdSchema,
  name: z.string().max(PACKAGE_LIMITS.maxNameLength * 4),
  madeBy: z.string().max(PACKAGE_LIMITS.maxMadeByLength * 4),
  licence: z.enum(PACKAGE_LICENCES),
  note: z.string().max(PACKAGE_LIMITS.maxNoteLength * 4),
  /** Refs of the files the streamer unticked: what shows or plays them is left out of the animation. */
  leaveOut: z.array(assetIdSchema).max(PACKAGE_LIMITS.maxMedia),
  /**
   * Refs of the fonts the streamer unticked (the plan's `ref`). Their text stays: a built-in font is
   * then found on the other computer by its id, and a font file of theirs becomes a font from the
   * computer of the same family.
   */
  leaveOutFonts: z.array(assetIdSchema).max(PACKAGE_LIMITS.maxMedia).default([]),
});
export type PackageExportOptions = z.output<typeof packageExportOptionsSchema>;

/** `animationPackages.export`: called by the window's main process only, with the path from its save dialog. */
export const packageExportParamsSchema = packageExportOptionsSchema.extend({
  path: z.string().min(1).max(ASSET_LIMITS.maxPathLength),
});

export const packageExportResultSchema = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), fileName: z.string().max(260), bytes: z.number().int().min(0) }),
  z.object({ saved: z.literal(false), reason: z.string().max(500) }),
]);
export type PackageExportResult = z.output<typeof packageExportResultSchema>;

/** `animationPackages.inspect`: called by the window's main process only, with the path from its open dialog. */
export const packageInspectParamsSchema = z.object({ path: z.string().min(1).max(ASSET_LIMITS.maxPathLength) });

/** One animation in an opened file, and what would happen to it (S-A14 "What will be added"). */
export const packageIncomingSchema = z.object({
  index: z
    .number()
    .int()
    .min(0)
    .max(PACKAGE_LIMITS.maxAnimations - 1),
  name: z.string().max(PACKAGE_LIMITS.maxNameLength),
  durationMs: z.number().int().min(0),
  kind: z.enum(ANIMATION_KINDS),
  /** The {variables} its text uses, in order of first use. */
  variables: z.array(z.string().max(32)).max(64),
  /** One of the streamer's own with the same name, which "Replace mine" would replace. */
  conflict: z.object({ id: animationIdSchema, name: z.string().max(PACKAGE_LIMITS.maxNameLength) }).nullable(),
  /** The name "Keep both" gives it: "Raid stampede (2)". */
  keepBothName: z.string().max(PACKAGE_LIMITS.maxNameLength),
});
export type PackageIncoming = z.output<typeof packageIncomingSchema>;

export const packageInspectionSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    importId: packageImportIdSchema,
    fileName: z.string().max(260),
    /** The file's size. */
    bytes: z.number().int().min(0),
    madeBy: z.string().max(PACKAGE_LIMITS.maxMadeByLength),
    licence: z.enum(PACKAGE_LICENCES),
    note: z.string().max(PACKAGE_LIMITS.maxNoteLength),
    animations: z.array(packageIncomingSchema).min(1).max(PACKAGE_LIMITS.maxAnimations),
    /** S-A14's tiles. Pictures include moving pictures. */
    counts: z.object({ animations: z.number().int(), pictures: z.number().int(), videos: z.number().int(), sounds: z.number().int() }),
    /** S-A14 "7 files, 5.3 MB once unpacked": animations, media and fonts. */
    files: z.number().int().min(0),
    unpackedBytes: z.number().int().min(0),
    /** Sounds that are not on this computer yet: they arrive labelled "Not checked". */
    newSounds: z.number().int().min(0),
    /** Videos larger than 1080p: scaled to 1080p as they are added when re-saving is available (`resave`), otherwise added as they are. */
    largeVideos: z.array(z.object({ name: z.string().max(PACKAGE_LIMITS.maxNameLength), height: z.number().int() })).max(PACKAGE_LIMITS.maxMedia),
    /** S-A14 "Fonts included: 1 (Bangers, open licence)": the font files in it, each with the licence its file names (SPDX id; null for none ShowSteward knows). */
    fonts: z.array(z.object({ family: z.string().max(64), licence: z.string().max(100).nullable() })).max(PACKAGE_LIMITS.maxFonts),
    /**
     * S-A14 "Each one was opened and re-saved by ShowSteward": whether the pictures, videos and sounds
     * are re-saved as they are added (not when the converter is missing: they are then added as they
     * are, and `reason` says why), and how many are drawings (SVG), which are checked line by line
     * instead. Large videos are scaled to 1080p only when re-saving is available.
     */
    resave: z.object({ available: z.boolean(), reason: z.string().max(300).nullable(), drawings: z.number().int().min(0) }).optional(),
  }),
  z.object({
    ok: z.literal(false),
    fileName: z.string().max(260),
    bytes: z.number().int().min(0),
    /** Why, as sentences that start "It ..." (S-A14's refused banner adds what to do). */
    reason: z.string().max(600),
  }),
]);
export type PackageInspection = z.output<typeof packageInspectionSchema>;

/** `animationPackages.document`: one opened animation, for its thumbnail and preview. */
export const packageDocumentParamsSchema = z.object({
  importId: packageImportIdSchema,
  index: z
    .number()
    .int()
    .min(0)
    .max(PACKAGE_LIMITS.maxAnimations - 1),
});

/** S-A14's choice when a name is taken: keep both, replace mine, or give it a different name. */
export const PACKAGE_CONFLICT_ACTIONS = ["keep-both", "replace", "rename"] as const;
export type PackageConflictAction = (typeof PACKAGE_CONFLICT_ACTIONS)[number];

export const packageApplyParamsSchema = z.object({
  importId: packageImportIdSchema,
  /** One per animation whose name is taken; any other is added under its own name. */
  choices: z
    .array(
      z.object({
        index: z
          .number()
          .int()
          .min(0)
          .max(PACKAGE_LIMITS.maxAnimations - 1),
        action: z.enum(PACKAGE_CONFLICT_ACTIONS),
        /** For "rename". */
        name: z
          .string()
          .max(PACKAGE_LIMITS.maxNameLength * 4)
          .optional(),
      }),
    )
    .max(PACKAGE_LIMITS.maxAnimations),
});
export type PackageApplyParams = z.output<typeof packageApplyParamsSchema>;

export const packageApplyResultSchema = z.discriminatedUnion("added", [
  z.object({
    added: z.literal(true),
    animations: z
      .array(z.object({ id: animationIdSchema, name: z.string().max(PACKAGE_LIMITS.maxNameLength), replaced: z.boolean() }))
      .max(PACKAGE_LIMITS.maxAnimations),
    /** Files from inside it that were opened and re-saved by ShowSteward, and videos among them scaled to 1080p. */
    resaved: z.number().int().min(0).optional(),
    scaled: z.number().int().min(0).optional(),
  }),
  z.object({ added: z.literal(false), reason: z.string().max(600) }),
]);
export type PackageApplyResult = z.output<typeof packageApplyResultSchema>;

export const packageCancelParamsSchema = z.object({ importId: packageImportIdSchema });
