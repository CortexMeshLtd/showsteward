# ShowSteward

A free desktop app for Twitch streamers, for Windows and Mac. It runs beside OBS and looks after the rest of the show: alerts, overlays, chat, commands, music, sound, donations and your mods. There is nothing to pay for and no premium version.

**[Download](https://showsteward.com/download/)** · [What it does](https://showsteward.com/features/) · [Guides](https://showsteward.com/guides/) · [Questions](https://showsteward.com/questions/) · [Report a problem](https://github.com/CortexMeshLtd/showsteward/issues)

![ShowSteward's dashboard, with chat, activity, music and the running order side by side](site/img/shots/dashboard-1600.webp)

## What is in it

- **Alerts and overlays** for one OBS browser source, with a layout and theme editor, and HTML and CSS if you want them.
- **Chat, commands and moderation**, with a page your mods can open in a browser.
- **A running order** for the show, with scenes, timers, a check before you go live and a recap after.
- **Music and a sound mixer**, with separate volumes for you and your viewers.
- **Points, games, giveaways, quotes and polls.**
- **Donations** from Ko-fi, StreamElements and charity services.
- **Stream Deck and Loupedeck plugins**, global hotkeys, and a deck page for your phone.

Your settings, sign-ins and viewers' details are stored locally on your computer and we have no access to them. A few features need something on the internet, such as Ko-fi and the mods' page. They go through a small relay, which is in this repository too. [apps/relay](apps/relay/README.md) says exactly what it keeps and for how long, and so does the [privacy page](https://showsteward.com/privacy/).

## Get it

Download it from [showsteward.com](https://showsteward.com/download/). Official copies come only from there. ShowSteward tells you when there is a newer version.

## Build it yourself

You need [Node.js](https://nodejs.org) 24 or newer, [pnpm](https://pnpm.io), and [Rust](https://rustup.rs) for the tray icon and the sound mixer.

```
pnpm install
pnpm dev
```

`pnpm dev` builds the app and opens it with a data folder of its own (`.dev-data`), so it never touches an installed copy. `pnpm dev:stop` stops it, and `pnpm package` makes an unsigned installer. [TESTING.md](TESTING.md) has the tests.

## Finding your way round

| Folder | What it is |
|---|---|
| `packages/core` | Everything ShowSteward knows and does: settings, Twitch, OBS, rules, music, donations. It runs on its own and never needs a window |
| `packages/protocol` | The messages the parts send each other |
| `packages/player` | The overlay OBS shows |
| `packages/ui` | Buttons, lists, icons and colours the windows share |
| `apps/desktop` | The app's windows, its installer and its updates |
| `apps/relay` | The small service behind Ko-fi, sign-ins, the sounds page and the mods' page |
| `apps/streamdeck-plugin`, `apps/loupedeck-plugin` | The deck plugins |
| `apps/tray-helper`, `apps/mixer-engine` | The tray icon and the sound mixer, in Rust |
| `site` | showsteward.com |

To make something that talks to ShowSteward, start with [the Remote API](docs/remote-api.md).

We work in a private repository, and each release is put here as one commit. That is why the history is short, and why comments mention things like "decision 65", "lesson 57" or "S-20": those are our own notes and drawings (the files named under `docs/v2`), which aren't published.

## Problems, ideas and changes

- **Something is wrong, or missing:** [open an issue](https://github.com/CortexMeshLtd/showsteward/issues). [What to put in a report](https://showsteward.com/report/).
- **A security problem:** please tell us privately. [SECURITY.md](SECURITY.md) says how.
- **You want to change something:** [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence, in plain words

*This is a summary, not the licence. [LICENSE.md](LICENSE.md) is the licence, and it is the version that counts.*

ShowSteward is free to use, including on streams and other content that earn you money. You can read the code, build it, change it for your own use, and send changes to the project. You may not redistribute it, re-host it, or put it out under another name or branding ([TRADEMARKS.md](TRADEMARKS.md)). So it is source-available, not open source. Parts made by other people, such as Electron, FFmpeg, the fonts, the music and the sounds, keep their own licences: see [THIRD-PARTY-NOTICES.md](apps/desktop/packaging/THIRD-PARTY-NOTICES.md) and [SOURCES.md](packages/core/built-in-assets/SOURCES.md). The Loupedeck plugin is under the MIT licence.

The licensor is Cortex Mesh Ltd. ShowSteward is not affiliated with Twitch, OBS, Ko-fi or any other service it works with.
