# @showsteward/core

Everything that owns state or a connection (settings, secrets, diagnostics, overlay server, IPC, and later Twitch, OBS, engine, scheduler, music). Runs headless as its own process; no `electron` imports. One folder per module under `src/`, each built by a factory that takes its dependencies (see `TESTING.md`).
