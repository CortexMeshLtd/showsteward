# Built-in media

The files ShowSteward ships. Each one is listed in `packages/core/src/assets/built-in.ts` under its asset id (its file name here), with its credits and licence; that list is the source of truth, and the manifest test checks every entry against its file. Files sit flat in this folder because an asset id cannot contain a folder. In an installed copy this folder is the `built-in-assets` resource, and the Core is told where it is by `SHOWSTEWARD_BUILT_IN_ASSETS_DIR`.

## Fonts

Downloaded from the google/fonts repository on 2026-12-17 and not modified; only the file names were changed to fit asset ids. Both are under the SIL Open Font Licence 1.1, whose text must travel with the fonts: it is here as `bungee-OFL.txt` and `nunito-OFL.txt`, exactly as it came.

| File | Font | From | Copyright |
|---|---|---|---|
| bungee.ttf | Bungee Regular, version 2.000 (one weight, 400) | google/fonts `ofl/bungee/Bungee-Regular.ttf` | Copyright 2023 The Bungee Project Authors (https://github.com/djrrb/Bungee) |
| nunito.ttf | Nunito, version 3.602, variable (weights 200 to 1000) | google/fonts `ofl/nunito/Nunito[wght].ttf` | Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito) |
| nunito-italic.ttf | Nunito Italic, version 3.602, variable (weights 200 to 1000) | google/fonts `ofl/nunito/Nunito-Italic[wght].ttf` | Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito) |

The themes' other fonts came from Fontsource's npm packages (`@fontsource/<font>`) on 2026-12-28 and are not modified; only the file names were changed. Only the weights a theme uses are here, each as two files: `-latin` for Western Europe and `-latin-ext` for the rest of the Latin letters. All are under the SIL Open Font Licence 1.1, each with its text beside it as `<font>-OFL.txt`. `packages/core/src/assets/theme-fonts.ts` has their makers and copyright lines.

| Files | Font | Version | Weights |
|---|---|---|---|
| alegreya-sans-* | Alegreya Sans | 6.0.1 | 700, 800 |
| alegreya-sans-sc-* | Alegreya Sans SC | 6.0.1 | 700 |
| almendra-* | Almendra | 6.0.0 | 700 |
| baloo-2-* | Baloo 2 | 6.0.1 | 600, 700, 800 |
| barlow-condensed-* | Barlow Condensed | 6.0.1 | 600, 700, 800 |
| fugaz-one-* | Fugaz One | 6.0.0 | 400 |
| jolly-lodger-* | Jolly Lodger | 6.0.0 | 400 |
| kanit-* | Kanit | 6.0.1 | 500, 500 italic, 600 italic |
| lilita-one-* | Lilita One | 6.0.0 | 400 |
| metamorphous-* | Metamorphous | 6.0.0 | 400 |
| patrick-hand-* | Patrick Hand | 6.0.1 | 400 |
| saira-semi-condensed-* | Saira Semi Condensed | 6.0.1 | 600, 700 |
| saira-stencil-one-* | Saira Stencil One | 6.0.1 | 400 |
| sniglet-* | Sniglet | 6.0.0 | 800 |
| vt323-* | VT323 | 6.0.1 | 400 |

## Sounds

These 19 are what alerts, commands and templates use from the start. Every one is a CC0 recording, or is put together only from CC0 recordings. They replaced sounds generated with Stable Audio 3 on 2026-12-24, under the same file names, so nothing that uses them had to change.

The recordings are from [BigSoundBank](https://bigsoundbank.com) (Joseph Sardin), some from Freesound, and two open libraries of real instruments by Versilian Studios: [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) and the [Versilian Community Sample Library](https://github.com/sgossner/VCSL), both CC0 1.0. Every recording used is listed, with a saved copy of its licence page, in the evidence Cortex Mesh Ltd keeps (`docs/v2/evidence/audio-licences` in its private repository).

| File | What it is | From | Length |
|---|---|---|---|
| slide-whistle.ogg | Put together: an ocarina, its pitch slid up and down | Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL) | 1.7 s |
| sad-trombone.ogg | Put together: a tenor trombone | VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | 3.3 s |
| rimshot.ogg | Put together: snare drums, a tom and a small cymbal | https://bigsoundbank.com/snare-drum-1-s2304.html, https://bigsoundbank.com/bass-tom-1-s2338.html, https://bigsoundbank.com/cymbale-8-1-s2320.html, https://bigsoundbank.com/snare-drum-3-s2306.html | 1.6 s |
| ticket-booth.ogg | Put together: a ticket torn from a calculator, then a counter bell | https://bigsoundbank.com/old-calculator-ticket-2-s3286.html, https://bigsoundbank.com/counter-bell-s0479.html | 0.9 s |
| soft-chime.ogg | Put together: harp and glockenspiel | VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | 2.7 s |
| coin-drop.ogg | Coin in cup #1, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/coin-in-cup-1-s0339.html | 0.7 s |
| ta-da.ogg | Put together: trumpets, horn, trombone, tuba, violins, timpani and cymbal | VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | 1.8 s |
| fanfare.ogg | Put together: trumpets, horn, trombone, tuba, timpani and cymbal | VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | 2.1 s |
| curtain-up.ogg | Put together: harp, violins and cymbal | VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | 2.3 s |
| applause.ogg | Applause 1.WAV, by Sandermotions (Freesound), recorded in De Doelen, Rotterdam | https://freesound.org/people/Sandermotions/sounds/277022/ | 4.4 s |
| crowd-arrives.ogg | Put together: lots of feet running in, then a small crowd cheering | https://freesound.org/people/martian/sounds/200185/, https://freesound.org/people/jayfrosting/sounds/333404/ | 4.5 s |
| crowd-cheer.ogg | Put together: teenagers cheering, with applause behind | https://bigsoundbank.com/shouts-and-applauses-of-teens-2-s0237.html, https://bigsoundbank.com/applause-600-people-s0021.html | 3.6 s |
| whistle.ogg | Train whistle, foley #2, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/train-whistle-foley-2-s3316.html | 2.4 s |
| airhorn.ogg | Gas fog horn #2, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/gas-fog-horn-2-s1049.html | 1.1 s |
| whoosh.ogg | Whoosh #4, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/whoosh-4-s1796.html | 0.5 s |
| boing.ogg | Boing cartoon #4, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/boing-cartoon-4-s2280.html | 1.1 s |
| party-pop.ogg | Put together: a cap gun, then chimes | https://bigsoundbank.com/firecracker-gun-1-s1997.html, https://bigsoundbank.com/chimes-dream-3-s2081.html | 0.9 s |
| clown-horn.ogg | Trumpet horn for bike #1, by Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/trumpet-horn-for-bike-1-s0972.html | 1.3 s |
| whoopee.ogg | Bad Chili Fart.wav, by deleted_user (Freesound) | https://freesound.org/people/deleted_user_1391979/sounds/94989/ | 1.1 s |

