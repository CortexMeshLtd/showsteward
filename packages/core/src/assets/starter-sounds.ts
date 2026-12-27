/**
 * The starter sounds (S-59, decision 66): short sounds that come with ShowSteward (CC0 files, and a few
 * put together for it from CC0 recordings), which the streamer can add to Sounds. None is added by itself. Each is a built-in asset (built-in.ts
 * spreads them into BUILT_IN_ASSETS) whose file is `starter-<name>.ogg` in the built-in folder, and has one line in
 * STARTER_SOUNDS below and one row in SOURCES.md. A few are added switched off or quieter: see StarterOptions.
 *
 * To add one: put the prepared file (trimmed, peak about -3 dBFS, 48 kHz Ogg Vorbis, under Sounds' limits) in the
 * built-in folder as `starter-<name>.ogg`, add one line below with its group, size in bytes and length in ms (the
 * manifest test in assets.int.test.ts says what the file holds), and a row in SOURCES.md. A sound-alike made for
 * ShowSteward (decision 66, "the obvious ones") uses `made`; a CC0 file from a site uses the helper for that site.
 */
import type { AssetCredits } from "@showsteward/protocol";
import type { SoundStarterGroup } from "@showsteward/protocol";

/** How a starter sound is added, where it differs from the rest. Both are left out for an ordinary sound. */
export interface StarterOptions {
  /** Added switched off, and not ticked in S-59 at first: gun sounds, vomit and feedback. */
  readonly offAtFirst?: true;
  /** The volume it is added at, in per cent, for a sound that should start quieter than the rest (feedback). */
  readonly volumePercent?: number;
}

/** One starter sound. `name` is what viewers type after # (letters, numbers and dashes). */
export interface StarterSound extends StarterOptions {
  readonly name: string;
  readonly group: SoundStarterGroup;
  readonly bytes: number;
  readonly durationMs: number;
  readonly credits: AssetCredits;
}

/** The asset id of a starter sound's file. */
export const starterAssetId = (name: string): string => `starter-${name}.ogg`;

