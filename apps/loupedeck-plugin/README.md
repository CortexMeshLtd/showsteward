# ShowSteward for Loupedeck

A plugin for the Loupedeck Live, Live S, CT and Razer Stream Controller, and the Logitech MX Creative Console, that runs ShowSteward from keys and dials. Keys light up when a toggle is on, counters show their count, and the music key shows what is playing. It is MIT-licensed ([LICENSE](LICENSE)), unlike the rest of ShowSteward.

It is a thin client of ShowSteward's [Remote API](../../docs/remote-api.md) on this computer: it reads the action list and choices, keeps the state feed open, and sends each press as `POST /actions/run`. So it offers the same actions as hotkeys and decks, and anything new in the action list shows up without a plugin update.

## What it offers

In the Loupedeck software the plugin is called **ShowSteward**, with its actions in ShowSteward's own groups (Alerts, Music, OBS, Twitch, Chat and so on):

| Kind | What it is | What the key or dial shows |
|---|---|---|
| Keys | Every press action: skip or replay an alert, next track, one key per OBS scene, command, effect, rule, counter (add, take away, reset), playlist and wheel, one key per ad length (30 to 180 seconds), clip, marker, end a poll, lock a prediction and so on | The action's icon and name. A scene key says **Showing** on the scene that is live; the music keys show the track; a counter's keys show its count in large type; a key for a deleted command, rule, effect, playlist or wheel says **Deleted**; OBS keys say **OBS not connected** |
| Switches | Every toggle: pause alerts, mute alert sounds, hold alerts, play or pause, mute the music, mic mute (the first mic, or each named mic), record, chat modes, shield mode, **Hold to lower music**, each overlay widget (in every layout that has it, and in each of its layouts alone when it is in more than one) and the whole overlay | Two states, so a key can have its own picture for each. Lit (pink edge) while on, with a short status such as **3 waiting**, **On, 30s**, **Muted**, **Showing** or **Hidden**. The whole overlay's key is lit while it is hidden, and red with **By panic** while the panic button hides it |
| Dials | Every slider in the action list: stream volume and listen volume today | The level as a percentage. Turning sets it (2% a click); pressing a music dial plays or pauses the music |
| Mixer dials | Two for each of the mixer's sounds: one for what viewers hear, and one, **in your headphones**, for what you hear | The sound's name, its volume, and a bar with its icon (headphones for yours). Turning sets the volume (2% a click); pressing mutes or unmutes it, on that side only. **Muted**, in red, while viewers can't hear it; **Off** while the mixer is off. There are Louder, Quieter and Mute keys for each too |
| Counter dials | One per counter | The count. Turning adds or takes away the counter's step per click |

"Run an ad" asks first, as on a deck: the first press says **Press again to confirm**, and a second press within 4 seconds runs it. A failed press shows ShowSteward's reason on the key for a few seconds. **Hold to lower music** latches: one press lowers the music, the next brings it back, because a Loupedeck key has no "held down".

The panic button asks the same way, with **Press again to confirm**, where a Stream Deck and the web deck want it held for a second. The Logi Actions SDK tells a plugin's command only that a key was pressed (`PluginDynamicCommand.RunCommand`); it has no key down, key up or long press, so a plugin can't time a hold. The action list's own rule covers it: a deck that can't tell a hold asks first instead. The SDK also says nothing of which Loupedeck or MX device is plugged in, and has no way to open the Logi software, so the Loupedeck row on Decks shows the plugin's version only.

An overlay widget's key switches it: one press shows it, the next hides it. To always show, always hide, or put it back after a while, use a Stream Deck key or a web deck button, whose settings can say so.

Not offered: OBS filters and saved polls and predictions (they need set-up on a deck button, which the Loupedeck can't do), and the window actions (dashboard and compact mode), which only hotkeys run.

While ShowSteward isn't running every key says **ShowSteward not running**. The plugin keeps looking quietly (every 2 seconds) and connects by itself when ShowSteward starts; pressing a key looks at once. Keys keep their names while ShowSteward is closed: the last action list is kept in the plugin's data folder.

## Connecting

There is nothing to set up: the plugin connects by itself to the ShowSteward running on the same computer.

While ShowSteward runs it keeps `local-connection.json` (its process id, its port and a key made fresh at each start) in `%LOCALAPPDATA%\ShowSteward` on Windows and `~/Library/Application Support/ShowSteward` on a Mac, whichever data folder it uses, so `pnpm dev` is found too. Only your own account can read it. The plugin reads it, only ever connects to `127.0.0.1`, and says it is the Loupedeck plugin and its version, which ShowSteward shows in **Studio, Connections, Decks**. It never logs or keeps the key. It reads the file again every 5 seconds, so it follows ShowSteward when it restarts. A file left behind by a ShowSteward that has stopped is ignored.

If keys say **ShowSteward can't connect**, ShowSteward is running but refused the plugin: quit ShowSteward and start it again. `SHOWSTEWARD_CONNECTION_DIR` points both at another folder, for tests and throwaway copies.

## Building

Needs the .NET 10 SDK, the Loupedeck software or Logi Options+ (for the Logi Plugin Service's `PluginApi.dll`, which is referenced where it is installed and never copied, committed or shipped) and LogiPluginTool (`dotnet tool install --global LogiPluginTool`). No NuGet packages.

```
pnpm build:loupedeck
```

This generates `src/Remote/Icons.g.cs` from the app's icons (`packages/ui/src/icons/icons.tsx`), builds the plugin into `build/plugin`, builds and runs the tests, then packs `build/ShowSteward_<version>.lplug4` with `logiplugintool pack` and checks it with `logiplugintool verify`. It is not part of `pnpm build` or `pnpm test`. `build/` is ignored by git; a copy of the packed file goes into `release/`, which is committed, because the release workflow can't build it.

It never installs anything: unlike Logitech's template there is no `.link` file in the Logi Plugin Service's Plugins folder and no reload, so building can't change the Loupedeck software you stream with.

## Installing

Double-click `build/ShowSteward_<version>.lplug4`; the Loupedeck software installs it, or updates the copy already there. To remove it, use the plugin list in the Loupedeck software.

## Tests and tools

`tests/` is a console program, so the tests need no download. `pnpm build:loupedeck` runs it; after a build, `dotnet build/tests/ShowStewardPluginTests.dll` runs it again. What ShowSteward sends is in `tests/samples.json`, which `pnpm test` checks against ShowSteward's own schemas: change it there when a field changes, and these tests say what the plugin no longer reads. It also has:

- `preview <folder>`: draws sample keys (a Loupedeck Live's 4 by 3, more keys, and an MX Creative Keypad) as PNG files, to check how they look.
- `icon <svg> <png>`: makes `metadata/Icon256x256.png` from the app's icon.
- `live <connection folder>`: connects by itself as the plugin does to the ShowSteward whose `local-connection.json` is in that folder, and presses a few things. `node --import tsx --conditions=@showsteward/source apps/loupedeck-plugin/scripts/live-check.mjs` starts throwaway ShowStewards (temporary data and connection folders, fake Twitch, ports picked by the system), runs it against them, and checks that it follows a second copy and a restart.

`packages/core/src/remote-actions/plugins.unit.test.ts`, part of `pnpm test`, checks that the plugin keeps up with the action list: its icons, the toggles it lights, and the targets it offers keys for.

## Notices

Nothing else is bundled: the package holds the plugin's own DLL, its icon and `LoupedeckPackage.yaml`. Its icons are ShowSteward's own. The name "ShowSteward" and the ShowSteward logo are not covered by the MIT licence: see [TRADEMARKS.md](../../TRADEMARKS.md).
