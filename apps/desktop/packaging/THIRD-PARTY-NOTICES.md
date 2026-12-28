# Third-party notices

ShowSteward includes software made by other people. Each item stays under its own licence, listed
here. Nothing in ShowSteward's own licence (`LICENSE.md`, beside this file) limits the rights these
licences give you.

This file ships with the app (in its `resources` folder). The app's other dependencies are listed
with their licences in the Studio, under App, **About and support**, **Third-party notices**: that
list is made when the app is built. Electron's own `LICENSE` and `LICENSES.chromium.html` ship
beside the app.

---

## Read aloud: Pocket TTS, sherpa-onnx and the Stuart Bell voice

Read aloud speaks on this computer with **Pocket TTS**, a speech model made by Kyutai, run by
**sherpa-onnx**. The model ships in the app's `resources/tts/pocket` folder.

- **Pocket TTS** by Kyutai (https://huggingface.co/kyutai/pocket-tts). Licence: Creative Commons
  Attribution 4.0 International (CC-BY-4.0), https://creativecommons.org/licenses/by/4.0/. Changed from
  the original: converted to ONNX and made smaller (int8) with KevinAHM's pocket-tts-onnx-export, and
  published by the sherpa-onnx project at
  https://huggingface.co/csukuangfj2/sherpa-onnx-pocket-tts-int8-2026-01-26 (commit
  4145e1e8ec6c81dc73a28641c6ab031ab57ea5b3). ShowSteward ships those files without further changes. The
  licence and readme are in `resources/tts/pocket`.
- **sherpa-onnx** (`sherpa-onnx-node` and its per-system package, with ONNX Runtime) by the
  Next-gen Kaldi project, https://github.com/k2-fsa/sherpa-onnx. Licence: Apache License 2.0; the
  full text is in `resources/licences/Apache-2.0.txt`. ONNX Runtime, which ships inside it, is by
  Microsoft under the MIT License; its text is in `resources/licences/ONNX-Runtime-MIT.txt`.
