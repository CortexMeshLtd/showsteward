# The sentences about decks and hotkeys

Beside [the shared ones](../sentences.md), which come first. `my phone`, `my tablet`, `my Stream Deck` and `my Loupedeck` say the same things the same way.

## Pressing

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press {string} on my Stream Deck {int} times` | When | quickly, one after another | twice within 3 seconds |
| `I hold down {string} on my …` / `I let go of {string} on my …` | When | `I hold down "Hold to lower music" on my phone` | |
| `I turn the dial {string} {int} clicks up/down` · `I press the dial {string}` | When | `I turn the dial "Stream volume" 5 clicks up` | |
| `I hold the hotkey {string} for 2 seconds` | When | `I hold the hotkey "Ctrl + Alt + ↑" for 2 seconds` | |
| `I press the media button {string}` | When | `I press the media button "Next track"`: on a keyboard or headphones | |

## How a button or a key looks

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `on my phone, {string} is {string}` · `on my Stream Deck, …` | Then | `on my Stream Deck, "Run an ad" is "amber"`: `lit`, `plain` or `amber` | the key goes dark · the button isn't lit |
| `on my phone, {string} says {string}` · `on my Stream Deck, …` | Then | `on my Stream Deck, "Add 1 to Deaths" says "13"`. A dial's strip too. What a Loupedeck's key says is drawn by its own plugin, so the Core shows only `my Loupedeck is told of:` | shows 13 big |
| `on my Stream Deck, {string} has {string}` | Then | `on my Stream Deck, "every key" has "an amber dot"`, `the warning triangle`, `the title Deaths` | |
| `my phone is told {string}` | Then | the answer to a press | the phone says why |
| `the Stream Deck plugin says {string}` | Then | the words in a key's settings | |
| `my Loupedeck is told of:` | Then | kind, name, with: `counter`, `Deaths`, `at 14`. Other things may be told too | on my Loupedeck, "Deaths" says "14" |

## What is on them

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my Stream Deck has the keys:` | Given | key, with | "…" is on a key |
| `my phone's deck has {string} on the page {string}` | Given | `my phone's deck has "Shield mode on or off" on the page "Main"` | |
| `I put {string} on an empty place` | When | in the deck layout | |
| `I change the Label of {string} to {string} on the {string} layout` | When | layouts: `phone` and `tablet` | |
| `the {string} layout has {string}` / `has no {string}` | Then | `the "tablet" layout has "Shield"` | the tablet's button says |
| `these hotkeys are set:` | Given, Then | hotkey, keys: `Ctrl Alt P`, or `Not set`. What isn't in the table isn't looked at | "…" is on Ctrl Alt P · its row stays, with no keys |
| `I start setting the keys for {string}` · `1 minute passes, with no key pressed` | When | all my hotkeys are let go meanwhile | |
| `alerts were paused {int} times` | Then | since the story began | alerts pause once |
| `I set the hotkey {string} to {string}` · `I clear the hotkey {string}` · `there is no hotkey {string}` | When · When · Then | `I set the hotkey "Replay the last alert" to "Ctrl + Alt + R"` | |

## Who gets in

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my paired devices are:` · `I have no paired devices` | Then | name | it is still in my list |
| `the Decks page shows a code` · `{string} types the code` · `{string} has typed the code` | Given · When · Given | `"Pixel 8 · Chrome" types the code` | my phone asks to be paired |
| `I leave the Decks page` | When | its code goes with it | I open the Home page |
| `my phone hears nothing from my PC for {int} seconds` | When | at @screen: the phone's page notices it | |
| `my PC hears nothing from my phone for {int} seconds` | When | at @core: ShowSteward takes the phone to have gone | my phone loses the Wi-Fi |
| `{string} {can} press its buttons` | Then | `"iPhone · Safari" can't press its buttons` | it can press nothing |
| `I made the key {string}, which may {string}` | Given | `I made the key "Companion", which may "Look, Control"` | |
| `{string} asks to {string}` · `{string} is told {string}` | When · Then | an app, a website or a phone, by its name | it is refused |
| `the {string} {is} connected, and its plugin's version is known` | Then | `the "Loupedeck" is connected, …` | |
