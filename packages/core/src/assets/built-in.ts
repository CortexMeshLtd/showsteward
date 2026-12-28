/**
 * The media files that ship with ShowSteward (roadmap 7.3; decision record 15: "All bundled media
 * must have redistribution rights on record").
 *
 * Each file sits in the built-in folder (packages/core/built-in-assets in the source; an installed
 * copy keeps it as the "built-in-assets" resource, and the shell passes where with
 * SHOWSTEWARD_BUILT_IN_ASSETS_DIR) under its asset id, and has one entry here with its credits and
 * licence. These entries are the source of truth for what ships and on what terms: `assets.list`
 * gives each built-in file with its credits (X-15's "Animation, sound and music credits"), and the folder's
 * SOURCES.md says how each file was made. Only content with clear redistribution rights goes in:
 * CC0 libraries, Kenney, open-licence fonts and icons, and files made for the project. Never
 * Pixabay, Pexels, Mixkit or StreamBeats (architecture section 5).
 *
 * To add one: put the file in the folder, add its entry below, and, for an alert sound, add it to
 * BUILT_IN_SOUNDS in the protocol with `asset` set to the same id; for a built-in font (kind
 * "font"), set `asset` (or `italicAsset`) on its BUILT_IN_FONTS entry, and the overlay page loads
 * it from /assets/<id> before showing text in it. A theme's font goes in THEME_FONTS and theme-fonts.ts instead. The manifest test checks that every entry's file
 * is there and is exactly what the entry says, that its rights are filled in, and that every
 * built-in sound and font points at an entry here.
 */
import { fileURLToPath } from "node:url";
import type { AssetCredits, AssetFormat, AssetKind } from "@showsteward/protocol";
import { STARTER_SOUNDS, starterAssetId } from "./starter-sounds.js";
import { THEME_FONT_CREDITS, themeFontAssets } from "./theme-fonts.js";

export interface BuiltInAssetEntry {
  /** The asset id, which is also its file name in the built-in folder: "soft-chime.ogg". */
  readonly id: string;
  /** What S-A03 shows: "Soft chime". */
  readonly name: string;
  /** What the file must be; the store leaves out a file that is not this kind. */
  readonly kind: AssetKind;
  /** The file as it ships, read from it (the manifest test checks these against the file). */
  readonly format: AssetFormat;
  readonly bytes: number;
  /** Sounds only; null for fonts. */
  readonly durationMs: number | null;
  readonly credits: AssetCredits;
  /**
   * Listed in the media library only while something uses it: the starter sounds (S-59, decision 66) belong to
   * Sounds, so the 19 built-in sounds are not buried under them; one added to Sounds shows, and can be used anywhere. And
   * the themes' fonts, which are in pieces: a theme's font list has each of them by its name.
   */
  readonly onlyWhenUsed?: true;
}

const OFL = { licence: "OFL-1.1", licenceUrl: "https://openfontlicense.org" } as const;
const FONTS_FROM = "Downloaded from the google/fonts repository on 2026-12-17 and not modified; only the file is renamed.";

