/**
 * The starter music (S-M10): 61 CC0 lo-fi tracks that ship inside ShowSteward, in
 * built-in-assets/starter-music, and play from the music library as "ShowSteward starter music". The owner listened
 * to every one and chose them; their pages say CC0 1.0. This list is the source of truth for what ships: the
 * manifest test (packages/core/src/music-folders/starter.int.test.ts) checks every entry against its file (there,
 * exactly this size, with these tags) and that no other file is in the folder. About's credits list them all, and so
 * do THIRD-PARTY-NOTICES.md and built-in-assets/SOURCES.md.
 *
 * How they were made (2026-12-23, with the FFmpeg that ships): from the file the owner chose (WAV or FLAC where the
 * page gave one), a plain change of volume to -18 LUFS, held back where that would take a peak past -1 dBTP (no
 * limiter or compressor), then Ogg Opus at 96 kbit/s, 48 kHz stereo, with the title, artist, album "ShowSteward
 * starter music", album artist "Various artists", track number and genre "Lo-fi" written in, and every other tag
 * taken out. The player still measures each track as it plays when levelling is on.
 */

import { STARTER_MUSIC_NAME } from "./music.js";

/** One starter track. `file` is its name in built-in-assets/starter-music. */
export interface StarterMusicTrack {
  /** Its place, 1 to 61: the track number in its tags. */
  readonly n: number;
  readonly file: string;
  readonly title: string;
  readonly artist: string;
  /** Where it was found: the track's own page, or the album's when the album page is all there is. */
  readonly page: string;
  /** As its page states it. */
  readonly licence: "CC0 1.0";
  readonly durationMs: number;
  readonly bytes: number;
}

/** The album every starter track is tagged with, and its album artist. */
export const STARTER_MUSIC_ALBUM = STARTER_MUSIC_NAME;
export const STARTER_MUSIC_ALBUM_ARTIST = "Various artists";
export const STARTER_MUSIC_LICENCE_URL = "https://creativecommons.org/publicdomain/zero/1.0/";

const track = (n: number, file: string, title: string, artist: string, page: string, durationMs: number, bytes: number): StarterMusicTrack => ({
  n,
  file,
  title,
  artist,
  page,
  licence: "CC0 1.0",
  durationMs,
  bytes,
});