- **The Stuart Bell voice**, the voice that comes with ShowSteward (`resources/tts/voices/stuart-bell.wav`),
  is a recording from Kyutai's voice library tts-voices, folder voice-zero
  (https://huggingface.co/kyutai/tts-voices). Licence: CC0 1.0 (public domain dedication),
  https://creativecommons.org/publicdomain/zero/1.0/.

---

## Starter music

ShowSteward comes with 61 lo-fi tracks, its starter music, in the app's `resources/built-in-assets/starter-music`
folder. Each was published by its maker under **CC0 1.0** (public domain dedication),
https://creativecommons.org/publicdomain/zero/1.0/, so no credit is required; they are credited here
anyway, with thanks. ShowSteward changed their volume, converted them to Ogg Opus and corrected their
tags; nothing else was changed. Tracks 31 to 61 are from HoliznaCC0's album Lo-fi and Chill.

| # | Title | Artist | Source |
|---|---|---|---|
| 1 | Busking In the SunLight | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/city-slacker/busking-in-the-sunlight/> |
| 2 | Bus Stop | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/city-slacker/bus-stop/> |
| 3 | Nowhere To Be, Nothing To Do | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/city-slacker/nowhere-to-be-nothing-to-do/> |
| 4 | Day Trips | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/city-slacker/day-trips/> |
| 5 | Studio Apartment | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/city-slacker/studio-apartment/> |
| 6 | Blue Skies | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/> |
| 7 | Laundry On The Wire | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/laundry-on-the-wiremp3/> |
| 8 | Winter Blues | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/winter-lofi/winter-blues/> |
| 9 | Snow Drift | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/winter-lofi/snow-drift/> |
| 10 | Kids | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/spring-at-last-lofi-tape/kids/> |
| 11 | Come Again | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/busted-guitar-lofi-edit/come-again/> |
| 12 | Roof Tops | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/roof-tops/> |
| 13 | Washed Up | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/ocean-memory-lo-fi-chill/washed-up/> |
| 14 | Feeling Human Again | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/spring-woke-me-up/feeling-human-again/> |
| 15 | Happy Sadie | Loyalty Freak Music | <https://loyaltyfreakmusic.com/album/chill-for-real/> |
| 16 | Soft as a dry pillow | Loyalty Freak Music | <https://loyaltyfreakmusic.com/album/chill-for-real/> |
| 17 | Sweet You | Loyalty Freak Music | <https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_01_Sweet_You/> |
| 18 | Sweet Me | Loyalty Freak Music | <https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_07_Sweet_Me/> |
| 19 | Beach | Loyalty Freak Music | <https://freemusicarchive.org/music/Loyalty_Freak_Music/MELODIES_WITH_A_BEAT/Loyalty_Freak_Music_-_MELODIES_WITH_A_BEAT_-_08_Beach/> |
| 20 | Sleepy Head | Tsorthan Grove | <https://opengameart.org/content/sleepy-head> |
| 21 | Imaginary Friend | Tsorthan Grove | <https://opengameart.org/content/imaginary-friend-0> |
| 22 | Echoes of Yesterday | Tsorthan Grove | <https://opengameart.org/content/echoes-of-yesterday> |
| 23 | Sleepy Little Mouse | Tsorthan Grove | <https://opengameart.org/content/sleepy-little-mouse> |
| 24 | Lofi Jam | John Bartmann | <https://freemusicarchive.org/music/John_Bartmann/moody-beats/lofi-jam/> |
| 25 | Tape It | iamoneabe | <https://opengameart.org/content/tape-it> |
| 26 | All Night Road | iamoneabe | <https://opengameart.org/content/all-night-road> |
| 27 | 8 Bit Lofi | ThePixel | <https://opengameart.org/content/8-bit-lofi> |
| 28 | Chill lofi inspired | omfgdude | <https://opengameart.org/content/chill-lofi-inspired> |
| 29 | In the Lobby | Umplix | <https://opengameart.org/content/in-the-lobby> |
| 30 | Lofi music 001 | Luisalvaz | <https://commons.wikimedia.org/wiki/File:Lofi_music_001.wav> |
| 31 | Everything You Ever Dreamed | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/everything-you-ever-dreamed/> |
| 32 | Pretty Little Lies | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/pretty-little-lies-1/> |
| 33 | Something In the Air | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/something-in-the-air/> |
| 34 | Small Towns Smaller Lives | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/small-towns-smaller-lives/> |
| 35 | Mundane | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mundane/> |
| 36 | Glad To Be Stuck Inside | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/glad-to-be-stuck-insidemp3/> |
| 37 | Vintage | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/vintagemp3/> |
| 38 | Morning Coffee | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/morning-coffee/> |
| 39 | A Little Shade | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/a-little-shade/> |
| 40 | All The Way Sad | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/all-the-way-sad/> |
| 41 | Ghosts | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ghosts-1/> |
| 42 | Shut up, or shut in | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/shut-up-or-shut-in/> |
| 43 | Whatever | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/whatever-2/> |
| 44 | Yesterday | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/yesterday-1/> |
| 45 | Letting Go Of The Past | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/letting-go-of-the-past/> |
| 46 | Cellar Door | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/cellar-door/> |
| 47 | You Loved Me Once | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/you-loved-me-once/> |
| 48 | Puppy Love | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/puppy-love/> |
| 49 | Clouds | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/clouds-7/> |
| 50 | Busted Jazz | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/busted-jazz-1/> |
| 51 | Autumn | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/autumn/> |
| 52 | Mixed Signals | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/mixed-signals/> |
| 53 | New Shoes | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/new-shoes/> |
| 54 | Foggy Headed | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/foggy-headed/> |
| 55 | Ramen | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/ramenmp3/> |
| 56 | Happy, but a little off | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/happy-but-a-little-off/> |
| 57 | Static | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/static-1/> |
| 58 | Creature Comforts | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/creature-comforts/> |
| 59 | Not It (Lofi) | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/not-it-lofimp3/> |
| 60 | Plants | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/plantsmp3/> |
| 61 | Seasons Change | HoliznaCC0 | <https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/seasons-change/> |

---

## The tray helper

The small program that draws ShowSteward's icon by the clock (`resources/tray-helper`) is written in
Rust and has other people's libraries built into it. They are listed with their licences in
`resources/TRAY-HELPER-LICENCES.txt`, which is made from the libraries themselves when ShowSteward is
packaged. All of them are under permissive licences (MIT, Apache 2.0, Unicode, Zlib and the like).

---

## The mixer

The small program that mixes your microphone, games, alerts and music (`resources/mixer-engine`, on
Windows) is written in Rust and has other people's libraries built into it. Noise removal is
nnnoiseless, a Rust version of Xiph.Org's RNNoise (BSD). They are listed with their licences in
`resources/MIXER-LICENCES.txt`, made the same way. All of them are under permissive licences.

---

## FFmpeg

ShowSteward converts some files on import (videos to WebM, moving pictures to short videos, sounds
to OGG, pictures to PNG) with **FFmpeg**, which ships in the app's `resources/ffmpeg` folder and is
run as a separate program. ShowSteward does not link to it.

- **Licence:** GNU Lesser General Public License. The Windows build is LGPL-3.0-or-later (it is
  configured with `--enable-version3`); the macOS build is LGPL-2.1-or-later. The full licence text
  is in `resources/ffmpeg/LICENSE.txt`.
- **No GPL or non-free parts:** the builds ShowSteward ships are configured without `--enable-gpl`
  and without `--enable-nonfree` (so without x264, x265, xvid, fdk-aac and the like). The build
  scripts refuse any build that is.
- **Replacing it:** you may replace the files in `resources/ffmpeg` with your own build of FFmpeg.
- **Exact build:** `resources/ffmpeg/SOURCE.txt` gives the version, the download it came from with
  its SHA-256, the source it was built from, and the complete `configure` line.

### Windows (x64)

| | |
|---|---|
| Version | `n9.1-7-gb19b76de55-20261130` (FFmpeg 9.1 branch) |
| Binary | <https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-win64-lgpl-shared-9.1.zip> |
| SHA-256 | `6a8af335105d39a89a4314b03d913e5e2d37a54301ba3c88e9d4a02b04fdced7` |
| FFmpeg source | <https://git.ffmpeg.org/ffmpeg.git>, commit `b19b76de5528db185d0887a931957afbb16d3194` |
| Build scripts | <https://github.com/FFmpeg-Builds/FFmpeg-Builds>, commit `c749f2e6531ef8ff4b83c5babe7af739d5243aa6` (MIT). Its `scripts.d` folder pins the source of every library built into this FFmpeg. |
| Files shipped | `ffmpeg.exe`, `ffprobe.exe`, `avcodec-63.dll`, `avdevice-63.dll`, `avfilter-12.dll`, `avformat-63.dll`, `avutil-61.dll`, `swresample-7.dll`, `swscale-10.dll` |

The libraries built into this FFmpeg are under the LGPL or licences compatible with it (BSD, MIT,
ISC, zlib, Apache 2.0); among them libvpx, libopus, libvorbis, libwebp, dav1d, libaom, LAME,
libass, FreeType, HarfBuzz, FriBidi, libxml2, zimg and SoX Resampler. The configure line in
`SOURCE.txt` lists every one.

### macOS (Apple silicon and Intel)

Built by ShowSteward from the FFmpeg source with an LGPL-only configure line (see
`.github/workflows/ffmpeg-macos.yml` in ShowSteward's source): the same FFmpeg commit as the Windows
build (`b19b76de5528db185d0887a931957afbb16d3194`) with libvpx 1.17.0, libopus 1.6.1 and dav1d
1.5.5 (all BSD-licensed), linked statically; it links only to macOS's own system libraries.
`SOURCE.txt` beside the program gives the exact source commits and the configure line, and the
complete source it was built from is also published beside the binaries at
<https://dl.showsteward.com/ffmpeg/>.

### Getting the source

The source of the FFmpeg in each ShowSteward release is published with that release, next to its
installers on ShowSteward's download site, so there is nothing to ask for. Replace `<version>` with
your ShowSteward version, shown in the Studio under App, **About and support**:

| Your copy | Source file |
|---|---|
| Windows | `https://dl.showsteward.com/ShowSteward-<version>-ffmpeg-source-windows-x64.tar.xz` |
| Mac with Apple silicon | `https://dl.showsteward.com/ShowSteward-<version>-ffmpeg-source-mac-arm64.tar.xz` |
| Mac with an Intel processor | `https://dl.showsteward.com/ShowSteward-<version>-ffmpeg-source-mac-x64.tar.xz` |

For example, ShowSteward 1.0.0 for Windows: `https://dl.showsteward.com/ShowSteward-1.0.0-ffmpeg-source-windows-x64.tar.xz`.

- **Windows:** the FFmpeg source at commit `b19b76de5528db185d0887a931957afbb16d3194`, and the
  FFmpeg-Builds scripts at commit `c749f2e6531ef8ff4b83c5babe7af739d5243aa6` that built it, each in
  its own folder, with a `README.txt` giving the version, the binary's SHA-256 and the configure line.
  The source of every library built into it, at the exact commits it was built from, is in
  <https://dl.showsteward.com/ffmpeg/ffmpeg-n9.1-7-gb19b76de55-20261130-windows-x64-libraries-source-1.tar>,
  <https://dl.showsteward.com/ffmpeg/ffmpeg-n9.1-7-gb19b76de55-20261130-windows-x64-libraries-source-2.tar>,
  <https://dl.showsteward.com/ffmpeg/ffmpeg-n9.1-7-gb19b76de55-20261130-windows-x64-libraries-source-3.tar>,
  <https://dl.showsteward.com/ffmpeg/ffmpeg-n9.1-7-gb19b76de55-20261130-windows-x64-libraries-source-4.tar>.
- **Mac:** the complete source that build was made from: FFmpeg, libvpx, libopus and dav1d, exactly
  as built.

Each release's source file is uploaded before its installers and is kept with them. The upstream
addresses in the tables further up are a second place to get the same source.
