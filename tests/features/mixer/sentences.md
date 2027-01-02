# The sentences about the mixer

Beside [the shared ones](../sentences.md), which come first. A sound has the name its row has: Microphone, Game, Alerts, Music, Effect sounds, or the name of the program. What viewers hear is `viewers can hear "Game" at 60`, a shared sentence; the ones here say what the mixer is set to, and what I hear.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I set in the mixer:` | When | the same columns, several at once | |
| `I set {string} to {int} in the mixer` | When | `I set "Game" to 60 in the mixer` | I move the Game to 60 |
| `{string} is at {int} in the mixer` | Given, Then | | the Game is at 90 |
| `I mute/unmute {string} in the mixer` | When | | |
| `{string} is/isn't muted in the mixer` | Given, Then | for any part | the mixer shows it muted |
| `the meter of {string} is empty` | Then | | |
| `these are silent in {string}:` | Given | `these are silent in "BRB":` sound | left out of it · unticked for |
| `{string} is silent in {string} in the mixer` | Given | one of them, for any part: `"Microphone" is silent in "BRB" in the mixer` | is silent in this scene |
| `I turn {switch} {string} for {string} in the mixer` | When | `I turn off "Microphone" for "BRB" in the mixer`: a scene, or "Lower it while I talk" for a sound | I untick my microphone |
| `I add {string} to the mixer` / `I take {string} out of the mixer` | When | a program or a device | |
| `{string} is in the mixer` | Then | | |
| `I rename {string} to {string} in the mixer` | When | | |
| `the sounds in the mixer are in this order:` | Then | sound | it is back where it was |
| `my games in the mixer are:` | Given | game | my games are Minecraft and Hollow Knight |
| `{string} is my game in the mixer` | Given | when there is one | |
| `I have the game {string}` / `I pick the game {string}` | Given / When | one on Game layouts, each with its own mix; `Default` is no game | |
| `I open/close the program {string}` | Given, When | `I close the program "Minecraft"` | my game is closed |
| `the program {string} is making sound` | Given | it is open too | a video plays in Chrome |
| `these programs are open:` | Given | program | |
| `viewers can hear every other sound at {int}` | Then | every sound but those the story just moved | the other three are at 80 |
| `viewers hear {string} only once` | Then | through one source alone | isn't heard twice |
| `I set {string} to {int} in my headphones` | When | the blue slider | I move the game's blue slider |
| `I turn on {string} in my headphones` | When | one that starts silent for me | |
| `I set {string} to {int} in Windows` / `Windows has {string} at {int}` | When / Given, Then | Windows' own volume mixer | |
| `the music and my alerts play for me on {string}` | Then | an output's name, or `the computer's default output` | |
| `I choose the voice {string}` / `my voice is {string}` | When / Given, Then | Clear, Natural, Radio, No change | |
| `the mixer has my microphone at:` | Then | what, is: numbers as Fine-tune says them | |
| `my microphone goes without {string}` | Then | `my microphone goes without "Take out breaths"` | |
| `nothing is recorded` | Then | neither by me nor by an assistant | |
| `I have listened to a recording of myself` | Given | recorded and played back, so "Play again" is there | |
| `I speak` | When | said into my microphone | |
| `these are changed in another window:` | When | sound, volume | |
| `I look at {string} in the mixer` | When | its own side of the page | |
| `I scroll down to the Mixer panel` | When | on the dashboard | |
| `I move the sliders:` | When | slider, to: what it then says | |
| `the sliders are at:` | Then | sound, volume: on the page or panel I look at | the page's Game slider is at 60 |
| `the mixer stands in for these in OBS:` | Given | source: muted in OBS by the mixer, not by me, so only while the mixer is on | "Mic/Aux" is muted in OBS for it |
| `the mixer's own program ends` / `starts again` | When | ended in Task Manager | the mixer stops |
| `the mixer's own program ends and can't start again` | When | | |
| `I press {string}, and it works` | When | `I press "Start it again", and it works` | |
| `OBS loads/unloads ShowSteward Mix` | When | | |
| `ShowSteward Mix is in every scene` / `in none of my scenes` | Then | | |
| `I delete ShowSteward Mix from {string} in OBS` | When | | |
| `my scenes in OBS are as they were` | Then | what was put in to try it is out again | nothing changes in OBS |
| `I keep the music out of the scene {string}` | Given | I pressed "Not in this scene", and it is in every other one | |
| `the source {string} is muted in OBS before the mixer is heard` / `isn't muted in OBS before the mixer stops` | Then | no moment with both, or with neither | |
| `Mute/Unmute {string}` as a step of a rule | Given | a source of OBS's: `Mute "Desktop Audio"` | |
| `I follow {string} on Music's Sources page` | Given, When | also `I stop following` | |
| `{string} {is} on the Music row` | Then | | |
| `{string} is kept out of my VODs` / `is in my VODs` | Then | | |