export const STARTER_MUSIC_TRACKS: readonly StarterMusicTrack[] = [
  track(
    1,
    "01-busking-in-the-sunlight.opus",
    "Busking In the SunLight",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/city-slacker/busking-in-the-sunlight/",
    262687,
    2642132,
  ),
  track(2, "02-bus-stop.opus", "Bus Stop", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/city-slacker/bus-stop/", 196303, 2344316),
  track(
    3,
    "03-nowhere-to-be-nothing-to-do.opus",
    "Nowhere To Be, Nothing To Do",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/city-slacker/nowhere-to-be-nothing-to-do/",
    217543,
    3249700,
  ),
  track(4, "04-day-trips.opus", "Day Trips", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/city-slacker/day-trips/", 183943, 2411333),
  track(
    5,
    "05-studio-apartment.opus",
    "Studio Apartment",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/city-slacker/studio-apartment/",
    197023,
    2603778,
  ),
  track(
    6,
    "06-blue-skies.opus",
    "Blue Skies",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/",
    175567,
    2142389,
  ),
  track(
    7,
    "07-laundry-on-the-wire.opus",
    "Laundry On The Wire",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/laundry-on-the-wiremp3/",
    179959,
    1950528,
  ),
  track(8, "08-winter-blues.opus", "Winter Blues", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/winter-lofi/winter-blues/", 223447, 3046831),
  track(9, "09-snow-drift.opus", "Snow Drift", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/winter-lofi/snow-drift/", 173599, 2263901),
  track(10, "10-kids.opus", "Kids", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/spring-at-last-lofi-tape/kids/", 194623, 2572943),
  track(
    11,
    "11-come-again.opus",
    "Come Again",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/busted-guitar-lofi-edit/come-again/",
    182959,
    2396760,
  ),
  track(12, "12-roof-tops.opus", "Roof Tops", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/roof-tops/", 214447, 2873924),
  track(
    13,
    "13-washed-up.opus",
    "Washed Up",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/ocean-memory-lo-fi-chill/washed-up/",
    234607,
    3060136,
  ),
  track(
    14,
    "14-feeling-human-again.opus",
    "Feeling Human Again",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/spring-woke-me-up/feeling-human-again/",
    230839,
    3249896,
  ),
  track(15, "15-happy-sadie.opus", "Happy Sadie", "Loyalty Freak Music", "https://loyaltyfreakmusic.com/album/chill-for-real/", 147007, 1913274),
  track(
    16,
    "16-soft-as-a-dry-pillow.opus",
    "Soft as a dry pillow",
    "Loyalty Freak Music",
    "https://loyaltyfreakmusic.com/album/chill-for-real/",
    182407,
    2418667,
  ),
  track(
    17,
    "17-sweet-you.opus",
    "Sweet You",
    "Loyalty Freak Music",
    "https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_01_Sweet_You/",
    160007,
    2065380,
  ),
  track(
    18,
    "18-sweet-me.opus",
    "Sweet Me",
    "Loyalty Freak Music",
    "https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_07_Sweet_Me/",
    201007,
    2569116,
  ),
  track(
    19,
    "19-beach.opus",
    "Beach",
    "Loyalty Freak Music",
    "https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_08_Beach/",
    161007,
    1812746,
  ),
  track(20, "20-sleepy-head.opus", "Sleepy Head", "Tsorthan Grove", "https://opengameart.org/content/sleepy-head", 235232, 3724462),
  track(21, "21-imaginary-friend.opus", "Imaginary Friend", "Tsorthan Grove", "https://opengameart.org/content/imaginary-friend-0", 205495, 2701764),
  track(22, "22-echoes-of-yesterday.opus", "Echoes of Yesterday", "Tsorthan Grove", "https://opengameart.org/content/echoes-of-yesterday", 215882, 2850179),
  track(23, "23-sleepy-little-mouse.opus", "Sleepy Little Mouse", "Tsorthan Grove", "https://opengameart.org/content/sleepy-little-mouse", 180006, 2490647),
  track(24, "24-lofi-jam.opus", "Lofi Jam", "John Bartmann", "https://freemusicarchive.org/music/John_Bartmann/moody-beats/lofi-jam/", 203959, 2999733),
  track(25, "25-tape-it.opus", "Tape It", "iamoneabe", "https://opengameart.org/content/tape-it", 320007, 3707181),
  track(26, "26-all-night-road.opus", "All Night Road", "iamoneabe", "https://opengameart.org/content/all-night-road", 184622, 2626145),
  track(27, "27-8-bit-lofi.opus", "8 Bit Lofi", "ThePixel", "https://opengameart.org/content/8-bit-lofi", 222772, 3058938),
  track(28, "28-chill-lofi-inspired.opus", "Chill lofi inspired", "omfgdude", "https://opengameart.org/content/chill-lofi-inspired", 125155, 1599103),
  track(29, "29-in-the-lobby.opus", "In the Lobby", "Umplix", "https://opengameart.org/content/in-the-lobby", 104754, 1576815),
  track(30, "30-lofi-music-001.opus", "Lofi music 001", "Luisalvaz", "https://commons.wikimedia.org/wiki/File:Lofi_music_001.wav", 166160, 1943949),
  track(
    31,
    "31-everything-you-ever-dreamed.opus",
    "Everything You Ever Dreamed",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/everything-you-ever-dreamed/",
    220039,
    3309432,
  ),
  track(
    32,
    "32-pretty-little-lies.opus",
    "Pretty Little Lies",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/pretty-little-lies-1/",
    209959,
    2727291,
  ),
  track(
    33,
    "33-something-in-the-air.opus",
    "Something In the Air",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/something-in-the-air/",
    131959,
    1705111,
  ),
  track(
    34,
    "34-small-towns-smaller-lives.opus",
    "Small Towns Smaller Lives",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/small-towns-smaller-lives/",
    146047,
    2058924,
  ),
  track(35, "35-mundane.opus", "Mundane", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mundane/", 158071, 1758315),
  track(
    36,
    "36-glad-to-be-stuck-inside.opus",
    "Glad To Be Stuck Inside",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/glad-to-be-stuck-insidemp3/",
    160903,
    2101472,
  ),
  track(37, "37-vintage.opus", "Vintage", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/vintagemp3/", 173959, 2498045),
  track(
    38,
    "38-morning-coffee.opus",
    "Morning Coffee",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/morning-coffee/",
    191959,
    2273555,
  ),
  track(
    39,
    "39-a-little-shade.opus",
    "A Little Shade",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/a-little-shade/",
    178543,
    2008110,
  ),
  track(
    40,
    "40-all-the-way-sad.opus",
    "All The Way Sad",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/all-the-way-sad/",
    186295,
    2591791,
  ),
  track(41, "41-ghosts.opus", "Ghosts", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ghosts-1/", 90295, 1307327),
  track(
    42,
    "42-shut-up-or-shut-in.opus",
    "Shut up, or shut in",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/shut-up-or-shut-in/",
    119959,
    1688845,
  ),
  track(43, "43-whatever.opus", "Whatever", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/whatever-2/", 236959, 3383074),
  track(44, "44-yesterday.opus", "Yesterday", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/yesterday-1/", 150799, 1983471),
  track(
    45,
    "45-letting-go-of-the-past.opus",
    "Letting Go Of The Past",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/letting-go-of-the-past/",
    179575,
    2446035,
  ),
  track(46, "46-cellar-door.opus", "Cellar Door", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/cellar-door/", 132367, 1837028),
  track(
    47,
    "47-you-loved-me-once.opus",
    "You Loved Me Once",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/you-loved-me-once/",
    182359,
    2332685,
  ),
  track(48, "48-puppy-love.opus", "Puppy Love", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/puppy-love/", 149959, 2091009),
  track(49, "49-clouds.opus", "Clouds", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/clouds-7/", 229663, 2836167),
  track(
    50,
    "50-busted-jazz.opus",
    "Busted Jazz",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/busted-jazz-1/",
    149287,
    2041363,
  ),
  track(51, "51-autumn.opus", "Autumn", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/autumn/", 169807, 2346586),
  track(
    52,
    "52-mixed-signals.opus",
    "Mixed Signals",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mixed-signals/",
    109327,
    1241082,
  ),
  track(53, "53-new-shoes.opus", "New Shoes", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/new-shoes/", 155959, 2241609),
  track(
    54,
    "54-foggy-headed.opus",
    "Foggy Headed",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/foggy-headed/",
    246367,
    2920249,
  ),
  track(55, "55-ramen.opus", "Ramen", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ramenmp3/", 112903, 1789035),
  track(
    56,
    "56-happy-but-a-little-off.opus",
    "Happy, but a little off",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/happy-but-a-little-off/",
    117295,
    1680265,
  ),
  track(57, "57-static.opus", "Static", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/static-1/", 149095, 2322634),
  track(
    58,
    "58-creature-comforts.opus",
    "Creature Comforts",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/creature-comforts/",
    174823,
    2419204,
  ),
  track(
    59,
    "59-not-it-lofi.opus",
    "Not It (Lofi)",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/not-it-lofimp3/",
    177343,
    2374750,
  ),
  track(60, "60-plants.opus", "Plants", "HoliznaCC0", "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/plantsmp3/", 232543, 3042345),
  track(
    61,
    "61-seasons-change.opus",
    "Seasons Change",
    "HoliznaCC0",
    "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/seasons-change/",
    135487,
    1890272,
  ),
];
