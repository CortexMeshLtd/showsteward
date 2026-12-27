# @showsteward/desktop

The Electron program: entry point, preload, Dashboard and Studio windows, and starting the Core in plain-Node mode. Thin; business logic belongs in `@showsteward/core`.

Packaging and updates: `electron-builder.config.mjs` (including the update feed, `UPDATE_FEED_URL`), `scripts/package.mjs` (`pnpm package` at the repo root), `packaging/` (Mac entitlements) and `src/updates/`. See docs/v2/release.md.

## Read aloud's voices (before a release build)

Read aloud reads with Pocket TTS through `sherpa-onnx-node`. The model is about 190 MB and is never kept in git. `pnpm package` and the Package workflow fetch it themselves:

1. **The Pocket TTS model.** `scripts/fetch-pocket-tts.mjs` downloads it into `apps/desktop/tts-staging/pocket/` (git-ignored), only the files that are missing or wrong, and refuses any whose SHA-256 isn't the one in `scripts/pocket-tts-manifest.json`. It comes from the sherpa-onnx project's own copy of `sherpa-onnx-pocket-tts-int8-2026-01-26` on Hugging Face, at one fixed commit; the archive of the same name on GitHub has been replaced since it was published, so it isn't used. Its licence (CC-BY-4.0) and readme are fetched and shipped with it, and nothing else. To use a copy of your own, set `SHOWSTEWARD_TTS_POCKET_DIR` to its folder: it is checked and never changed.
2. **The voices that come with ShowSteward.** Stuart Bell (Kyutai's tts-voices, voice-zero, CC0) is in git at `packaging/tts-voices/stuart-bell.wav` with `stuart-bell.json`, and is the usual voice. To ship another clip, put its WAV (mono, 24 kHz is best, 10 to 30 seconds of clear speech) and a JSON beside it in `apps/desktop/tts-staging/voices/`: `{ "name": "…", "language": "English (UK)", "source": "…", "licence": "…" }`. Only clips whose licence allows it, and add the credit to `packaging/THIRD-PARTY-NOTICES.md`.
3. **Never Kyutai's sample clips.** `bria.wav`, `loona.wav` and the model's `test_wavs` folder have no stated licence: they must not be included. `package.mjs` refuses to build if it finds `bria` or `loona` clips, and it never copies `test_wavs`.

`package.mjs` stages the model and the voices in `out/tts`, and electron-builder copies that folder to `resources/tts`. The shell gives the Core that folder as `SHOWSTEWARD_TTS_MODELS`. Without the model the build stops; with `SHOWSTEWARD_ALLOW_NO_TTS=1` and no model there, it downloads nothing and builds without it, for trial builds only. In that case Read aloud has only the computer's own voices.

In development, set `SHOWSTEWARD_TTS_MODELS` to a folder holding `pocket/`. The shell passes `packaging/tts-voices` as the voices folder (`SHOWSTEWARD_TTS_VOICES`). `SHOWSTEWARD_TTS=fake` uses the test engine instead, which makes tones and loads no model and no PowerShell.
