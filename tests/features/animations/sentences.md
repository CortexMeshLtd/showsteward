# The sentences about animations

Beside [the shared ones](../sentences.md), which come first. An animation is a `{thing}`, so making, renaming, moving, deleting and testing one is said there: `I change the animation "Party" to have:` Folder, Cosy.

What an animation is like, in `with:` and `has:`: Words, Folder (`Base animations` when it isn't said), Made with, Made by, Length, Comes in, Leaves, Sound, Effects, Files, Where it shows, Size, Volume, Show who set it off, Used by. `My name bar` is made from the Name bar example, so it stays until I hide it. `my animations are:` has my own only, the newest first.

One play is over before the next `When`, unless the story says what is still playing or waiting.

## What plays it

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} plays the animation {string}` | Given, Then | `"!hype" plays the animation "Hype burst"`, `"Follow" plays the animation "Party"`: a command, an alert or a reward, by its name. As a Given it makes both, the command with no cooldown and no reply | the command "…" plays "…" · Follow plays my animation "…" |
| `these play the animation {string}:` | Given | `these play the animation "Party":` what | a scenario for each thing that can play it |
| `nothing plays the animation {string}` | Given | | nothing uses it |
| `I choose the animation {string} for {string}` | When | `I choose the animation "Confetti burst" for "Follow"`: ticked and saved, in the theme on stream | I tick "…" and save |
| `I take the animation {string} off {string}` | When | `I take the animation "Party" off "Follow"`: unticked and saved | I untick it |
| `I test the animation {string} for {string}` | When | `I test the animation "My name bar" for "Follow"`: "Test first", before anything is saved | |
| `no animation plays` | Then | | |
| `the music is lowered while it plays` / `as loud as before while it plays` | Then | | |

## Copies, versions and files

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I copy the animation {string}` | When | `I copy the animation "Hype burst"`: to Base animations. With `to the folder {string}`, to a theme's | I make a copy of · I press "Make a copy to edit" |
| `I type {string} in the animation {string}` | When | `I type "Hello" in the animation "My text pop"`: typed, and not saved | I have typed something new without saving |
| `the animation {string} has {string} typed and not saved` | Then | | |
| `I save the animation {string} with {string}` | When | `I save the animation "My text pop" with "Hello"`: these are its words now. With `over the newer one` at the end, once I know that somebody else saved it since I opened it | I saved something new · I press "Keep mine" and save |
| `the animation {string} is saved with {string} in another window` | When | an assistant's change is the same | my AI assistant changes it |
| `the animation {string} has these versions:` | Given, Then | `the animation "Pop" has these versions:` version, words. The last is the one saved now | I have saved it twice since I made it |
| `the animation {string} has {int} earlier versions` | Then | | |
| `I export the animation {string}` | When | With `, with:`, what I changed: Made by, Left out | |

What is in a file somebody sent, in `I have the file {string}, with:` Animation, Words, Files, Fonts, Made by, Licence, Folder, Size, or Really when it isn't what it seems.

## On the pages

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} shows its picture` | Then | `"Confetti burst" shows its picture`: a tile that isn't empty | its picture shows and doesn't move |
| `I am typing just after its name in the HTML` | Given | | the cursor is after its name |
| `{string} goes in where I am typing` | Then | | it goes into the HTML just after the name |
| `the preview shows the video {string}` | Then | `the preview shows the video "over the whole screen"` | |
| `the animation {string} fills the screen and flashes {int} times in a second` | Given | | |

`the keyboard is on "HTML, line 5"` is where the cursor is, and `I type "…" in "HTML, line 5"` puts it on that line.

## One that stays

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I hide the animation {string}` | When | | I press "Hide it" |
| `the animation {string} plays its way out` | Then | Then `on stream, "…" isn't showing` | |
| `I refresh my overlay in OBS` | When | | I refresh the overlay's source |
| `on stream, the words of {string} come in from the left for 1 second, to where they were` | Then | for a file from before animations were HTML, with `Words come in` "from the left, for 1 second" | it moves as it did |
| `on stream, {string} is where it was in {string}` | Then | `on stream, "Pink card.svg" is where it was in "Old party"` | it looks as it did |
