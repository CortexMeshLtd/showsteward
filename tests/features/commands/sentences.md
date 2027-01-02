# The sentences of commands, rules, counters and quotes

What [the shared list](../sentences.md) can't say. Read it first: most lines here are made of those.

## What goes in the tables

These are the words to use for "what" in `I have the command "…", with:`, `the rule "…" has:` and the like. A row can be there more than once (two steps, two checks), and the rows are in the order of the page.

| Thing | "What" |
|---|---|
| `command` | Reply in chat · Also works as · Who can use it · Or anyone with · Cooldown (seconds for everyone) · Cooldown for each viewer · Mods skip the cooldown · Only while I'm live · Costs points · Hotkey · Group · Trigger · Check · Step · Uses · Last used |
| `command group` | On · Who can use them · Cooldown · Commands in it |
| `counter` | Count · Changes by · Lowest it can go · Start each stream at · Change it from chat · Command · Who can change it · Who can ask for the count · Reply · Hotkey · Deck button · Show on stream · Where · Line up · Number size · Last change |
| `quote` | The words · Who said it · Game · Date · Added by |
| `timed message` | Message (several with commas) · Posts every (minutes) · Only after (chat lines) · Only while I'm live · Also post when the stream starts, whatever the chat lines |
| `rule` | Trigger · Checks (all, any or none of them) · Check · Step · If it's triggered again while it is still running · If an action fails · Also play the normal … alert · Who gets pinged |

A trigger, check or step is written as the rule editor says it, with its own words after a colon: `Someone chats`, `The message contains "water"`, `Send a chat message: "Thanks!"`, `Wait 10 seconds`.

A command has no cooldown but the one it says, and `ShowSteward answers 1 time` counts from the last `When`.

## At any level

| Sentence | After | For example |
|---|---|---|
| `I have the {things} {string}` | Given | `I have the rules "Raid lights, Water"`: their names or numbers, in this order |
| `my {things} are in the order {string}` | Then | `my quotes are in the order "8, 7, 6"`: exactly these |
| `I have only the {thing} {string}` | Then | `I have only the rule "Water"`: of mine, or the command or the timed message |
| `I test the {thing} {string}, with:` | When | `I test the rule "Water", with:` what, is. What the test pretends |
| `the test says {string}` · `the test says:` | Then | `the test says "Check passed"` · line. Each row is part of one line of the result, in this order, and no other step is listed as run |
| `the step {string} of the rule {string} failed` | Then | and `… failed, as "Discord had trouble (error 500). Nothing was posted."` |
| `the {thing} {string} is changed in another window` / `… is as the other window left it` | When / Then | with `I save my older copy of the {thing} {string}` between them |
| `I press {string} on the counter {string}` | Given, When | `I press "+" on the counter "Deaths"`, with `{int} times` for quick presses |

## At @core

| Sentence | After | For example |
|---|---|---|
| `on stream, {string} is placed:` | Then | what, is |
| `a pretend mod says {string} in chat` | When | in a rehearsal |
| `I share the command {string} as the pack {string}` | When | `I share the command "!brew" as the pack "Friday games"` |
| `{string} is half way through being added` | Given | a file |
| `{service} is sent only:` | Then | what, is. Nothing beside these |
| `I paired a new Hue Bridge with the rooms {string}` | Given | |
| `my computer sleeps until {string}` | When | `my computer sleeps until "Friday 19:33"` |
| `I ask Twitch for {string}` | When | `I ask Twitch for "VIPs and moderators"`: one permission, as "Ask now" does |

## At @screen

| Sentence | After | For example |
|---|---|---|
| `the steps are:` | Then | number, step. A wait has no number |
| `{string} is open` | Then | a step, or a part that folds |
| `{string} is dimmed` | Then | |
| `each row of the list goes right across it` | Then | `each row of the list goes right across it`: no row stops before the list's edge | the table fills the page |
| `the keyboard goes through these in order:` | Then | what |
| `{string} is first in the list` | Then | |
| `the rule can use {string}` | Then | the values under a box, with commas |
