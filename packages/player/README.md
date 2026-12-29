# @showsteward/player

The overlay runtime used by the OBS overlay page, in-app previews and the Studio stage. Browser code only (web APIs, no Node, no Electron); imports only `@showsteward/protocol`.

- **Feed client** (`src/feed`): connects to `ws://<host>/feed`, answers `hello` with `ready`, reconnects with back-off (0.5 s doubling to 5 s), and gets a full state after every `ready` (the hub sends the overlay's latest state). If no state follows within 3 s it clears the page; while disconnected it keeps showing the last state. Sends only `ready` and `status`.
- **Layout** (`src/layout`): widgets on a fixed canvas (1920x1080 by default) scaled to the source; `?view=<name>` shows a named subset, optionally a region of the canvas.
- **Widget host** (`src/widgets`): a registry of widget types; instances are mounted, updated and removed from the layout. A widget that throws is removed and reported; the page carries on. The built-in ones are in `defaultRegistry` (`src/player.ts`).
- **Chat** (`src/widgets/chat.ts`): `overlay.chat.message` lines, newest at the bottom; `overlay.chat.delete`, `overlay.chat.clear_user` and `overlay.chat.clear` take them off. Names in the viewer's colour, adjusted for contrast (`chat-colour.ts`); built-in badge marks; Twitch emote images from `static-cdn.jtvnw.net`. Props: `maxLines`, `fadeAfterSeconds`, `fontSize`, `align`, `surface`, `hideCommands`, `hiddenNames`.
- Widgets put every feed string on screen as text, never as HTML. The event shapes are protocol's (`packages/protocol/src/overlay-widgets.ts`), read through `src/widgets/feed-events.ts`. Looks are in `page/player.css`, themeable through `--ss-*` custom properties.
- **Frame loop** (`src/frames`): one `requestAnimationFrame` loop that runs only while a widget asks for frames. An idle page requests no frames and runs one timer, the 30-second status keepalive.
- **Audio graph** (`src/audio`): buses (alerts, effects, music, voice) into a master, volume glides, ducks scheduled on the audio clock from the pure curve in `duck-envelope.ts`. The AudioContext is created on first use and suspended when nothing holds it.
- A widget's own look is drawn in a closed frame over the built-in one, which stays underneath: `src/looks` is the page's side (opening it, its values, trying again, the watch for slow ones) and `src/look-frame` the one script inside it, bundled as `look.js`. What a look may hold is in `@showsteward/protocol/widget-look-rules`, and the frame's policy in `packages/core/src/overlay-server/look-page.ts`. Every kind of widget has one, and so have name tags and the instant replay. Those with a video in them are drawn from the page, by `src/looks/page-look.ts`, in a frame without scripts.

## The page

`page/index.html` and `page/player.css`, plus `player.js` bundled from `src/page.ts`. A bundle is needed because the browser cannot resolve `@showsteward/protocol` and `zod`.

`pnpm build` runs `scripts/build-page.mjs` after `tsc -b`: Vite (lib mode, one ES module, target Chrome 127) writes `player.js` with `index.html` and `player.css` to `dist/overlay-page/`. Serve that folder from the overlay server as the mount `overlay`: `http://127.0.0.1:<port>/overlay/`, `.../overlay/?view=chat`, `.../overlay/?overlay=music`.

The same script bundles `src/music-page.ts` as `music.js` beside `page/music.html` into `dist/music-page/`, the mount `music`: the page OBS plays as "ShowSteward Music", and the app's own Listen player (`?listen=<key>`). Its parts are in `src/music`: `client.ts` (the connection, `/music-feed`), `engine.ts` (two decks, crossfade, resync), `graph.ts` (the sound graph), `levelling.ts` and `output.ts` (the sound device). It draws nothing and decides nothing: the Core's player says what plays.

The same script makes `dist/theme-page-file/theme-page.html` (`scripts/theme-page.mjs`): the web page a theme is exported as, whole in one file, with its script (`src/theme-page`), its styles (`page/theme-page.css`) and Bungee and Nunito inside it with their licences. It isn't served: the Core puts a theme's lines, picture and font in its marked places and saves it (`packages/core/src/overlay/theme-page.ts`). Its Content-Security-Policy allows that one script and those styles, by their hashes, and no network. A theme's widget looks are drawn by `src/theme-page/widget-looks.ts`: checked with the Core's own checker, rebuilt from the allowed list by `src/look-frame/build.ts` as the overlay does, each in a sandboxed frame that can't run scripts, with its pictures and fonts from `blob:` addresses. The page reads the theme with the Core's own reader (`@showsteward/protocol/theme-page`), and what each line may hold is taken from the theme settings' schema as it is built. Its layout is the approved one in `docs/v2/mockups/theme-page-example.html`.

## State

The Core publishes a `PlayerState` with `publishState(<overlay name>, state)`. Its schema is `playerStateSchema` in `packages/protocol/src/overlay-player.ts`; `src/state/player-state.ts` re-exports it.