const CC0 = { licence: "CC0-1.0", licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/" } as const;
const PREPARED = "Trimmed, faded, peak-normalised to -3 dBFS and saved as 48 kHz Ogg Vorbis for ShowSteward on 2026-12-22.";

/** The optional fields of a starter sound, copied only when set. */
function withOptions(sound: StarterSound, options: StarterOptions = {}): StarterSound {
  return {
    ...sound,
    ...(options.offAtFirst ? { offAtFirst: true } : {}),
    ...(options.volumePercent === undefined ? {} : { volumePercent: options.volumePercent }),
  };
}

/**
 * A file from BigSoundBank (bigsoundbank.com). `page` is the page's file name, `title` its heading. Most are by Joseph
 * Sardin; `by` names another author where the page does.
 */
function bsb(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  page: string,
  title: string,
  { by = "Joseph Sardin", ...options }: StarterOptions & { by?: string } = {},
): StarterSound {
  return withOptions(
    {
      name,
      group,
      bytes,
      durationMs,
      credits: {
        title,
        author: `${by} (BigSoundBank)`,
        source: `https://bigsoundbank.com/${page}`,
        ...CC0,
        notes: `The page says "CC0 (public domain): Free and royalty-free". ${PREPARED}`,
      },
    },
    options,
  );
}

/** Kenney's packs: their page (mirrored on OpenGameArt by Kenney, or on kenney.nl) and the licence line it shows. */
const KENNEY_PACKS = {
  "Music Jingles": ["https://opengameart.org/content/85-short-music-jingles", "License(s): CC0"],
  "Digital Audio": ["https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc", "License(s): CC0"],
  "Interface Sounds": ["https://opengameart.org/content/interface-sounds", "License(s): CC0"],
  "RPG Audio": ["https://opengameart.org/content/50-rpg-sound-effects", "License(s): CC0"],
  "Casino Audio": ["https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips", "License(s): CC0"],
  "Voiceover Pack": ["https://opengameart.org/content/voiceover-pack-40-lines", "License(s): CC0"],
  "Voiceover Pack: Fighter": ["https://opengameart.org/content/voiceover-pack-fighter-40-taunts", "License(s): CC0"],
  "Impact Sounds": ["https://kenney.nl/assets/impact-sounds", "CC0 License"],
} as const;

/** A file from one of Kenney's packs. `file` is its name inside the pack's zip. */
function kenney(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  pack: keyof typeof KENNEY_PACKS,
  file: string,
  options?: StarterOptions,
): StarterSound {
  const [page, licenceLine] = KENNEY_PACKS[pack];
  return withOptions(
    {
      name,
      group,
      bytes,
      durationMs,
      credits: {
        title: `${file} from ${pack}`,
        author: "Kenney (kenney.nl)",
        source: page,
        ...CC0,
        notes: `The pack's page says "${licenceLine}". ${PREPARED}`,
      },
    },
    options,
  );
}

/** A single file from OpenGameArt, with its maker as the page names them. */
function oga(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  page: string,
  title: string,
  author: string,
  options?: StarterOptions,
): StarterSound {
  return withOptions(
    { name, group, bytes, durationMs, credits: { title, author, source: page, ...CC0, notes: `The page says "License(s): CC0". ${PREPARED}` } },
    options,
  );
}

/** A file from Freesound (freesound.org). `page` is the sound's page, `author` the uploader's name there. */
function freesound(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  page: string,
  title: string,
  author: string,
  options?: StarterOptions,
): StarterSound {
  return withOptions(
    {
      name,
      group,
      bytes,
      durationMs,
      credits: { title, author: `${author} (Freesound)`, source: page, ...CC0, notes: `The page says "Creative Commons 0". ${PREPARED}` },
    },
    options,
  );
}

/** A CC0 file from Wikimedia Commons. `file` is its name after "File:". */
function commons(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  file: string,
  title: string,
  author: string,
  options?: StarterOptions,
): StarterSound {
  return withOptions(
    {
      name,
      group,
      bytes,
      durationMs,
      credits: {
        title,
        author: `${author} (Wikimedia Commons)`,
        source: `https://commons.wikimedia.org/wiki/File:${file}`,
        ...CC0,
        notes: `The file page is tagged {{cc-zero}}. ${PREPARED}`,
      },
    },
    options,
  );
}

/**
 * A sound made for ShowSteward (a sound-alike of a famous sound, decision 66), put together from CC0
 * recordings (tools/dev/cc0-sounds.mjs). `how` says what is in it and where the recordings came from.
 */
export function made(
  name: string,
  group: SoundStarterGroup,
  bytes: number,
  durationMs: number,
  title: string,
  how: string,
  options?: StarterOptions,
): StarterSound {
  return withOptions(
    {
      name,
      group,
      bytes,
      durationMs,
      credits: {
        title,
        author: "Made for ShowSteward",
        source: how,
        licence: "ShowSteward's own, free to use on stream",
        licenceUrl: null,
        notes: "Made for ShowSteward; no third-party recording of the original is included. See SOURCES.md in the built-in folder.",
      },
    },
    options,
  );
}

/** How the two sound-alikes put together from CC0 parts were made (their credits' source). */
const FROM_TWO = "Put together for ShowSteward from two CC0 recordings by Joseph Sardin:";
const BANG = "https://bigsoundbank.com/explosion-2-s1808.html";
const FUSE_THEN_BANG = `${FROM_TWO} 1.5 s of https://bigsoundbank.com/slow-wick-2-s1307.html (8 dB down), then ${BANG}`;
const BANG_THEN_RINGING = `${FROM_TWO} ${BANG}, with 2.7 s of https://bigsoundbank.com/tinnitus-s1388.html under it (8 dB down)`;

/** One line per sound, in the order S-59 shows them within each group. */
export const STARTER_SOUNDS: readonly StarterSound[] = [
  bsb("airhorn", "Reactions", 57264, 3361, "gas-fog-horn-1-s1048.html", "Gas fog horn #1"),
  bsb("applause", "Reactions", 223893, 8542, "applause-about-25-50-people-1-s0812.html", "Applause about 25-50 people #1"),
  freesound("aww", "Reactions", 34016, 1997, "https://freesound.org/people/phmiller42/sounds/124996/", "small audience pity moan", "phmiller42"),
  freesound("bassboom", "Reactions", 30204, 2500, "https://freesound.org/people/harrisonlace/sounds/816376/", "basic trailer boom impact", "harrisonlace"),
  bsb("bleep", "Reactions", 23809, 1097, "censor-beep-s0342.html", "Censor beep #1"),
  freesound("boo", "Reactions", 45577, 2120, "https://freesound.org/people/Nox_Sound/sounds/752707/", "Small Crowd - Expression - Boo", "Nox_Sound"),
  freesound("cheer", "Reactions", 104818, 3565, "https://freesound.org/people/Krizin/sounds/651643/", "Crowd cheer 1", "Krizin"),
  bsb("crickets", "Reactions", 129056, 4999, "field-cricket-s1020.html", "Field cricket"),
  freesound("djhorn", "Reactions", 80198, 3170, "https://freesound.org/people/neopolitansixth/sounds/547020/", "DJ Airhorn", "neopolitansixth"),
  freesound("gasp", "Reactions", 23841, 1300, "https://freesound.org/people/RadioCounseling/sounds/635110/", "Crowd gasp", "RadioCounseling"),
  freesound("golfclap", "Reactions", 79943, 4100, "https://freesound.org/people/mattheos/sounds/116769/", "Three people clap, clearly unimpressed", "mattheos"),
  freesound("huh", "Reactions", 8759, 331, "https://freesound.org/people/Sadiquecat/sounds/812300/", "Huh 5", "Sadiquecat"),
  bsb("idea", "Reactions", 28786, 2075, "idea-1-s1398.html", "Idea #1"),
  bsb("kiss", "Reactions", 6484, 140, "kiss-1-s2196.html", "Kiss #1"),
  freesound("laugh-track", "Reactions", 69296, 3850, "https://freesound.org/people/HowardV/sounds/581528/", "Live audience laughter", "HowardV"),
  freesound("no", "Reactions", 13498, 534, "https://freesound.org/people/allietron/sounds/269542/", "No", "allietron"),
  freesound("nope", "Reactions", 37957, 1710, "https://freesound.org/people/Sadiquecat/sounds/801380/", "Fear - Nope nope NOPE", "Sadiquecat"),
  freesound("oof", "Reactions", 8577, 273, "https://freesound.org/people/unfa/sounds/719053/", "Oof (original)", "unfa"),
  freesound("ooh", "Reactions", 47142, 2810, "https://freesound.org/people/CHallSmith/sounds/870650/", "Group Ooh 1", "CHallSmith"),
  bsb("ovation", "Reactions", 132378, 5850, "applause-300-people-s0020.html", "Applause: 300 people"),
  bsb("record-scratch", "Reactions", 25726, 1222, "vinyl-scratch-1-s2858.html", "Vinyl Scratch #1"),
  freesound("rimshot", "Reactions", 57258, 2540, "https://freesound.org/people/Vein_Adams/sounds/713649/", "Ba-dum-tss", "Vein_Adams"),
  freesound("sad-trombone", "Reactions", 99010, 4815, "https://freesound.org/people/kirbydx/sounds/175409/", "Wah wah sad trombone", "kirbydx"),
  bsb("sigh", "Reactions", 72389, 4200, "sigh-by-the-mouth-s1405.html", "Sigh by the Mouth"),
  bsb("snore", "Reactions", 34115, 1900, "man-snoring-s0170.html", "Man Snoring"),
  bsb("tumbleweed", "Reactions", 55259, 3500, "whistling-of-the-wind-2-s0155.html", "Whistling of the Wind #2"),
  freesound("what", "Reactions", 31409, 1420, "https://freesound.org/people/Alivvie/sounds/323527/", "confused what?", "Alivvie"),
  freesound("wow", "Reactions", 45565, 2723, "https://freesound.org/people/CHallSmith/sounds/870653/", "Group Wow 1", "CHallSmith"),
  bsb("yawn", "Reactions", 80344, 4700, "yawn-1-s1406.html", "Yawn #1"),
  freesound("yay", "Reactions", 69385, 2650, "https://freesound.org/s/640855/", "Children cheering inside school", "Moulaythami"),
  bsb("yeah", "Reactions", 81806, 3665, "shouts-and-applauses-of-teens-1-s0236.html", "Shouts and applauses of teens #1"),
  bsb("baby-laugh", "Funny", 85121, 4599, "laughing-boy-of-16-months-s0980.html", "Laughing Boy of 16 Months"),
  bsb("boing", "Funny", 27392, 1680, "boing-cartoon-1-s2277.html", "Boing cartoon #1"),
  bsb("bonecrack", "Funny", 18383, 647, "bones-cracking-2-s1408.html", "Bones cracking #2"),
  bsb("bonk", "Funny", 18254, 667, "cartoon-agogo-3-s2263.html", 'Cartoon "Agogo" #3'),
  bsb("burp", "Funny", 8053, 146, "burp-1-s1707.html", "Burp #1"),
  bsb("clang", "Funny", 23841, 1155, "iron-bar-falls-2-s0235.html", "Iron bar falls #2", { by: "DenisChardonnet" }),
  oga("clown-horn", "Funny", 18714, 707, "https://opengameart.org/content/bicycle-horn", "Bicycle Horn", "AntumDeluge"),
  bsb("crunch", "Funny", 25846, 1220, "apple-crunched-2-s1114.html", "Apple crunched #2"),
  bsb("fart", "Funny", 8413, 340, "farts-s0866.html", "Farts"),
  bsb("flush", "Funny", 76791, 3730, "flush-5-s2610.html", "Flush #5"),
  bsb("honk", "Funny", 16997, 707, "pneumatic-horn-double-1-s1830.html", "Pneumatic horn, double #1"),
  freesound("incoming", "Funny", 32515, 3805, "https://freesound.org/people/Qvantor/sounds/882286/", "Bomb falling whistle", "Qvantor"),
  freesound("kazoo", "Funny", 44699, 1644, "https://freesound.org/people/Saltbearer/sounds/506308/", "Kazoo excess", "Saltbearer"),
  bsb("oogah", "Funny", 21654, 1110, "oogah-horn-2-s2541.html", "Oogah horn #2"),
  bsb("ouch", "Funny", 13152, 575, "cry-of-pain-s2361.html", "Cry of Pain", { by: "Dorian CLAIR" }),
  bsb("party-horn", "Funny", 23876, 907, "party-horn-1-s1553.html", "Party horn #1"),
  bsb("pop", "Funny", 8505, 277, "balloon-burst-s0551.html", "Balloon: burst"),
  bsb("punch", "Funny", 8219, 275, "punches-s0444.html", "Punch #2"),
  bsb("skrrt", "Funny", 35690, 2142, "screeching-tires-1-s2368.html", "Screeching Tires #1", { by: "Dorian CLAIR" }),
  bsb("slap", "Funny", 7870, 240, "slaps-s0597.html", "Slaps"),
  freesound("slide-whistle", "Funny", 29018, 1800, "https://freesound.org/people/Qvantor/sounds/882282/", "Slide whistle up and down", "Qvantor"),
  oga("slip", "Funny", 28554, 1233, "https://opengameart.org/content/various-sound-effects-0", "Slip on ice", "Spring Spring (Julie Damsgaard)"),
  bsb("slurp", "Funny", 17903, 700, "straw-end-of-glass-s0508.html", "Straw, end of glass"),
  bsb("sneeze", "Funny", 21198, 1072, "woman-sneezing-s3439.html", "Woman sneezing"),
  bsb("splash", "Funny", 54972, 2620, "splash-big-1-s1519.html", "Splash, Big #1"),
  oga("splat", "Funny", 16776, 551, "https://opengameart.org/content/various-sound-effects-0", "Splat", "Spring Spring (Julie Damsgaard)"),
  bsb("thud", "Funny", 24973, 1410, "body-fall-1-s2452.html", "Body Fall #1"),
  bsb("vomit", "Funny", 29465, 1690, "man-vomiting-2-s2497.html", "Man vomiting #2", { offAtFirst: true }),
  bsb("whip", "Funny", 19320, 950, "complete-whip-1-s2961.html", "Complete whip #1"),
  freesound("whoopee", "Funny", 24884, 910, "https://freesound.org/people/FlashTrauma/sounds/398284/", "Whoopee cushion", "FlashTrauma"),
  bsb("whoosh", "Funny", 18131, 640, "whoosh-3-s1795.html", "Whoosh #3"),
  freesound("yeet", "Funny", 26481, 1110, "https://freesound.org/people/KeenanAXQuinn/sounds/586894/", "Saying yeet", "KeenanAXQuinn"),
  oga("alert", "Game", 8860, 465, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_alarm_loop6.wav", "Juhani Junkala"),
  bsb("boom", "Game", 6762, 180, "explosion-2-s1808.html", "Explosion #2"),
  oga("coin", "Game", 7994, 209, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_coin_double1.wav", "Juhani Junkala"),
  kenney("coins", "Game", 28382, 802, "RPG Audio", "handleCoins.ogg"),
  kenney("combo-breaker", "Game", 33819, 1587, "Voiceover Pack: Fighter", "combo_breaker.ogg"),
  kenney("congratulations", "Game", 26704, 1296, "Voiceover Pack", "Female/congratulations.ogg"),
  kenney("correct", "Game", 6446, 290, "Interface Sounds", "confirmation_001.ogg"),
  made("creeper", "Game", 36181, 1680, "Fuse hiss then bang", FUSE_THEN_BANG),
  oga("dead", "Game", 38802, 2070, "https://opengameart.org/content/8bit-death-whirl", "8bit death whirl", "Fupi"),
  kenney("dice", "Game", 14918, 632, "Casino Audio", "dice-throw-1.ogg"),
  oga("error", "Game", 11326, 321, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_sounds_error9.wav", "Juhani Junkala"),
  kenney("fight", "Game", 18218, 790, "Voiceover Pack: Fighter", "fight.ogg"),
  kenney("fire-in-the-hole", "Game", 26519, 1371, "Voiceover Pack", "Male/war_fire_in_the_hole.ogg"),
  made("flashbang", "Game", 22181, 2895, "Bang then ringing ears", BANG_THEN_RINGING),
  kenney("flawless", "Game", 37045, 1809, "Voiceover Pack: Fighter", "flawless_victory.ogg"),
  kenney("game-over", "Game", 22727, 822, "Music Jingles", "jingles_NES11.ogg"),
  kenney("game-over-voice", "Game", 35608, 1715, "Voiceover Pack: Fighter", "game_over.ogg"),
  kenney("go-go-go", "Game", 21662, 972, "Voiceover Pack", "Male/war_go_go_go.ogg"),
  bsb("gunshot", "Game", 20570, 1230, "shot-in-357-magnum-9-mm-s0438.html", ".357 Magnum shot", { offAtFirst: true }),
  oga("hit", "Game", 7576, 114, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_damage_hit3.wav", "Juhani Junkala"),
  kenney("hitmarker", "Game", 5434, 117, "Impact Sounds", "impactMetal_light_002.ogg"),
  kenney("hurry-up", "Game", 15962, 711, "Voiceover Pack", "Female/hurry_up.ogg"),
  oga("jump", "Game", 10144, 277, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_movement_jump7.wav", "Juhani Junkala"),
  kenney("laser", "Game", 24473, 1280, "Digital Audio", "laser1.mp3"),
  kenney("level-up", "Game", 22862, 839, "Music Jingles", "jingles_NES12.ogg"),
  oga("magic", "Game", 35211, 1599, "https://opengameart.org/content/magic-spell-sfx", "Magic Spell SFX", "JaggedStone"),
  kenney("medic", "Game", 15246, 657, "Voiceover Pack", "Male/war_medic.ogg"),
  kenney("mission-complete", "Game", 24994, 1253, "Voiceover Pack", "Male/mission_completed.ogg"),
  kenney("mission-failed", "Game", 21593, 1107, "Voiceover Pack", "Male/mission_failed.ogg"),
  kenney("new-highscore", "Game", 22689, 1116, "Voiceover Pack", "Female/new_highscore.ogg"),
  kenney("power-up", "Game", 18736, 1050, "Digital Audio", "powerUp1.mp3"),
  kenney("question", "Game", 8105, 491, "Interface Sounds", "question_001.ogg"),
  kenney("ready-go", "Game", 25578, 1448, "Voiceover Pack", "Male/ready.ogg and Male/go.ogg"),
  bsb("reload", "Game", 16223, 442, "pistol-cocking-4-s1987.html", "Pistol, Cocking #4", { offAtFirst: true }),
  kenney("reloading", "Game", 18695, 882, "Voiceover Pack", "Male/war_reloading.ogg"),
  kenney("sudden-death", "Game", 30612, 1375, "Voiceover Pack: Fighter", "sudden_death.ogg"),
  kenney("teleport", "Game", 11027, 351, "Digital Audio", "phaseJump1.mp3"),
  oga("victory", "Game", 9920, 280, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_sounds_fanfare2.wav", "Juhani Junkala"),
  kenney("wrong", "Game", 12044, 330, "Interface Sounds", "error_006.ogg"),
  oga("xp", "Game", 12195, 394, "https://opengameart.org/content/512-sound-effects-8-bit-style", "sfx_sounds_powerup8.wav", "Juhani Junkala"),
  kenney("you-lose", "Game", 32414, 1384, "Voiceover Pack: Fighter", "you_lose.ogg"),
  kenney("you-win", "Game", 25518, 1164, "Voiceover Pack: Fighter", "you_win.ogg"),
  kenney("zap", "Game", 18511, 902, "Digital Audio", "zap1.mp3"),
  bsb("baa", "Animals", 16330, 842, "sheep-1-s2343.html", "Sheep #1"),
  bsb("chicken", "Animals", 48791, 3219, "annoyed-hen-s0453.html", "Annoyed Hen"),
  bsb("donkey", "Animals", 106450, 6691, "donkey-braying-1-s1549.html", "Donkey, braying #1"),
  bsb("duck", "Animals", 11451, 460, "ducks-s0276.html", "Ducks"),
  bsb("goat", "Animals", 27748, 1240, "bleating-goat-1-s0279.html", "Bleating Goat #1"),
  bsb("horse", "Animals", 31114, 1700, "neighing-of-a-horse-1-s0284.html", "Neighing of a Horse #1"),
  bsb("meow", "Animals", 49739, 2890, "meow-cat-1-s1889.html", "Meow cat #1"),
  bsb("moo", "Animals", 39948, 2220, "cow-moos-2-s2382.html", "Cow moos #2"),
  bsb("rooster", "Animals", 40629, 2380, "song-of-rooster-s0283.html", "Rooster Song"),
  bsb("woof", "Animals", 29550, 1294, "barking-of-a-spitz-s0682.html", "Barking of a Spitz"),
  bsb("bell", "Music", 38846, 2943, "bronze-bell-1-s2703.html", "Bronze bell #1"),
  freesound("braam", "Music", 118168, 6000, "https://freesound.org/people/unfa/sounds/647712/", "Braam", "unfa"),
  freesound("cowbell", "Music", 10755, 265, "https://freesound.org/people/RP1312/sounds/350709/", "Cowbell tic 01", "RP1312"),
  bsb("crash", "Music", 63682, 4000, "cymbale-16-1-s2311.html", 'Cymbale 16" #1'),
  made(
    "drop",
    "Music",
    49183,
    2481,
    "Bass drop",
    "Put together for ShowSteward from CC0 recordings: a bass drum, and an organ pedal sliding down. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE), Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL)",
  ),
  made(
    "dundundun",
    "Music",
    75877,
    3416,
    "Dun dun dun sting",
    "Put together for ShowSteward from CC0 recordings: brass, strings, timpani and cymbal. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  kenney("fanfare", "Music", 14915, 605, "Music Jingles", "jingles_SAX10.ogg"),
  bsb("gong", "Music", 80083, 6000, "gong-strong-1-s1483.html", "Gong, strong #1"),
  made(
    "hallelujah",
    "Music",
    103759,
    6088,
    "Hallelujah, from Handel's Messiah",
    "Put together for ShowSteward from CC0 recordings: singers, with a pipe organ, trumpet and timpani. From Hallelujah Chorus voice parts by Maarten van Leer and Susanne Hummel (https://archive.org/details/SopranoHallelujahChorusHndel), Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL), VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  freesound("heavenly", "Music", 80079, 4848, "https://freesound.org/people/armandem/sounds/825228/", "Choir Hum Loop for Game Loot", "armandem"),
  bsb("reveille", "Music", 88617, 5900, "bugle-awake-morning-call-s3263.html", "Bugle Awake for Morning Call"),
  made(
    "sad-violin",
    "Music",
    133865,
    4892,
    "Sad violin phrase",
    "Put together for ShowSteward from CC0 recordings: a solo violin over cellos. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  bsb("sleigh-bells", "Music", 84825, 3950, "bells-of-santa-claus-s0585.html", "Bells of Santa Claus #1"),
  bsb("sparkle", "Music", 43742, 2142, "chimes-dream-1-s2079.html", 'Chimes "Dream" #1'),
  made(
    "sus",
    "Music",
    47381,
    2024,
    "Suspicious sting",
    "Put together for ShowSteward from CC0 recordings: plucked cellos, bassoon and violins. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  made(
    "suspense",
    "Music",
    86294,
    3848,
    "Suspense swell",
    "Put together for ShowSteward from CC0 recordings: cellos, violins, a timpani roll and cymbal. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  kenney("ta-da", "Music", 10687, 462, "Music Jingles", "jingles_PIZZA16.ogg"),
  made(
    "thinking",
    "Music",
    158172,
    8428,
    "Thinking music",
    "Put together for ShowSteward from CC0 recordings: plucked cellos, marimba and glockenspiel. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  bsb("triangle", "Music", 53734, 3500, "triangle-1-s1687.html", "Triangle #1"),
  made(
    "wasted-sting",
    "Music",
    54578,
    2440,
    "Slow-motion fall sting",
    "Put together for ShowSteward from CC0 recordings: a gong, a bass drum, brass and cellos sliding down. From VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE)",
  ),
  bsb("caw", "Spooky", 10698, 342, "crow-1-s2764.html", "Crow #1"),
  bsb("door-creak", "Spooky", 29789, 1305, "creaking-door-s0302.html", "Creaking Door #1"),
  oga("evil-laugh", "Spooky", 44643, 2544, "https://opengameart.org/content/evil-laugh", "Evil laugh", "AntumDeluge"),
  bsb("evil-laugh-long", "Spooky", 64895, 3542, "delirious-laughter-3-s2093.html", "Delirious Laughter #3"),
  bsb("heartbeat", "Spooky", 43992, 4400, "heart-beat-s0218.html", "Heart Beat"),
  oga("jumpscare", "Spooky", 54375, 3445, "https://opengameart.org/content/jumpscare-sound", "Jumpscare sound", "Orcblood Finegold"),
  oga("scream", "Spooky", 20778, 1048, "https://opengameart.org/content/female-scream-1", "Female scream 1", "Nocturnal_Vanguard"),
  oga("spooky", "Spooky", 32565, 1901, "https://opengameart.org/content/oooooooooooooo", "OoOoOoOoOoOoOo", "Nocturnal_Vanguard"),
  bsb("spooky-flute", "Spooky", 92217, 6150, "ghost-on-the-flute-1-s2054.html", "Ghost on the Flute #1"),
  bsb("storm", "Spooky", 121976, 6600, "rain-and-storm-s0124.html", "Rain and Thunder #1"),
  bsb("thunder", "Spooky", 94244, 6550, "thunder-3-s3114.html", "Thunder #3"),
  bsb("toll", "Spooky", 72471, 5000, "bell-1-o-clock-s3446.html", "Bell 1 O'clock"),
  bsb("alarm-clock", "Things", 141425, 5300, "mechanical-alarm-clock-short-ring-s1373.html", "Mechanical alarm clock, short ring"),
  bsb("boxing-bell", "Things", 64156, 4700, "boxing-bell-1-s1926.html", "Boxing bell #1"),
  bsb("buzzer", "Things", 29064, 975, "buzzer-4-s1586.html", "Buzzer #4"),
  bsb("camera", "Things", 12397, 450, "triggering-camera-s0307.html", "Triggering camera", { by: "DenisChardonnet" }),
  freesound("cha-ching", "Things", 38122, 1408, "https://freesound.org/people/modusmogulus/sounds/794903/", "Cash register imitation", "modusmogulus"),
  bsb("cork", "Things", 8217, 280, "champagne-cork-2-s0648.html", "Champagne cork #2"),
  commons("dial-up", "Things", 162472, 9500, "Dial_up_connection_(short).oga", "Dial up connection (short)", "ezwa (via pdsounds.org)"),
  bsb("ding", "Things", 32026, 2400, "counter-bell-s0479.html", "Counter bell #1"),
  bsb("doorbell", "Things", 44646, 3383, "shop-doorbell-chime-s3588.html", "Shop doorbell chime"),
  bsb("feedback", "Things", 30914, 2855, "megaphone-larsen-5-s3143.html", "Megaphone, Larsen #5", { offAtFirst: true, volumePercent: 30 }),
  bsb("glass-break", "Things", 46687, 1897, "glass-burst-s0148.html", "Glass Burst"),
  bsb("knock", "Things", 19138, 1070, "door-knock-s0095.html", "Door Knock"),
  bsb("phone", "Things", 36992, 1845, "fixed-telephone-ring-3-s0252.html", "Fixed telephone ring #3"),
  made(
    "shutdown",
    "Things",
    47183,
    1987,
    "Power-down sound",
    "Put together for ShowSteward from CC0 recordings: an organ chord sliding down, then a screen switching off. From Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL), https://bigsoundbank.com/cathode-screen-off-1-s1783.html",
  ),
  bsb("siren", "Things", 81527, 4950, "ambulance-siren-1-s1463.html", "Ambulance, 3 Ton Siren"),
  bsb("smoke-alarm", "Things", 24170, 2900, "smoke-detector-alarm-s0800.html", "Smoke detector alarm"),
  bsb("static", "Things", 13970, 400, "zapping-s2134.html", "Zapping"),
  bsb("tick-tock", "Things", 64156, 4920, "clock-s0007.html", "Clock"),
  bsb("train-whistle", "Things", 35598, 2101, "train-whistle-foley-1-s3315.html", "Train whistle, foley #1"),
  bsb("typewriter", "Things", 57010, 4170, "typewriter-s1065.html", "Typewriter #1"),
  bsb("typewriter-ding", "Things", 26513, 1953, "typewriter-bell-s2844.html", "Typewriter, Bell #1"),
  bsb("whistle", "Things", 28244, 1400, "plastic-whistle-s1017.html", "Plastic Whistle #1"),
];
