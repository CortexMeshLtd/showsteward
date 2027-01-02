# The sentences about OBS

Beside [the shared ones](../sentences.md), which come first. OBS's own words are used for what is in OBS: scene, source, filter, profile, scene collection, Track 2.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `in OBS, {string} is {string}` | Given, Then | `in OBS, "Boss name" is "Boss time"`: a text, a picture's file, `60%`, `playing`. Hidden or shown is the shared `the source … is hidden in the scene …`, and a filter has the next but one | the text changes to |
| `in OBS these are:` | Given | what, is: several at once | |
| `Track {int} is {switch} for {string} in OBS` / `I turn {switch} Track {int} for {string} in OBS` | Given, Then / When | `Track 2 is off for "Mic/Aux" in OBS` | |
| `OBS also has the scene collection {string}, with:` | Given | scene, layout | |
| `I open the profile {string} in OBS` / `OBS has the profile {string} open` | When / Given, Then | | |
| `OBS's settings are as they were` | Then | | its settings are left alone |
| `only the WebSocket server has changed in OBS's settings` | Then | also `nothing has changed in OBS's settings` | every other setting is as it was |
| `OBS is open with its WebSocket server off` / `OBS is closed with …` | Given | | OBS's remote control is off |
| `OBS's WebSocket server is on` | Then | | |
| `OBS's own settings have the password {string}` | Given, When | | |
| `OBS has been connected since {string}` | Given, Then | `OBS has been connected since "19:05"` | |
| `OBS stays open` | Then | | OBS isn't closed |
| `the recording has {int} chapters called {string}` | Then | | |
| `OBS has {string} at {string}` | When | `OBS has "Dropped" at "1%"`: a figure as the OBS panel's Details names it, over the last minute; and `Free disk space` | 1% of frames didn't arrive |
| `OBS warns of {string}` | When | on a screen: the same words | |
| `the {panel} panel says {string} in {colour}` | Then | `the OBS panel says "Mic muted" in red` | |
| `the pill at the top says {string}` / `… in {colour}` | Given, Then | `the pill at the top says "OBS closed" in grey` | |
| `the OBS step of setup is finished` / `not finished` | Then | | setup ticks the step |
| `my own OBS …` | Given | @by-hand only: the real program | |
