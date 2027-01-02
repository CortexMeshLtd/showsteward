# The sentences about sounds and reading aloud

Beside [the shared ones](../sentences.md), which come first. A sound is a `{thing}`, named with its `#`: `the sound "#bonk" plays`, `I turn off the sound "#bonk"`. What it is like goes in a table, in the words of its editor. A sound's small alert is `{who}'s sound alert`.

## Playing and waiting

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the sound {string} costs {int} {currency}` | Given, When | `the sound "#bonk" costs 50 Coins` | |
| `the sound {string} has a channel point reward` | Given | | |
| `the reward {string} {can} be redeemed on Twitch` | Then | `the reward "#airhorn" can't be redeemed on Twitch` | the reward is paused |
| `these are waiting, in turn:` | Given, Then | `these are waiting, in turn:` who, what. Sounds and readings, exactly these; a reading by its words. For the dashboard also: played from, paid | 2 messages are waiting to be read |
| `nothing is waiting` | Then | | |
| `viewers hear these, one after another:` | Then | `viewers hear these, one after another:` what. Exactly these, each once the one before has finished | #one plays, then #two |
| `what viewers hear finishes` | When | the sound or reading playing now | #bonk has finished playing |
| `I skip what is playing` | When | "Skip" on the alert strip, for a sound, a reading or an alert | I press "Skip" |
| `I take out {string}` | When | `I take out "#one"`: "Take out" in the list of what waits | |
| `the layout on air has a/no Sounds widget` | Given, When | | |
| `a pretend viewer says {string} in chat` | When | in a rehearsal | |

## The page that lists my sounds

It is always looked at by somebody who opens it for the first time, unless a name says who had it open before.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the list page has:` | Then | `the list page has:` sound, wait. Exactly these, in this order | |
| `the list page says/doesn't say {string}` | Then | `the list page says "Sounds are off for now"`: and then no sounds | |
| `the list page of {string} has:` / `says {string}` | Then | `the list page of "KettleTwo" has:`: when I have had two channels | |
| `{who} opened the list page` | Given | | |
| `{who} sees the sounds {string} on the list page` | Then | with the page their browser kept, if it still may | |

## Reading aloud

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `ShowSteward is reading {string} from {who}` | Given, Then | `ShowSteward is reading "!tts" from Kettle_Kat` | |
| `I pause Read aloud` / `I let Read aloud go on` | When | | I press "Resume" |
| `Read aloud has the warning {string}` / `has no warning` | Given, Then | `Read aloud has the warning "My overlay is muted"`: also `My overlay isn't connected`, `There is no overlay in Break`, `My overlay is hidden in Gaming` | ShowSteward knows that |
| `my usual voice is {string}` | Given, Then | `my usual voice is "Stuart Bell"` | |
| `the command {string} reads with the voice {string}` | Given | | |
| `the voice {string} is on this PC` | Given | `the voice "Hazel" is on this PC`: one Windows already has | |
| `the voice {string} is taken off this PC` | Given, When | | |
| `viewers can hear a sentence read in the voice {string}` | Then | | |
| `I test Read aloud in OBS` | When | "Test in OBS" on the Read aloud page | |
| `Try it reads these as:` | Then | `Try it reads these as:` typed, read. The box "Sample message" and its answer | it says 'Read as: "…"' |
| `the voice says these as:` | Then | `the voice says these as:` typed, said | |

## My own voice

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I am making the voice {string}` | Given, When | its name given and my microphone chosen | |
| `I have a voice of my own called {string}` | Given | | |
| `there is no voice {string}` | Then | | |
| `I record the passage` | When | a good recording, stopped with "Stop" | |
| `I stop a recording that {string}` | When | `is too quiet`, `has 9 seconds of talking`, `has loud music behind me` | |
| `the recording stops and is checked` | Then | | |
| `the recording is refused, as {string}` | Then | | |

## The rest

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have {int} sounds` | Given, Then | `I have 500 sounds`: the ones the story has named are among them | |
| `I add the starter sounds:` | When | `I add the starter sounds:` sound | |
| `the page has/doesn't have the note about what became of my commands` | Then | | |
