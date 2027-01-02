# The sentences about alerts

Beside [the shared ones](../sentences.md), which come first.

- `{alert}` is here also `shop order`, `commission`, `watch streak` or `catch-up`.
- `{thing}` is here also a `widget`.
- **An alert with no name in front is a test, or one that is about nobody:** `the follow alert plays`. Where a viewer set it off, use the shared `Kettle_Kat's follow alert plays`.
- **After an alert has finished, the next one waits for the gap.** Say `When all the alerts have played` before the next thing, or let the gap pass: `And 2 seconds pass`. A test leaves no gap behind it.

## Alerts on stream

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the {alert} alert is playing/waiting` | Given, Then | `the follow alert is waiting` | a test follow is playing |
| `the {alert} alert doesn't play` | Then | `the cheer alert doesn't play` | the cheer alert never plays |
| `the {alert} alert finishes` | When | `the follow alert finishes` | |
| `the {alert} alert is taken off stream` | Then | `the follow alert is taken off stream`: at once, before its time is up | is skipped |
| `{int} alerts have played` | Then | `4 alerts have played`: since the story began | all 3 alerts have played |
| `{int} alerts are playing at the same time` | Then | `3 alerts are playing at the same time` | all three show on stream together |
| `I replay the {alert} alert` | When | `I replay the cheer alert`: "Replay" on its line in Activity | |
| `the {alert} alert looks as in {string}` | Then | `the raid alert looks as in "Neon"`: that theme's own card | Neon's own raid card plays |
| `each picture I can see has my {string} card` | Then | `each picture I can see has my "#f3e6cc" card`: by its pixels, after the time that has passed. Needs `@real-overlay` | |
| `every alert looks as in {string}` | Then | `every alert looks as in "Neon"`: its picture on the page | |
| `the alert on stream says:` | Then | `the alert on stream says:` words. One line for each; for one alone, the shared `viewers see` | the card says "…", "…" and "…" |
| `the alert on stream names {int} people` | Then | `the alert on stream names 6 people` | it names the first 3 of them |
| `{who}'s {alert} alert plays in its short version/at its full length` | Then | | |
| `{who}'s {alert} alert is stuck on stream` | Given | Its overlay never says that it has finished | |
| `the alert that waits is called {string}` | Then | `the alert that waits is called "5 follows"` | listed as "5 follows" |
| `these alerts are waiting:` | Given, Then | `these alerts are waiting:` alert. Exactly these | is still waiting · is cleared |
| `these alerts didn't play:` | Given | `these alerts didn't play:` who, alert, because | |

## What sets one off

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `a hype train starts/ends` | When | `a hype train starts`. In between, the shared `a hype train is at level 3` | |
| `{who} asked to stay private` | Given | `Rookwood asked to stay private`: before what they give | an anonymous gifted sub · a private donation |
| `the channel reward {string} plays an alert` | Given | `the channel reward "Hydrate" plays an alert` | |
| `these come in on Ko-fi:` | When | `these come in on Ko-fi:` who, what, for, amount. One straight after another | Kettle_Kat starts a Gold membership for £4.00 |
| `the donation from {who} is only listed, as {string}` | Then | | |

## Testing, approving and letting go

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I test the {alert} alert` | When | `I test the cheer alert`: its "Test" on the Alerts page, or "Test in OBS" on its own. From the dashboard it is the shared `I send a test cheer`, which plays nothing when the alert is off | I press "Test" beside Cheer |
| `I accept/reject {who}'s {alert} alert` | When | `I accept Kettle_Kat's follow alert` | I press "Accept" |
| `I accept the {alert} alert` | When | `I accept the catch-up alert` | |
| `{who}'s {alert} alert is waiting for my approval` | Then | also `the catch-up alert is waiting for my approval` | |
| `the {alert} alert is waiting for my approval` | Then | | |

## An alert's own page, its rule and its sizes

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the {alert} alert open` | Given | `I have the cheer alert open` | I am on the Cheer alert's page |
| `I have the rule of the {alert} alert open` | Given | `I have the rule of the raid alert open`: in the rule editor | |
| `I open the sizes of the {alert} alert` | When | | |
| `I have the sizes of the {alert} alert open` | Given | | |
| `I change the {alert} alert to have:` | When | `I change the cheer alert to have:` what, is | |
| `the {alert} alert is as it came` | Then | Its words, sound, time and sizes are the built-in ones | |
| `I put the {alert} alert back to how it came` | When | "Reset to built-in" | |
| `the {alert} alert was/wasn't changed in the rule editor` | Given | | |
| `its own page {can} change the {alert} alert` | Then | `its own page can't change the follow alert` | its own page only shows it |
| `the {alert} alert has {int} sizes` | Given | `the cheer alert has 20 sizes` | |
| `I try {int} bits on the {alert} alert` | When | `I try 50 bits on the cheer alert`: "Try an amount" | |
| `the size that plays is {string}` | Then | `the size that plays is "100 to 999"`, `"the main alert"` or `"nothing"` | |
| `I picked the animation {string} for the {alert} alert in {string}` | Given | `I picked the animation "First pop" for the raid alert in "Marquee"` | |

## Leaving a page, and two windows

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the settings of the widget {string} open` | Given | | |
| `I open the settings of the widget {string}` | When | | |
| `{string} of the {thing} {string} is changed to {string} in another window` | When | `"Send a chat message" of the rule "Tea time" is changed to "Theirs" in another window` | |
| `{string} of the {alert} alert is changed to {string} in another window` | When | also `of the sizes of the cheer alert` | |
| `{string} of the sizes of the {alert} alert is changed to {string} in another window` | When | | |

Ways out are buttons like any other: `I press "Back"`, `I press "Commands" on "the menu"`, `I press "Alerts" on "the path"`, `I press "Open library" on "Music"`, `I press "Quit ShowSteward" on "the tray icon"`, and `I close the Studio`.

## The dashboard and the Alerts page

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the Activity panel has these alert controls in one row:` | Then | control. Exactly these, in this order | |
| `the alert controls are in one row` | Then | | |
| `I make the Activity panel {int} pixels wide` | When | | |
| `I make the Activity panel narrower, a little at a time` | When | Down to the width where all that can move has moved | gets narrower and narrower |
| `the alert controls move into "More alert controls" in the order {string}` | Then | the first to go is first | |
| `{int} lines of Activity say {string}` | Then | `4 lines of Activity say "In the catch-up"`: a note, a button or a part of the line | |
| `the last line of Activity is {string}` | Then | `the last line of Activity is "Kettle_Kat followed"`: the oldest, as the newest is at the top | are in the order they came |
| `{string} is the main button` | Then | `"Catch up in one" is the main button` | |
| `I can press these on every line of the list:` | Then | button | |
| `I set these:` | When | `I set these:` setting, to. Many settings of one page | |