Each was trimmed and faded, with its peak at -3 dBFS or lower: a new sound is no louder than the one it replaced, or than -16 LUFS if that one was quieter. The owner listened to all of them on 2026-12-24, kept 24 of the 28 and picked new versions of the other four (crowd-arrives, applause, whoopee and #hallelujah). If a file is replaced, update its `bytes` and `durationMs` in built-in.ts (the manifest test says what the new file holds).

## Starter sounds

The 170 `starter-*.ogg` files are sounds the streamer can add to Sounds; none is added by itself. Each has one line in `packages/core/src/assets/starter-sounds.ts` with its group, size, length and credits. All are CC0, or put together from CC0 recordings. They come from BigSoundBank (Joseph Sardin, with four by Denis Chardonnet and Dorian Clair); Kenney's packs, as Kenney mirrors them on OpenGameArt, and Impact Sounds from kenney.nl; Juhani Junkala's 512 sound effects pack and six other makers on OpenGameArt; uploaders on Freesound (downloaded on 2026-12-22 with the owner signed in; each page says "Creative Commons 0"); and Wikimedia Commons. #hallelujah is public domain instead: a 1916 recording, tagged {{PD-US}} on Commons. Ten were made for ShowSteward: eight short stings made with Stable Audio 3 on the owner's computer (the owner confirmed its output may ship), and #creeper and #flashbang, each put together from two CC0 BigSoundBank recordings. The research is in `docs/v2/archive/research/21-cc0-sounds.md`, and the third batch ("the obvious ones", decision 66) followed the owner's list of obvious sounds. Credit is not required by CC0; it is kept here and in the app anyway. The Freesound titles are the sound names as given in each download's file name.

How they were prepared, on 2026-12-22, with FFmpeg: each file was checked by measurement for length, peak, loudness, silence at either end, clipping, DC offset and noise; the leading and trailing silence was trimmed; long files were cut to one hit or a few seconds as the table says; a 20 Hz high-pass removed any DC offset; a few ms fade-in and a short fade-out (longer where a file was cut mid-sound) stop clicks; then each was peak-normalised to -3 dBFS (within 0.25 dB, checked after encoding) and saved as 48 kHz stereo Ogg Vorbis (quality 6) with the metadata removed, to match the files above. The Kenney jingles were chosen by measuring each one's notes (see the notes under the table). Nobody has listened to these yet: every check was by measurement only.

| File | #name | Group | Page title or file | Page | Author | Licence as stated on the page | Trimmed; final length |
|---|---|---|---|---|---|---|---|
| starter-airhorn.ogg | #airhorn | Reactions | Gas fog horn #1 | https://bigsoundbank.com/gas-fog-horn-1-s1048.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.4 s |
| starter-applause.ogg | #applause | Reactions | Applause about 25-50 people #1 | https://bigsoundbank.com/applause-about-25-50-people-1-s0812.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 8.5 s |
| starter-aww.ogg | #aww | Reactions | small audience pity moan | https://freesound.org/people/phmiller42/sounds/124996/ | phmiller42 (Freesound) | "Creative Commons 0" | silence trimmed; 2.0 s |
| starter-bassboom.ogg | #bassboom | Reactions | basic trailer boom impact | https://freesound.org/people/harrisonlace/sounds/816376/ | harrisonlace (Freesound) | "Creative Commons 0" | cut to 2.5 s (of 6.9 s), faded out; 2.5 s |
| starter-bleep.ogg | #bleep | Reactions | Censor beep #1 | https://bigsoundbank.com/censor-beep-s0342.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.1 s |
| starter-boo.ogg | #boo | Reactions | Small Crowd - Expression - Boo | https://freesound.org/people/Nox_Sound/sounds/752707/ | Nox_Sound (Freesound) | "Creative Commons 0" | silence trimmed; 2.1 s |
| starter-cheer.ogg | #cheer | Reactions | Crowd cheer 1 | https://freesound.org/people/Krizin/sounds/651643/ | Krizin (Freesound) | "Creative Commons 0" | kept whole, faded in and out (it starts and ends mid-cheer); 3.6 s |
| starter-crickets.ogg | #crickets | Reactions | Field cricket | https://bigsoundbank.com/field-cricket-s1020.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to the first 5 s (of 37 s), faded out; 5.0 s |
| starter-djhorn.ogg | #djhorn | Reactions | DJ Airhorn | https://freesound.org/people/neopolitansixth/sounds/547020/ | neopolitansixth (Freesound) | "Creative Commons 0" | silence trimmed; 3.2 s |
| starter-gasp.ogg | #gasp | Reactions | Crowd gasp | https://freesound.org/people/RadioCounseling/sounds/635110/ | RadioCounseling (Freesound) | "Creative Commons 0" | quiet tail and a breath at 1.5 s cut; 1.3 s |
| starter-golfclap.ogg | #golfclap | Reactions | Three people clap, clearly unimpressed | https://freesound.org/people/mattheos/sounds/116769/ | mattheos (Freesound) | "Creative Commons 0" | cut to 4.1 s (of 18.4 s), faded out; 4.1 s |
| starter-huh.ogg | #huh | Reactions | Huh 5 | https://freesound.org/people/Sadiquecat/sounds/812300/ | Sadiquecat (Freesound) | "Creative Commons 0" | silence trimmed; 0.3 s |
| starter-idea.ogg | #idea | Reactions | Idea #1 | https://bigsoundbank.com/idea-1-s1398.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.1 s |
| starter-kiss.ogg | #kiss | Reactions | Kiss #1 | https://bigsoundbank.com/kiss-1-s2196.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.1 s |
| starter-laugh-track.ogg | #laugh-track | Reactions | Live audience laughter | https://freesound.org/people/HowardV/sounds/581528/ | HowardV (Freesound) | "Creative Commons 0" | one swell of laughter kept, 8.5 to 12.35 s of 16.4 s, faded in and out; 3.9 s |
| starter-no.ogg | #no | Reactions | No | https://freesound.org/people/allietron/sounds/269542/ | allietron (Freesound) | "Creative Commons 0" | silence trimmed; 0.5 s |
| starter-nope.ogg | #nope | Reactions | Fear - Nope nope NOPE | https://freesound.org/people/Sadiquecat/sounds/801380/ | Sadiquecat (Freesound) | "Creative Commons 0" | silence trimmed; 1.7 s |
| starter-oof.ogg | #oof | Reactions | Oof (original) | https://freesound.org/people/unfa/sounds/719053/ | unfa (Freesound) | "Creative Commons 0" | silence trimmed; 0.3 s |
| starter-ooh.ogg | #ooh | Reactions | Group Ooh 1 | https://freesound.org/people/CHallSmith/sounds/870650/ | CHallSmith (Freesound) | "Creative Commons 0" | silence trimmed; 2.8 s |
| starter-ovation.ogg | #ovation | Reactions | Applause: 300 people | https://bigsoundbank.com/applause-300-people-s0020.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to the first 6 s (of 27 s), faded out; 5.8 s |
| starter-record-scratch.ogg | #record-scratch | Reactions | Vinyl Scratch #1 | https://bigsoundbank.com/vinyl-scratch-1-s2858.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.2 s |
| starter-rimshot.ogg | #rimshot | Reactions | Ba-dum-tss | https://freesound.org/people/Vein_Adams/sounds/713649/ | Vein_Adams (Freesound) | "Creative Commons 0" | silence trimmed; 2.5 s |
| starter-sad-trombone.ogg | #sad-trombone | Reactions | Wah wah sad trombone | https://freesound.org/people/kirbydx/sounds/175409/ | kirbydx (Freesound) | "Creative Commons 0" | silence trimmed; 4.8 s |
| starter-sigh.ogg | #sigh | Reactions | Sigh by the Mouth | https://bigsoundbank.com/sigh-by-the-mouth-s1405.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 4.2 s (of 5.4 s), faded; 4.2 s |
| starter-snore.ogg | #snore | Reactions | Man Snoring | https://bigsoundbank.com/man-snoring-s0170.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one snore kept (of 13), from 28.7 s; 1.9 s |
| starter-tumbleweed.ogg | #tumbleweed | Reactions | Whistling of the Wind #2 | https://bigsoundbank.com/whistling-of-the-wind-2-s0155.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one gust, 17.5 to 21 s of 43 s, faded in and out; 3.5 s |
| starter-what.ogg | #what | Reactions | confused what? | https://freesound.org/people/Alivvie/sounds/323527/ | Alivvie (Freesound) | "Creative Commons 0" | silence trimmed; 1.4 s |
| starter-wow.ogg | #wow | Reactions | Group Wow 1 | https://freesound.org/people/CHallSmith/sounds/870653/ | CHallSmith (Freesound) | "Creative Commons 0" | silence trimmed; 2.7 s |
| starter-yawn.ogg | #yawn | Reactions | Yawn #1 | https://bigsoundbank.com/yawn-1-s1406.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | quiet end trimmed, faded out; 4.7 s |
| starter-yay.ogg | #yay | Reactions | Children cheering inside school | https://freesound.org/s/640855/ | Moulaythami (Freesound) | "Creative Commons 0" | cut to the cheer's start, 0.75 s to 3.4 s (of 7.6 s), faded out; 2.65 s |
| starter-yeah.ogg | #yeah | Reactions | Shouts and applauses of teens #1 | https://bigsoundbank.com/shouts-and-applauses-of-teens-1-s0236.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.7 s |
| starter-baby-laugh.ogg | #baby-laugh | Funny | Laughing Boy of 16 Months | https://bigsoundbank.com/laughing-boy-of-16-months-s0980.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 4.6 s (of 6.9 s), faded out; 4.6 s |
| starter-boing.ogg | #boing | Funny | Boing cartoon #1 | https://bigsoundbank.com/boing-cartoon-1-s2277.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.7 s |
| starter-bonecrack.ogg | #bonecrack | Funny | Bones cracking #2 | https://bigsoundbank.com/bones-cracking-2-s1408.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.6 s |
| starter-bonk.ogg | #bonk | Funny | Cartoon "Agogo" #3 | https://bigsoundbank.com/cartoon-agogo-3-s2263.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.7 s |
| starter-burp.ogg | #burp | Funny | Burp #1 | https://bigsoundbank.com/burp-1-s1707.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | kept whole; 0.1 s |
| starter-clang.ogg | #clang | Funny | Iron bar falls #2 | https://bigsoundbank.com/iron-bar-falls-2-s0235.html | DenisChardonnet (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.2 s |
| starter-clown-horn.ogg | #clown-horn | Funny | Bicycle Horn | https://opengameart.org/content/bicycle-horn | AntumDeluge | "License(s): CC0" | silence trimmed; 0.7 s |
| starter-crunch.ogg | #crunch | Funny | Apple crunched #2 | https://bigsoundbank.com/apple-crunched-2-s1114.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one bite kept, 1.2 s (of 8 s); 1.2 s |
| starter-fart.ogg | #fart | Funny | Farts | https://bigsoundbank.com/farts-s0866.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one fart kept (the loudest of 22), from 13.9 s; 0.3 s |
| starter-flush.ogg | #flush | Funny | Flush #5 | https://bigsoundbank.com/flush-5-s2610.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.7 s |
| starter-honk.ogg | #honk | Funny | Pneumatic horn, double #1 | https://bigsoundbank.com/pneumatic-horn-double-1-s1830.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.7 s |
| starter-incoming.ogg | #incoming | Funny | Bomb falling whistle | https://freesound.org/people/Qvantor/sounds/882286/ | Qvantor (Freesound) | "Creative Commons 0" | silence trimmed; 3.8 s |
| starter-kazoo.ogg | #kazoo | Funny | Kazoo excess | https://freesound.org/people/Saltbearer/sounds/506308/ | Saltbearer (Freesound) | "Creative Commons 0" | silence trimmed; 1.6 s |
| starter-oogah.ogg | #oogah | Funny | Oogah horn #2 | https://bigsoundbank.com/oogah-horn-2-s2541.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.1 s |
| starter-ouch.ogg | #ouch | Funny | Cry of Pain | https://bigsoundbank.com/cry-of-pain-s2361.html | Dorian CLAIR (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.6 s |
| starter-party-horn.ogg | #party-horn | Funny | Party horn #1 | https://bigsoundbank.com/party-horn-1-s1553.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.9 s |
| starter-pop.ogg | #pop | Funny | Balloon: burst | https://bigsoundbank.com/balloon-burst-s0551.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one burst kept (the loudest of 3), from 0.7 s; 0.3 s |
| starter-punch.ogg | #punch | Funny | Punch #2 | https://bigsoundbank.com/punches-s0444.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one punch kept (the loudest of 9), from 6.4 s; 0.3 s |
| starter-skrrt.ogg | #skrrt | Funny | Screeching Tires #1 | https://bigsoundbank.com/screeching-tires-1-s2368.html | Dorian CLAIR (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.1 s |
| starter-slap.ogg | #slap | Funny | Slaps | https://bigsoundbank.com/slaps-s0597.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one slap kept (the loudest of 13), from 8.4 s; 0.2 s |
| starter-slide-whistle.ogg | #slide-whistle | Funny | Slide whistle up and down | https://freesound.org/people/Qvantor/sounds/882282/ | Qvantor (Freesound) | "Creative Commons 0" | silence trimmed; 1.8 s |
| starter-slip.ogg | #slip | Funny | Slip on ice | https://opengameart.org/content/various-sound-effects-0 | Spring Spring (Julie Damsgaard) | "License(s): CC0" | silence trimmed; 1.2 s |
| starter-slurp.ogg | #slurp | Funny | Straw, end of glass | https://bigsoundbank.com/straw-end-of-glass-s0508.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one slurp kept (the loudest), 0.7 s of 9.5 s; 0.7 s |
| starter-sneeze.ogg | #sneeze | Funny | Woman sneezing | https://bigsoundbank.com/woman-sneezing-s3439.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.1 s |
| starter-splash.ogg | #splash | Funny | Splash, Big #1 | https://bigsoundbank.com/splash-big-1-s1519.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.6 s |
| starter-splat.ogg | #splat | Funny | Splat | https://opengameart.org/content/various-sound-effects-0 | Spring Spring (Julie Damsgaard) | "License(s): CC0" | silence trimmed; 0.6 s |
| starter-thud.ogg | #thud | Funny | Body Fall #1 | https://bigsoundbank.com/body-fall-1-s2452.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.4 s |
| starter-vomit.ogg | #vomit | Funny | Man vomiting #2 | https://bigsoundbank.com/man-vomiting-2-s2497.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.7 s; off at first |
| starter-whip.ogg | #whip | Funny | Complete whip #1 | https://bigsoundbank.com/complete-whip-1-s2961.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.9 s |
| starter-whoopee.ogg | #whoopee | Funny | Whoopee cushion | https://freesound.org/people/FlashTrauma/sounds/398284/ | FlashTrauma (Freesound) | "Creative Commons 0" | silence trimmed; 0.9 s |
| starter-whoosh.ogg | #whoosh | Funny | Whoosh #3 | https://bigsoundbank.com/whoosh-3-s1795.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.6 s |
| starter-yeet.ogg | #yeet | Funny | Saying yeet | https://freesound.org/people/KeenanAXQuinn/sounds/586894/ | KeenanAXQuinn (Freesound) | "Creative Commons 0" | silence trimmed; 1.1 s |
| starter-alert.ogg | #alert | Game | sfx_alarm_loop6.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | played once, silence trimmed; 0.5 s |
| starter-boom.ogg | #boom | Game | Explosion #2 | https://bigsoundbank.com/explosion-2-s1808.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.2 s |
| starter-coin.ogg | #coin | Game | sfx_coin_double1.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.2 s |
| starter-coins.ogg | #coins | Game | RPG Audio: handleCoins.ogg | https://opengameart.org/content/50-rpg-sound-effects | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.8 s |
| starter-combo-breaker.ogg | #combo-breaker | Game | Voiceover Pack: Fighter: combo_breaker.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.6 s |
| starter-congratulations.ogg | #congratulations | Game | Voiceover Pack: Female/congratulations.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.3 s |
| starter-correct.ogg | #correct | Game | Interface Sounds: confirmation_001.ogg | https://opengameart.org/content/interface-sounds | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.3 s |
| starter-creeper.ogg | #creeper | Game | Fuse hiss then bang | Put together for ShowSteward from two CC0 recordings by Joseph Sardin: 1.5 s of https://bigsoundbank.com/slow-wick-2-s1307.html (8 dB down), then https://bigsoundbank.com/explosion-2-s1808.html | Made for ShowSteward | CC0 parts, put together for ShowSteward | 1.5 s of wick (from 1.0 s) then the bang; 1.7 s |
| starter-dead.ogg | #dead | Game | 8bit death whirl | https://opengameart.org/content/8bit-death-whirl | Fupi | "License(s): CC0" | silence trimmed; 2.1 s |
| starter-dice.ogg | #dice | Game | Casino Audio: dice-throw-1.ogg | https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.6 s |
| starter-error.ogg | #error | Game | sfx_sounds_error9.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.3 s |
| starter-fight.ogg | #fight | Game | Voiceover Pack: Fighter: fight.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.8 s |
| starter-fire-in-the-hole.ogg | #fire-in-the-hole | Game | Voiceover Pack: Male/war_fire_in_the_hole.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.4 s |
| starter-flashbang.ogg | #flashbang | Game | Bang then ringing ears | Put together for ShowSteward from two CC0 recordings by Joseph Sardin: https://bigsoundbank.com/explosion-2-s1808.html, with 2.7 s of https://bigsoundbank.com/tinnitus-s1388.html under it (8 dB down) | Made for ShowSteward | CC0 parts, put together for ShowSteward | the bang with 2.7 s of ringing under it; 2.9 s |
| starter-flawless.ogg | #flawless | Game | Voiceover Pack: Fighter: flawless_victory.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.8 s |
| starter-game-over.ogg | #game-over | Game | Music Jingles: jingles_NES11.ogg | https://opengameart.org/content/85-short-music-jingles | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.8 s |
| starter-game-over-voice.ogg | #game-over-voice | Game | Voiceover Pack: Fighter: game_over.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.7 s |
| starter-go-go-go.ogg | #go-go-go | Game | Voiceover Pack: Male/war_go_go_go.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.0 s |
| starter-gunshot.ogg | #gunshot | Game | .357 Magnum shot | https://bigsoundbank.com/shot-in-357-magnum-9-mm-s0438.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 1.2 s (of 3 s) before a later click; 1.2 s; off at first |
| starter-hit.ogg | #hit | Game | sfx_damage_hit3.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.1 s |
| starter-hitmarker.ogg | #hitmarker | Game | Impact Sounds: impactMetal_light_002.ogg | https://kenney.nl/assets/impact-sounds | Kenney (kenney.nl) | "CC0 License" | cut to the tick, 0.12 s; 0.1 s |
| starter-hurry-up.ogg | #hurry-up | Game | Voiceover Pack: Female/hurry_up.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.7 s |
| starter-jump.ogg | #jump | Game | sfx_movement_jump7.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.3 s |
| starter-laser.ogg | #laser | Game | Digital Audio: laser1.mp3 | https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.3 s |
| starter-level-up.ogg | #level-up | Game | Music Jingles: jingles_NES12.ogg | https://opengameart.org/content/85-short-music-jingles | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.8 s |
| starter-magic.ogg | #magic | Game | Magic Spell SFX | https://opengameart.org/content/magic-spell-sfx | JaggedStone | "License(s): CC0" | silence trimmed; 1.6 s |
| starter-medic.ogg | #medic | Game | Voiceover Pack: Male/war_medic.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.7 s |
| starter-mission-complete.ogg | #mission-complete | Game | Voiceover Pack: Male/mission_completed.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.3 s |
| starter-mission-failed.ogg | #mission-failed | Game | Voiceover Pack: Male/mission_failed.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.1 s |
| starter-new-highscore.ogg | #new-highscore | Game | Voiceover Pack: Female/new_highscore.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.1 s |
| starter-power-up.ogg | #power-up | Game | Digital Audio: powerUp1.mp3 | https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.1 s |
| starter-question.ogg | #question | Game | Interface Sounds: question_001.ogg | https://opengameart.org/content/interface-sounds | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.5 s |
| starter-ready-go.ogg | #ready-go | Game | Voiceover Pack: Male/ready.ogg and Male/go.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | the two lines joined with a 0.12 s gap; 1.4 s |
| starter-reload.ogg | #reload | Game | Pistol, Cocking #4 | https://bigsoundbank.com/pistol-cocking-4-s1987.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.4 s; off at first |
| starter-reloading.ogg | #reloading | Game | Voiceover Pack: Male/war_reloading.ogg | https://opengameart.org/content/voiceover-pack-40-lines | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.9 s |
| starter-sudden-death.ogg | #sudden-death | Game | Voiceover Pack: Fighter: sudden_death.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.4 s |
| starter-teleport.ogg | #teleport | Game | Digital Audio: phaseJump1.mp3 | https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.4 s |
| starter-victory.ogg | #victory | Game | sfx_sounds_fanfare2.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.3 s |
| starter-wrong.ogg | #wrong | Game | Interface Sounds: error_006.ogg | https://opengameart.org/content/interface-sounds | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.3 s |
| starter-xp.ogg | #xp | Game | sfx_sounds_powerup8.wav | https://opengameart.org/content/512-sound-effects-8-bit-style | Juhani Junkala | "License(s): CC0" | silence trimmed; 0.4 s |
| starter-you-lose.ogg | #you-lose | Game | Voiceover Pack: Fighter: you_lose.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.4 s |
| starter-you-win.ogg | #you-win | Game | Voiceover Pack: Fighter: you_win.ogg | https://opengameart.org/content/voiceover-pack-fighter-40-taunts | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 1.2 s |
| starter-zap.ogg | #zap | Game | Digital Audio: zap1.mp3 | https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.9 s |
| starter-baa.ogg | #baa | Animals | Sheep #1 | https://bigsoundbank.com/sheep-1-s2343.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.8 s |
| starter-chicken.ogg | #chicken | Animals | Annoyed Hen | https://bigsoundbank.com/annoyed-hen-s0453.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.2 s |
| starter-donkey.ogg | #donkey | Animals | Donkey, braying #1 | https://bigsoundbank.com/donkey-braying-1-s1549.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 6.7 s (of 9 s), faded out; 6.7 s |
| starter-duck.ogg | #duck | Animals | Ducks | https://bigsoundbank.com/ducks-s0276.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one quack kept (the first), from 0.3 s; 0.5 s |
| starter-goat.ogg | #goat | Animals | Bleating Goat #1 | https://bigsoundbank.com/bleating-goat-1-s0279.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.2 s |
| starter-horse.ogg | #horse | Animals | Neighing of a Horse #1 | https://bigsoundbank.com/neighing-of-a-horse-1-s0284.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.7 s |
| starter-meow.ogg | #meow | Animals | Meow cat #1 | https://bigsoundbank.com/meow-cat-1-s1889.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.9 s |
| starter-moo.ogg | #moo | Animals | Cow moos #2 | https://bigsoundbank.com/cow-moos-2-s2382.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.2 s |
| starter-rooster.ogg | #rooster | Animals | Rooster Song | https://bigsoundbank.com/song-of-rooster-s0283.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.4 s |
| starter-woof.ogg | #woof | Animals | Barking of a Spitz | https://bigsoundbank.com/barking-of-a-spitz-s0682.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.3 s |
| starter-bell.ogg | #bell | Music | Bronze bell #1 | https://bigsoundbank.com/bronze-bell-1-s2703.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.9 s |
| starter-braam.ogg | #braam | Music | Braam | https://freesound.org/people/unfa/sounds/647712/ | unfa (Freesound) | "Creative Commons 0" | cut to 6 s (of 10 s), faded out; 6.0 s |
| starter-cowbell.ogg | #cowbell | Music | Cowbell tic 01 | https://freesound.org/people/RP1312/sounds/350709/ | RP1312 (Freesound) | "Creative Commons 0" | cut to the hit (0.15 to 0.42 s), the hiss either side removed; 0.3 s |
| starter-crash.ogg | #crash | Music | Cymbale 16" #1 | https://bigsoundbank.com/cymbale-16-1-s2311.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 4 s (of 11.5 s), faded out; 4.0 s |
| starter-drop.ogg | #drop | Music | Bass drop | Put together for ShowSteward from CC0 recordings, 2026-12-24: a bass drum, and an organ pedal sliding down. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE), Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 2.5 s |
| starter-dundundun.ogg | #dundundun | Music | Dun dun dun sting | Put together for ShowSteward from CC0 recordings, 2026-12-24: brass, strings, timpani and cymbal. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 3.4 s |
| starter-fanfare.ogg | #fanfare | Music | Music Jingles: jingles_SAX10.ogg | https://opengameart.org/content/85-short-music-jingles | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.6 s |
| starter-gong.ogg | #gong | Music | Gong, strong #1 | https://bigsoundbank.com/gong-strong-1-s1483.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 6 s (of 14.7 s), faded out; 6.0 s |
| starter-hallelujah.ogg | #hallelujah | Music | Hallelujah, from Handel's Messiah | Put together for ShowSteward from CC0 recordings, 2026-12-24: singers, with a pipe organ, trumpet and timpani. Hallelujah Chorus voice parts by Maarten van Leer and Susanne Hummel (https://archive.org/details/SopranoHallelujahChorusHndel), Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL), VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 6.1 s |
| starter-heavenly.ogg | #heavenly | Music | Choir Hum Loop for Game Loot | https://freesound.org/people/armandem/sounds/825228/ | armandem (Freesound) | "Creative Commons 0" | kept whole, faded in and out; 4.8 s |
| starter-reveille.ogg | #reveille | Music | Bugle Awake for Morning Call | https://bigsoundbank.com/bugle-awake-morning-call-s3263.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to the opening 5.9 s (of 18 s) at a gap between notes; 5.9 s |
| starter-sad-violin.ogg | #sad-violin | Music | Sad violin phrase | Put together for ShowSteward from CC0 recordings, 2026-12-24: a solo violin over cellos. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 4.9 s |
| starter-sleigh-bells.ogg | #sleigh-bells | Music | Bells of Santa Claus #1 | https://bigsoundbank.com/bells-of-santa-claus-s0585.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first shake kept, 3.9 s (of 25.6 s); 4.0 s |
| starter-sparkle.ogg | #sparkle | Music | Chimes "Dream" #1 | https://bigsoundbank.com/chimes-dream-1-s2079.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.1 s |
| starter-sus.ogg | #sus | Music | Suspicious sting | Put together for ShowSteward from CC0 recordings, 2026-12-24: plucked cellos, bassoon and violins. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 2.0 s |
| starter-suspense.ogg | #suspense | Music | Suspense swell | Put together for ShowSteward from CC0 recordings, 2026-12-24: cellos, violins, a timpani roll and cymbal. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 3.8 s |
| starter-ta-da.ogg | #ta-da | Music | Music Jingles: jingles_PIZZA16.ogg | https://opengameart.org/content/85-short-music-jingles | Kenney (kenney.nl) | "License(s): CC0" | silence trimmed; 0.5 s |
| starter-thinking.ogg | #thinking | Music | Thinking music | Put together for ShowSteward from CC0 recordings, 2026-12-24: plucked cellos, marimba and glockenspiel. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 8.4 s |
| starter-triangle.ogg | #triangle | Music | Triangle #1 | https://bigsoundbank.com/triangle-1-s1687.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 3.5 s (of 7.4 s), faded out; 3.5 s |
| starter-wasted-sting.ogg | #wasted-sting | Music | Slow-motion fall sting | Put together for ShowSteward from CC0 recordings, 2026-12-24: a gong, a bass drum, brass and cellos sliding down. VSCO 2 Community Edition by Versilian Studios (https://github.com/sgossner/VSCO-2-CE) | Made for ShowSteward | CC0 parts, put together for ShowSteward | 2.4 s |
| starter-caw.ogg | #caw | Spooky | Crow #1 | https://bigsoundbank.com/crow-1-s2764.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.3 s |
| starter-door-creak.ogg | #door-creak | Spooky | Creaking Door #1 | https://bigsoundbank.com/creaking-door-s0302.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.3 s |
| starter-evil-laugh.ogg | #evil-laugh | Spooky | Evil laugh | https://opengameart.org/content/evil-laugh | AntumDeluge | "License(s): CC0" | silence trimmed; 2.5 s |
| starter-evil-laugh-long.ogg | #evil-laugh-long | Spooky | Delirious Laughter #3 | https://bigsoundbank.com/delirious-laughter-3-s2093.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.5 s |
| starter-heartbeat.ogg | #heartbeat | Spooky | Heart Beat | https://bigsoundbank.com/heart-beat-s0218.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first 5 beats kept (of 10), 4.4 s; 4.4 s |
| starter-jumpscare.ogg | #jumpscare | Spooky | Jumpscare sound | https://opengameart.org/content/jumpscare-sound | Orcblood Finegold | "License(s): CC0" | silence trimmed; 3.4 s |
| starter-scream.ogg | #scream | Spooky | Female scream 1 | https://opengameart.org/content/female-scream-1 | Nocturnal_Vanguard | "License(s): CC0" | silence trimmed; 1.0 s |
| starter-spooky.ogg | #spooky | Spooky | OoOoOoOoOoOoOo | https://opengameart.org/content/oooooooooooooo | Nocturnal_Vanguard | "License(s): CC0" | silence trimmed; 1.9 s |
| starter-spooky-flute.ogg | #spooky-flute | Spooky | Ghost on the Flute #1 | https://bigsoundbank.com/ghost-on-the-flute-1-s2054.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 6.2 s |
| starter-storm.ogg | #storm | Spooky | Rain and Thunder #1 | https://bigsoundbank.com/rain-and-storm-s0124.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | 6.6 s of the loudest part (27 to 33.6 s of 43 s), faded in and out; 6.6 s |
| starter-thunder.ogg | #thunder | Spooky | Thunder #3 | https://bigsoundbank.com/thunder-3-s3114.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 6.5 s (of 11.2 s), faded out; 6.5 s |
| starter-toll.ogg | #toll | Spooky | Bell 1 O'clock | https://bigsoundbank.com/bell-1-o-clock-s3446.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 5 s (of 7.4 s), faded out; 5.0 s |
| starter-alarm-clock.ogg | #alarm-clock | Things | Mechanical alarm clock, short ring | https://bigsoundbank.com/mechanical-alarm-clock-short-ring-s1373.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 5.3 s (of 6.9 s), faded out; 5.3 s |
| starter-boxing-bell.ogg | #boxing-bell | Things | Boxing bell #1 | https://bigsoundbank.com/boxing-bell-1-s1926.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | cut to 4.7 s (of 6.2 s), faded out; 4.7 s |
| starter-buzzer.ogg | #buzzer | Things | Buzzer #4 | https://bigsoundbank.com/buzzer-4-s1586.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.0 s |
| starter-camera.ogg | #camera | Things | Triggering camera | https://bigsoundbank.com/triggering-camera-s0307.html | DenisChardonnet (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.5 s |
| starter-cha-ching.ogg | #cha-ching | Things | Cash register imitation | https://freesound.org/people/modusmogulus/sounds/794903/ | modusmogulus (Freesound) | "Creative Commons 0" | kept whole; 1.4 s |
| starter-cork.ogg | #cork | Things | Champagne cork #2 | https://bigsoundbank.com/champagne-cork-2-s0648.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 0.3 s |
| starter-dial-up.ogg | #dial-up | Things | Dial up connection (short) | https://commons.wikimedia.org/wiki/File:Dial_up_connection_(short).oga | ezwa (via pdsounds.org) (Wikimedia Commons) | {{cc-zero}} | kept whole (9.5 s), faded out; 9.5 s |
| starter-ding.ogg | #ding | Things | Counter bell #1 | https://bigsoundbank.com/counter-bell-s0479.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one ring, cut to 2.4 s (of 13 s), faded out; 2.4 s |
| starter-doorbell.ogg | #doorbell | Things | Shop doorbell chime | https://bigsoundbank.com/shop-doorbell-chime-s3588.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 3.4 s |
| starter-feedback.ogg | #feedback | Things | Megaphone, Larsen #5 | https://bigsoundbank.com/megaphone-larsen-5-s3143.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.9 s; off at first, starts at 30% volume |
| starter-glass-break.ogg | #glass-break | Things | Glass Burst | https://bigsoundbank.com/glass-burst-s0148.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.9 s |
| starter-knock.ogg | #knock | Things | Door Knock | https://bigsoundbank.com/door-knock-s0095.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first double knock kept, 1.1 s (of 10.3 s); 1.1 s |
| starter-phone.ogg | #phone | Things | Fixed telephone ring #3 | https://bigsoundbank.com/fixed-telephone-ring-3-s0252.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 1.8 s |
| starter-shutdown.ogg | #shutdown | Things | Power-down sound | Put together for ShowSteward from CC0 recordings, 2026-12-24: an organ chord sliding down, then a screen switching off. Versilian Community Sample Library by Versilian Studios (https://github.com/sgossner/VCSL), https://bigsoundbank.com/cathode-screen-off-1-s1783.html | Made for ShowSteward | CC0 parts, put together for ShowSteward | 2.0 s |
| starter-siren.ogg | #siren | Things | Ambulance, 3 Ton Siren | https://bigsoundbank.com/ambulance-siren-1-s1463.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first 3 cycles kept, 4.95 s (of 20 s); 5.0 s |
| starter-smoke-alarm.ogg | #smoke-alarm | Things | Smoke detector alarm | https://bigsoundbank.com/smoke-detector-alarm-s0800.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | one cycle of 3 beeps, 2.9 s (of 11.2 s); 2.9 s |
| starter-static.ogg | #static | Things | Zapping | https://bigsoundbank.com/zapping-s2134.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | kept whole; 0.4 s |
| starter-tick-tock.ogg | #tick-tock | Things | Clock | https://bigsoundbank.com/clock-s0007.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first 5 ticks kept, 4.9 s (of 9.2 s); 4.9 s |
| starter-train-whistle.ogg | #train-whistle | Things | Train whistle, foley #1 | https://bigsoundbank.com/train-whistle-foley-1-s3315.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.1 s |
| starter-typewriter.ogg | #typewriter | Things | Typewriter #1 | https://bigsoundbank.com/typewriter-s1065.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | first 7 keys kept, 4.2 s (of 24.7 s); 4.2 s |
| starter-typewriter-ding.ogg | #typewriter-ding | Things | Typewriter, Bell #1 | https://bigsoundbank.com/typewriter-bell-s2844.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | silence trimmed; 2.0 s |
| starter-whistle.ogg | #whistle | Things | Plastic Whistle #1 | https://bigsoundbank.com/plastic-whistle-s1017.html | Joseph Sardin (BigSoundBank) | "CC0 (public domain): Free and royalty-free" | three short blasts kept (7.55 to 8.95 s of 12.5 s); 1.4 s |

Kenney's zips hold a `License.txt` or `license.txt` naming CC0 1.0, except the Digital Audio zip (an older upload of MP3s), whose `readme.txt` says the sounds may be used in personal and commercial projects; its OpenGameArt page says "License(s): CC0". In the Casino Audio zip the dice file is `dice-throw-1.ogg` (the research had `diceThrow1.ogg`), and the pizzicato jingles are `jingles_PIZZA` (the research had `jingles_PIZZI`).

How the Kenney jingles were picked (each set has the same 17 tunes on a different instrument; the notes were read with an autocorrelation pitch tracker):

- #level-up: `jingles_NES12`, a scale rising about 10 semitones over 0.8 s that ends on its highest note. The other risers (NES03, NES09, NES14) are shorter or smaller.
- #game-over: `jingles_NES11`, the same scale falling about 10 semitones and ending on its lowest note; the largest fall of the set.
- #fanfare: `jingles_SAX10`, five notes rising to a high finish in 0.6 s, the second-brightest of the sax set. The `jingles_HIT` set read as percussion hits with no clear tune, so it was not used; SAX02 was passed over because it is the level-up tune again.
- #ta-da: `jingles_PIZZA16`, two notes, the second a fifth higher, in under 0.5 s; the second-brightest of the pizzicato set (the brightest, PIZZA02, is the level-up scale). No steel-drum jingle is a two-note rise.
- #wrong: `error_006`, a low buzz (about 155 Hz) and the less noisy of the two darkest of the eight error sounds. #correct, #question, #power-up, #laser, #teleport, #zap, #coins and #dice are the files the research named.

How the third batch (the obvious ones, 85 files) was picked and made:

- #creeper is 1.5 s of BigSoundBank's slow wick (1.0 to 2.5 s of it, 8 dB down) followed by its explosion #2; it is described as a fuse hiss then a bang, with no game's name. The bang itself is short (about 0.1 s before its tail).
- #flashbang is the same explosion with 2.7 s of BigSoundBank's tinnitus (2 to 4.7 s of it, 8 dB down, faded in over 0.3 s and out over 1.2 s) starting 0.15 s in.
- The eight made stings (#dundundun, #suspense, #sad-violin, #drop, #wasted-sting, #sus, #thinking, #shutdown) and #hallelujah are played on recorded instruments by `tools/dev/cc0-sounds.mjs`. The tunes are ShowSteward's own, except #hallelujah, which is Handel's.
- From the 512 pack: #coin is `sfx_coin_double1` (two notes rising), #jump `sfx_movement_jump7` (rises an octave in 0.28 s), #hit `sfx_damage_hit3`, #error `sfx_sounds_error9` (falling), #alert `sfx_alarm_loop6` played once, #xp `sfx_sounds_powerup8` and #victory `sfx_sounds_fanfare2` (a rising arpeggio, only 0.28 s).
- #hitmarker is Kenney's `impactMetal_light_002`, cut to the tick (0.12 s).
- The voice lines are from Kenney's Voiceover Pack (male voice Jeffrey M. Smith, female voice Giselle, as its `Credits.txt` says) and Voiceover Pack: Fighter (no voice credit in the zip). #ready-go is the male `ready` and `go` joined with a 0.12 s gap.
- #game-over-voice is the Fighter pack's spoken "game over"; it has its own name because #game-over is already the Kenney jingle. #evil-laugh (OpenGameArt) and #evil-laugh-long (BigSoundBank), and #spooky (a voice) and #spooky-flute, are different sounds side by side.
- Four are added switched off: #gunshot, #reload, #vomit and #feedback (`offAtFirst` in starter-sounds.ts); #feedback also starts at 30% volume (`volumePercent`).
- #hallelujah is the first two Hallelujahs of Handel's chorus, sung by Maarten van Leer and Susanne Hummel (each voice part layered to sound like a small choir), with a pipe organ, trumpet and timpani. Their own piano can be heard behind them. It replaced a 1916 Edison recording, which was public domain but not CC0.
- #yay (Freesound 640855) was mastered loud: from 1.4 s on, its peaks sit just under full scale with a gap of about 9 dB to its average, so it was limited before upload. It has one real flat top, 6 samples at about 1.3 s; that was rounded off by fitting a curve through the samples either side (it rebuilt to 1.07 of full scale, so it was clipped there) before the level was set to -3 dBFS. Its decoded peak is -2.75 dBFS with no flat runs. It is cut to the cheer's start, not its end, and nobody has listened to it yet.
- Things to listen to first: #yeet has 16 to 19 short flat runs at full scale (clipped before upload; kept, as it is brief); #heavenly was recorded quietly and raised by 14.8 dB; #what was raised by 21 dB from an MP3; #feedback was raised by 15.9 dB; #yeah is teens shouting the word "Yeah" (research 21 had left it out for that); #static is white noise by nature. The voice lines, #oof, #nope, #huh, #what, #no and #yeet hold words on purpose.

Left out:

- BigSoundBank's drum roll (`drum-roll-1-s-s2400.html`): licence doubt, as it was made with a commercial sample instrument (HALion Sonic SE).
- Freesound's "yay" (563845), rejected: badly clipped (decoded peak +4.3 dBFS, 0.57% of samples over full scale). #yay is Freesound 640855 instead, downloaded by the owner and added on 2026-12-22.
- "bruh" (Freesound 506582) and the other meme words (sheesh, lets go, pog, noice, gg, wasted), by the owner's choice. #sus and #wasted-sting are short made stings, not voices.
- BigSoundBank's long dial-up (0158, 17 s): the same sound as #dial-up, longer.
- The made bass boom takes: kept only as a fallback; #bassboom is the Freesound recording.
- In the first two batches no downloaded file was rejected (the ten Freesound files included): none was broken, badly clipped, mostly noise or speech. Notes from the checks: the typewriter's key strikes reach the top level more often than a natural recording would, so they may have been limited or lightly clipped before upload; the strikes are brief and it was kept. The two applause files and the yawn, sneeze and snore are people, but with no words that measurement could find; a listen should confirm the applause has no voices in it.
- Notes from checking the Freesound batch: the cowbell was recorded very quietly (peak -50 dBFS), so it was raised by 47 dB; it was cut tight to the hit to drop the hiss either side, but some hiss remains under the ring and it is the first one to listen to. The kazoo has about 100 single samples at full scale and the whoopee cushion two short flat runs at its peak (limited or lightly clipped before upload); both are brief and were kept. The laugh track, gasp and cheer are people: the laugh track's page says "no dialogue" and the gasp's page says it is 14 layered gasps of the author's own voice. Measurement cannot tell laughter, gasps or cheering from words, so for these three the pages are the only evidence of no words; a listen should confirm them, the crowd cheer most of all (a crowd at a football game may shout a word).

## Starter music

The 61 `.opus` files in `starter-music/` are ShowSteward's starter music: lo-fi tracks the streamer can play on stream from the first run, shown in the music library as "ShowSteward starter music" (S-M10, where it can be switched off). They are not media-library assets: the music library reads the folder like one of the streamer's own, as a source of its own. Each has one line in `packages/protocol/src/starter-music.ts` (STARTER_MUSIC_TRACKS) with its title, artist, page, licence, length and size; the manifest test (`packages/core/src/music-folders/starter.int.test.ts`) checks each file against it, and that no other file is in the folder.

Every track's page states CC0 1.0 (public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/). They were found on 2026-12-20 (the research is in `docs/v2/archive/research/22-cc0-lofi.md`); the owner listened to all 61 and chose to ship every one, and checked their licences. Credit is not required by CC0; it is given here, in THIRD-PARTY-NOTICES.md and in About anyway. Tracks 31 to 61 are from HoliznaCC0's album Lo-fi and Chill (https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill); each links to its own page, which says "CC0 1.0 Universal License". (Until 2026-12-24 they were credited to another album of theirs, Public Domain LoFi, which has none of them.) The evidence for every sound and track is in `docs/v2/evidence/audio-licences`.

How they were made, on 2026-12-23, with the FFmpeg that ships (n9.1, libopus): from the file the owner chose (MP3 at 320 kbit/s for most; the FLAC or WAV where the page gave one: tracks 20 to 23, 26, 27, 29 and 30; Ogg Vorbis for 28), each was measured (EBU R128 integrated loudness and true peak) and given one plain change of volume to -18 LUFS, held back where that would take its true peak past -1 dBTP (tracks 7, 25, 28 and 32 end 0.4 to 1.2 LU quieter). No limiter, compressor or other processing. Then Ogg Opus, 96 kbit/s VBR, 48 kHz stereo, with every tag from the source taken out and these written: title and artist (from the owner's file names, as some files had wrong ones such as title "HoliznaCC0" or no artist), album "ShowSteward starter music", album artist "Various artists", track number (n/61) and genre "Lo-fi". With levelling on the player still measures each track as it plays.

| File | Title | Artist | Page | Licence | Length |
|---|---|---|---|---|---|
| 01-busking-in-the-sunlight.opus | Busking In the SunLight | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/city-slacker/busking-in-the-sunlight/ | CC0 1.0 | 4:23 |
| 02-bus-stop.opus | Bus Stop | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/city-slacker/bus-stop/ | CC0 1.0 | 3:16 |
| 03-nowhere-to-be-nothing-to-do.opus | Nowhere To Be, Nothing To Do | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/city-slacker/nowhere-to-be-nothing-to-do/ | CC0 1.0 | 3:38 |
| 04-day-trips.opus | Day Trips | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/city-slacker/day-trips/ | CC0 1.0 | 3:04 |
| 05-studio-apartment.opus | Studio Apartment | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/city-slacker/studio-apartment/ | CC0 1.0 | 3:17 |
| 06-blue-skies.opus | Blue Skies | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/ | CC0 1.0 | 2:56 |
| 07-laundry-on-the-wire.opus | Laundry On The Wire | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/laundry-on-the-wiremp3/ | CC0 1.0 | 3:00 |
| 08-winter-blues.opus | Winter Blues | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/winter-lofi/winter-blues/ | CC0 1.0 | 3:43 |
| 09-snow-drift.opus | Snow Drift | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/winter-lofi/snow-drift/ | CC0 1.0 | 2:54 |
| 10-kids.opus | Kids | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/spring-at-last-lofi-tape/kids/ | CC0 1.0 | 3:15 |
| 11-come-again.opus | Come Again | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/busted-guitar-lofi-edit/come-again/ | CC0 1.0 | 3:03 |
| 12-roof-tops.opus | Roof Tops | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/roof-tops/ | CC0 1.0 | 3:34 |
| 13-washed-up.opus | Washed Up | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/ocean-memory-lo-fi-chill/washed-up/ | CC0 1.0 | 3:55 |
| 14-feeling-human-again.opus | Feeling Human Again | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/spring-woke-me-up/feeling-human-again/ | CC0 1.0 | 3:51 |
| 15-happy-sadie.opus | Happy Sadie | Loyalty Freak Music | https://loyaltyfreakmusic.com/album/chill-for-real/ | CC0 1.0 | 2:27 |
| 16-soft-as-a-dry-pillow.opus | Soft as a dry pillow | Loyalty Freak Music | https://loyaltyfreakmusic.com/album/chill-for-real/ | CC0 1.0 | 3:02 |
| 17-sweet-you.opus | Sweet You | Loyalty Freak Music | https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_01_Sweet_You/ | CC0 1.0 | 2:40 |
| 18-sweet-me.opus | Sweet Me | Loyalty Freak Music | https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_07_Sweet_Me/ | CC0 1.0 | 3:21 |
| 19-beach.opus | Beach | Loyalty Freak Music | https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_08_Beach/ | CC0 1.0 | 2:41 |
| 20-sleepy-head.opus | Sleepy Head | Tsorthan Grove | https://opengameart.org/content/sleepy-head | CC0 1.0 | 3:55 |
| 21-imaginary-friend.opus | Imaginary Friend | Tsorthan Grove | https://opengameart.org/content/imaginary-friend-0 | CC0 1.0 | 3:25 |
| 22-echoes-of-yesterday.opus | Echoes of Yesterday | Tsorthan Grove | https://opengameart.org/content/echoes-of-yesterday | CC0 1.0 | 3:36 |
| 23-sleepy-little-mouse.opus | Sleepy Little Mouse | Tsorthan Grove | https://opengameart.org/content/sleepy-little-mouse | CC0 1.0 | 3:00 |
| 24-lofi-jam.opus | Lofi Jam | John Bartmann | https://freemusicarchive.org/music/John_Bartmann/moody-beats/lofi-jam/ | CC0 1.0 | 3:24 |
| 25-tape-it.opus | Tape It | iamoneabe | https://opengameart.org/content/tape-it | CC0 1.0 | 5:20 |
| 26-all-night-road.opus | All Night Road | iamoneabe | https://opengameart.org/content/all-night-road | CC0 1.0 | 3:05 |
| 27-8-bit-lofi.opus | 8 Bit Lofi | ThePixel | https://opengameart.org/content/8-bit-lofi | CC0 1.0 | 3:43 |
| 28-chill-lofi-inspired.opus | Chill lofi inspired | omfgdude | https://opengameart.org/content/chill-lofi-inspired | CC0 1.0 | 2:05 |
| 29-in-the-lobby.opus | In the Lobby | Umplix | https://opengameart.org/content/in-the-lobby | CC0 1.0 | 1:45 |
| 30-lofi-music-001.opus | Lofi music 001 | Luisalvaz | https://commons.wikimedia.org/wiki/File:Lofi_music_001.wav | CC0 1.0 | 2:46 |
| 31-everything-you-ever-dreamed.opus | Everything You Ever Dreamed | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/everything-you-ever-dreamed/ | CC0 1.0 | 3:40 |
| 32-pretty-little-lies.opus | Pretty Little Lies | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/pretty-little-lies-1/ | CC0 1.0 | 3:30 |
| 33-something-in-the-air.opus | Something In the Air | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/something-in-the-air/ | CC0 1.0 | 2:12 |
| 34-small-towns-smaller-lives.opus | Small Towns Smaller Lives | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/small-towns-smaller-lives/ | CC0 1.0 | 2:26 |
| 35-mundane.opus | Mundane | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mundane/ | CC0 1.0 | 2:38 |
| 36-glad-to-be-stuck-inside.opus | Glad To Be Stuck Inside | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/glad-to-be-stuck-insidemp3/ | CC0 1.0 | 2:41 |
| 37-vintage.opus | Vintage | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/vintagemp3/ | CC0 1.0 | 2:54 |
| 38-morning-coffee.opus | Morning Coffee | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/morning-coffee/ | CC0 1.0 | 3:12 |
| 39-a-little-shade.opus | A Little Shade | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/a-little-shade/ | CC0 1.0 | 2:59 |
| 40-all-the-way-sad.opus | All The Way Sad | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/all-the-way-sad/ | CC0 1.0 | 3:06 |
| 41-ghosts.opus | Ghosts | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ghosts-1/ | CC0 1.0 | 1:30 |
| 42-shut-up-or-shut-in.opus | Shut up, or shut in | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/shut-up-or-shut-in/ | CC0 1.0 | 2:00 |
| 43-whatever.opus | Whatever | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/whatever-2/ | CC0 1.0 | 3:57 |
| 44-yesterday.opus | Yesterday | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/yesterday-1/ | CC0 1.0 | 2:31 |
| 45-letting-go-of-the-past.opus | Letting Go Of The Past | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/letting-go-of-the-past/ | CC0 1.0 | 3:00 |
| 46-cellar-door.opus | Cellar Door | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/cellar-door/ | CC0 1.0 | 2:12 |
| 47-you-loved-me-once.opus | You Loved Me Once | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/you-loved-me-once/ | CC0 1.0 | 3:02 |
| 48-puppy-love.opus | Puppy Love | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/puppy-love/ | CC0 1.0 | 2:30 |
| 49-clouds.opus | Clouds | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/clouds-7/ | CC0 1.0 | 3:50 |
| 50-busted-jazz.opus | Busted Jazz | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/busted-jazz-1/ | CC0 1.0 | 2:29 |
| 51-autumn.opus | Autumn | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/autumn/ | CC0 1.0 | 2:50 |
| 52-mixed-signals.opus | Mixed Signals | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mixed-signals/ | CC0 1.0 | 1:49 |
| 53-new-shoes.opus | New Shoes | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/new-shoes/ | CC0 1.0 | 2:36 |
| 54-foggy-headed.opus | Foggy Headed | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/foggy-headed/ | CC0 1.0 | 4:06 |
| 55-ramen.opus | Ramen | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ramenmp3/ | CC0 1.0 | 1:53 |
| 56-happy-but-a-little-off.opus | Happy, but a little off | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/happy-but-a-little-off/ | CC0 1.0 | 1:57 |
| 57-static.opus | Static | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/static-1/ | CC0 1.0 | 2:29 |
| 58-creature-comforts.opus | Creature Comforts | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/creature-comforts/ | CC0 1.0 | 2:55 |
| 59-not-it-lofi.opus | Not It (Lofi) | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/not-it-lofimp3/ | CC0 1.0 | 2:57 |
| 60-plants.opus | Plants | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/plantsmp3/ | CC0 1.0 | 3:53 |
| 61-seasons-change.opus | Seasons Change | HoliznaCC0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/seasons-change/ | CC0 1.0 | 2:15 |