const CC0 = { licence: "CC0-1.0", licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/" } as const;
const SOUND_PREPARED = "Trimmed, faded, set to a level like the other sounds and saved as 48 kHz Ogg Vorbis.";

/** One CC0 recording, cut to length. */
function recordedSound(id: string, name: string, bytes: number, durationMs: number, title: string, author: string, source: string): BuiltInAssetEntry {
  return {
    id,
    name,
    kind: "sound",
    format: "ogg",
    bytes,
    durationMs,
    credits: { title, author, source, ...CC0, notes: `Its page says CC0. ${SOUND_PREPARED}` },
  };
}

/** Put together for ShowSteward from CC0 recordings (tools/dev/cc0-sounds.mjs). `heard` says what is in it, `from` where that came from. */
function builtSound(id: string, name: string, bytes: number, durationMs: number, heard: string, from: string): BuiltInAssetEntry {
  return {
    id,
    name,
    kind: "sound",
    format: "ogg",
    bytes,
    durationMs,
    credits: {
      title: name,
      author: "Made for ShowSteward from CC0 recordings",
      source: `Put together for ShowSteward from CC0 recordings: ${from}`,
      licence: "ShowSteward's own, free to use on stream",
      licenceUrl: null,
      notes: `What you hear: ${heard}. Every recording in it is CC0; see SOURCES.md in the built-in folder. ${SOUND_PREPARED}`,
    },
  };
}

export const BUILT_IN_ASSETS: readonly BuiltInAssetEntry[] = [
  // Fonts (S-A03's Fonts tab, S-A10's font menu). The OFL text travels beside each one.
  {
    id: "bungee.ttf",
    name: "Bungee",
    kind: "font",
    format: "ttf",
    bytes: 118_996,
    durationMs: null,
    credits: {
      title: "Bungee Regular (version 2.000)",
      author: "David Jonathan Ross (The Bungee Project Authors)",
      source: "https://github.com/google/fonts/tree/main/ofl/bungee",
      ...OFL,
      notes: `Copyright 2023 The Bungee Project Authors (https://github.com/djrrb/Bungee). ${FONTS_FROM} Its licence ships beside it as bungee-OFL.txt.`,
    },
  },
  {
    id: "nunito.ttf",
    name: "Nunito",
    kind: "font",
    format: "ttf",
    bytes: 276_932,
    durationMs: null,
    credits: {
      title: "Nunito (version 3.602, variable, weights 200 to 1000)",
      author: "Vernon Adams, Cyreal and Jacques Le Bailly (The Nunito Project Authors)",
      source: "https://github.com/google/fonts/tree/main/ofl/nunito",
      ...OFL,
      notes: `Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito). ${FONTS_FROM} Its licence ships beside it as nunito-OFL.txt.`,
    },
  },
  {
    id: "nunito-italic.ttf",
    name: "Nunito Italic",
    kind: "font",
    format: "ttf",
    bytes: 281_832,
    durationMs: null,
    credits: {
      title: "Nunito Italic (version 3.602, variable, weights 200 to 1000)",
      author: "Vernon Adams, Cyreal and Jacques Le Bailly (The Nunito Project Authors)",
      source: "https://github.com/google/fonts/tree/main/ofl/nunito",
      ...OFL,
      notes: `Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito). ${FONTS_FROM} Its licence ships beside it as nunito-OFL.txt.`,
    },
  },
  // Sounds (S-09's alert sounds, S-11's Fanfare, the !airhorn command's Airhorn, then S-A09's Party pop
  // and Whoosh, S-10's Crowd cheer for Gift storm and Ta-da), in that order.
  builtSound(
    "soft-chime.ogg",
    "Soft chime",
    62_850,
    2718,
    "harp and glockenspiel",
    "VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  builtSound(
    "curtain-up.ogg",
    "Curtain up",
    55_824,
    2274,
    "harp, violins and cymbal",
    "VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  builtSound(
    "ticket-booth.ogg",
    "Ticket booth",
    17_050,
    879,
    "a ticket torn from a calculator, then a counter bell",
    "https://bigsoundbank.com/old-calculator-ticket-2-s3286.html, https://bigsoundbank.com/counter-bell-s0479.html",
  ),
  recordedSound(
    "coin-drop.ogg",
    "Coin drop",
    18_809,
    669,
    "Coin in cup #1",
    "Joseph Sardin (BigSoundBank)",
    "https://bigsoundbank.com/coin-in-cup-1-s0339.html",
  ),
  builtSound(
    "crowd-arrives.ogg",
    "Crowd arrives",
    106_068,
    4488,
    "lots of feet running in, then a small crowd cheering",
    "https://freesound.org/people/martian/sounds/200185/, https://freesound.org/people/jayfrosting/sounds/333404/",
  ),
  recordedSound(
    "applause.ogg",
    "Applause",
    127_217,
    4422,
    "Applause 1.WAV",
    "Sandermotions (Freesound)",
    "https://freesound.org/people/Sandermotions/sounds/277022/",
  ),
  recordedSound(
    "whistle.ogg",
    "Whistle",
    37_832,
    2385,
    "Train whistle, foley #2",
    "Joseph Sardin (BigSoundBank)",
    "https://bigsoundbank.com/train-whistle-foley-2-s3316.html",
  ),
  builtSound(
    "fanfare.ogg",
    "Fanfare",
    53_867,
    2116,
    "trumpets, horn, trombone, tuba, timpani and cymbal",
    "VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  recordedSound(
    "airhorn.ogg",
    "Airhorn",
    30_962,
    1074,
    "Gas fog horn #2",
    "Joseph Sardin (BigSoundBank)",
    "https://bigsoundbank.com/gas-fog-horn-2-s1049.html",
  ),
  builtSound(
    "party-pop.ogg",
    "Party pop",
    22_712,
    922,
    "a cap gun, then chimes",
    "https://bigsoundbank.com/firecracker-gun-1-s1997.html, https://bigsoundbank.com/chimes-dream-3-s2081.html",
  ),
  recordedSound("whoosh.ogg", "Whoosh", 16_092, 542, "Whoosh #4", "Joseph Sardin (BigSoundBank)", "https://bigsoundbank.com/whoosh-4-s1796.html"),
  builtSound(
    "ta-da.ogg",
    "Ta-da",
    46_427,
    1781,
    "trumpets, horn, trombone, tuba, violins, timpani and cymbal",
    "VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  builtSound(
    "crowd-cheer.ogg",
    "Crowd cheer",
    92_347,
    3617,
    "teenagers cheering, with applause behind",
    "https://bigsoundbank.com/shouts-and-applauses-of-teens-2-s0237.html, https://bigsoundbank.com/applause-600-people-s0021.html",
  ),
  // The comedy set (decision 20, the Fart example on S-26), made 2026-12-22.
  recordedSound(
    "whoopee.ogg",
    "Whoopee",
    31_189,
    1097,
    "Bad Chili Fart.wav",
    "deleted_user (Freesound)",
    "https://freesound.org/people/deleted_user_1391979/sounds/94989/",
  ),
  recordedSound("boing.ogg", "Boing", 24_350, 1150, "Boing cartoon #4", "Joseph Sardin (BigSoundBank)", "https://bigsoundbank.com/boing-cartoon-4-s2280.html"),
  builtSound(
    "slide-whistle.ogg",
    "Slide whistle",
    37_057,
    1726,
    "an ocarina, its pitch slid up and down",
    "Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL)",
  ),
  builtSound(
    "rimshot.ogg",
    "Rimshot",
    31_871,
    1602,
    "snare drums, a tom and a small cymbal",
    "https://bigsoundbank.com/snare-drum-1-s2304.html, https://bigsoundbank.com/bass-tom-1-s2338.html, https://bigsoundbank.com/cymbale-8-1-s2320.html, https://bigsoundbank.com/snare-drum-3-s2306.html",
  ),
  recordedSound(
    "clown-horn.ogg",
    "Clown horn",
    25_426,
    1283,
    "Trumpet horn for bike #1",
    "Joseph Sardin (BigSoundBank)",
    "https://bigsoundbank.com/trumpet-horn-for-bike-1-s0972.html",
  ),
  builtSound(
    "sad-trombone.ogg",
    "Sad trombone",
    72_858,
    3343,
    "a tenor trombone",
    "VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  ...themeFontAssets(),
  // The starter sounds (S-59, decision 66), one line each in starter-sounds.ts.
  ...STARTER_SOUNDS.map((s): BuiltInAssetEntry => ({
    id: starterAssetId(s.name),
    name: `#${s.name}`,
    kind: "sound",
    format: "ogg",
    bytes: s.bytes,
    durationMs: s.durationMs,
    credits: s.credits,
    onlyWhenUsed: true,
  })),
];

/** The licence texts that must travel with the built-in files, in the same folder. */
export const BUILT_IN_LICENCE_FILES: readonly string[] = ["bungee", "nunito", ...Object.keys(THEME_FONT_CREDITS)].map((font) => `${font}-OFL.txt`);

/** The built-in folder in this source tree (from src/ or dist/, the same two levels up). */
export function defaultBuiltInAssetsDir(): string {
  return fileURLToPath(new URL("../../built-in-assets/", import.meta.url));
}
