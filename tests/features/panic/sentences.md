# The sentences about the panic button

Beside [the shared ones](../sentences.md), which come first. The steps have the names the Panic button page gives them: Stop alerts and effects, Hide the overlay, The music, Switch scene, Followers-only chat, Turn on shield mode, and the names of my own.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I set off panic from {string}` | Given, When | `I set off panic from "my phone"`: also `the dashboard`, `my deck`, `a hotkey` | I press the panic button on my phone |
| `I undo panic from {string}` | When | `I undo panic from "the panic bar"` | |
| `panic's steps say:` | Then | step, says: what each step of the panic bar says now | the step "The music" turns done |
| `{int} of {int} steps of panic are done` | Then | `5 of 6 steps of panic are done` | |
| `panic has {int} steps of my own` | Given, Then | | |
| `{int} of panic's steps are switched on` | Given, Then | | |
| `I put back {string} on its own` | When | `I put back "The music" on its own` | |
| `I put back everything but {string}` | When | | |
| `I press {string} on the panic bar` | When | `I press "Undo" on the panic bar` | |
| `the panic bar says {string}` / `the panic bar says:` | Given, Then | one line, or words | the red bar says |
| `the panic bar is {colour}` / `the panic bar closes` | Then | | the bar turns green |
| `I hold {string} for {time}` | When | `I hold "Panic" for 1 second` | |
| `I start holding {string}` | When | goes with the next one | |
| `the hold is broken off by {string}` | When | `the hold is broken off by "a second finger"` | I let go too soon |
| `I press the hotkey for {string}` | When | `I press the hotkey for "Panic"` | |
| `I have a hotkey for {string}` | Given | | |
| `the rule {string} leaves out {string}` | Then | `the rule "Hello" leaves out "Play a sound"`: the step is not done, and Activity says so | |
| `{string} is step {int} of {int}` | Then | `"The music" is step 3 of 6` | is under · above |
| `I undo removing {string}` | When | | I press "Undo" on the message |
| `{int} commands are held` | Then | commands of viewers that wait until panic is undone | |
| `I switch to the scene {string} from {string}` | When | `I switch to the scene "BRB" from "my deck"` | |
| `I set off panic, and 1 second passes` · `I set off panic, and undo it before the scene has changed` · `I undo panic, and set it off again before that is done` · `I undo panic, and close ShowSteward before that is done` | When | one sentence, as nothing may go by in between | I press Undo at once |
| `Twitch takes a while to answer` · `Twitch answers again` | When | what is asked meanwhile is answered then, late. `Twitch doesn't answer` is another story: ShowSteward gives up | |
| `my phone shows what panic did: {string}` · `my phone shows nothing of panic but its key` | Then | the card at the top of every page of the web deck | |
