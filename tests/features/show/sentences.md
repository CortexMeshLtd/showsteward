# The sentences about my show, my stream and the dashboard

Beside [the shared ones](../sentences.md), which come first.

## The dashboard and its panels

- `my dashboard has:` is a map of the panels as they stand: a column for each column of the screen (`left`, `middle`, `right`, or `one column`), and in each cell the panel that is there. A panel in two cells beside or under each other fills both.
- `the top bar has, from left to right:` is all of it in this order, and nothing else, but for the two icons Help and Panic.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my dashboard has:` | Given, Then | `my dashboard has:` the map above | Music is beside OBS · Chat fills the left |
| `I am editing the {string} layout as it started` | Given | `I am editing the "Landscape" layout as it started` | |
| `I am editing my layout, with:` | Given | `I am editing my layout, with:` the map above | |
| `I hold the panel {string} over the right of {string}` | When | `I hold the panel "Music" over the right of "OBS"`: dragged, and not let go of | |
| `the {panel} panel's header has, from left to right:` | Then | `the Activity panel's header has, from left to right:` button | |
| `the tabs of the {panel} panel say:` | Then | `the tabs of the Activity panel say:` tab, says. Each tab is pressed in turn | |
| `the {panel} panel shows at least {int} lines` | Then | `the Activity panel shows at least 4 lines` | |
| `the Counters panel shows at least {int} of my counters` | Then | `the Counters panel shows at least 4 of my counters` | |
| `no panel needs the dashboard to be scrolled` | Then | | everything fits on the screen |
| `the {panel} panel is {int} wide` | When | `the Activity panel is 340 wide` | |
| `every panel's header is one row, all as tall as each other` | Then | | |
| `every panel is as wide as I made it` | Then | | with the sizes I gave them |
| `as {window} gets narrower, this happens in this order:` | Then | `as the dashboard gets narrower, this happens in this order:` what, then. Also `as the Activity panel gets narrower` | |
| `the top bar has, from left to right:` | Then | `the top bar has, from left to right:` what | the top bar says … and … |
| `the dashboard's warnings are:` | Then | `the dashboard's warnings are:` warning, colour, buttons. Exactly these rows, in this order | |
| `the key {string} goes through, in this order:` | Then | `the key "Down" goes through, in this order:` button | |
| `these keys change its size:` | Then | `these keys change its size:` key, and what the panel is then | |
| `the Studio is open at {string}` | Then | `the Studio is open at "Warnings, Ad breaks"`: the page, then the part of it or the thing that is open | the Studio opens on |
| `I follow an old link to {string}` | When | `I follow an old link to "Music"` | |

## My stream on Twitch

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I save the stream info, with:` | When | `I save the stream info, with:` what, is | |
| `I change {string} to {string} on Twitch's own site` | When | `I change "Category" to "Art" on Twitch's own site` | |
| `only OBS can say that I am live` | Given | `only OBS can say that I am live`: Twitch hasn't answered yet, so with OBS gone too nobody can say | |
| `my stream drops for {time}` | When | `my stream drops for 9 minutes`: it goes, that long passes, and it comes back | my stream drops, and 9 minutes pass, and it comes back |
| `my ads on Twitch are:` | Given, Then | `my ads on Twitch are:` what, is: Next ad, Length, Pre-roll free, Snoozes left, Next snooze, Next ad I can run | |
| `I snooze the next ad` · `I run an ad of {time}` | When | `I run an ad of 90 seconds` | |
| `while ads play, OBS goes to the scene {string}` | Given | `while ads play, OBS goes to the scene "BRB"` | |
| `my panic scene is {string}` | Given | `my panic scene is "Technical difficulties"` | |
| `the scene {string} is deleted in OBS` | When | `the scene "BRB" is deleted in OBS` | |
| `Twitch says, in this order:` | When | `Twitch says, in this order:` what, how far apart | |
| `my follower goal on Twitch is {string}, at {int} of {int}` · `my follower goal on Twitch is at {int} of {int}` · `my follower goal on Twitch ends` | Given, When | `my follower goal on Twitch is "Road to 500", at 412 of 500` | |
| `ShowSteward's answer in chat begins {string}` | Then | `ShowSteward's answer in chat begins "Clipped by SubSam:"`. Only where the end can't be known | |

## My schedule

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my schedule on Twitch is:` | Given, Then | `my schedule on Twitch is:` title, day, starts, length, category, how often, running order, cancelled. After Then it is all of it | |
| `nothing is on my schedule` | Given, Then | | my schedule is empty |
| `{string} is on my schedule on {string}` | Given, Then | `"Survival" is on my schedule on "Friday 19:00"` | |
| `my next stream is on {string}` | Given, Then | `my next stream is on "Friday 25 December at 19:00"` | |
| `I add to my schedule:` | When | `I add to my schedule:` title, day, starts, length, how often | I fill in the form and press Add to Twitch |
| `I change {string} on my schedule to have:` | When | `I change "Survival" on my schedule to have:` what, is | I move it to 20:00 |
| `I delete {string} from my schedule` · `I delete everything from my schedule` · `I cancel the next {string}` | When | `I cancel the next "Weekly build"` | |
| `I rename {string} to {string} on Twitch's own site` | When | `I rename "Weekly build" to "Boss night" on Twitch's own site` | |
| `I set my holiday from {string} to {string}` | When | `I set my holiday from "18 December" to "24 December"` | |
| `Twitch shows I am away from {string} to {string}` · `Twitch doesn't show I am away` | Given, Then | | |
| `Twitch refuses to {string}` | Given, When | `Twitch refuses to "cancel a week"`: that one thing, and it takes the rest | |
| `Twitch loses {string} while I move it` | When | `Twitch loses "Survival" while I move it`: taken off, and refused at the new time and the old one | |
| `{string} {is} offered` | Then | `"Use tonight's" isn't offered`: what the Core offers the page | |
| `the running order {string} is picked` · `I pick the running order {string}` | Given, When, Then | `the running order "Survival" is picked` | |

## Raids and Discord

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `these channels are live:` | Given, When | `these channels are live:` channel, category, title, tags, viewers, I follow, label | |
| `I start/started a raid on {string}` | Given, When | `I start a raid on "BlockByBlockBea"` | |
| `the raid on {string} has {time} left` | Given, Then | `the raid on "BlockByBlockBea" has 60 seconds left` | |
| `my raid on {string} goes with {int} viewers` | When | `my raid on "BlockByBlockBea" goes with 128 viewers`: Twitch says that it went | |
| `no raid is counting down` | Then | | the countdown is over |
| `I connect Discord with the address of {string}` | When | `I connect Discord with the address of "my webhook"` | |
| `Discord has {int} post(s) from me` | Then | `Discord has 1 post from me`: since the story began | it is posted once |
| `a clip is made by {string}` | When | `a clip is made by "my deck button"` | |
| `the recap of my real stream is ready` | When | | |

## Warnings

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `OBS hears nothing from {string} for {time}` | When | `OBS hears nothing from "Mic/Aux" for 2 minutes`: that long passes. It stays silent until `OBS hears "Mic/Aux"` | my microphone is silent |
| `OBS hears {string}` | Given, When | `OBS hears "Mic/Aux"` | I talk |
| `my waiting scenes are {string}` | Given, Then | `my waiting scenes are "BRB, Starting soon"` | |
| `{string} is up too long after {string}` | Given, When | `"BRB" is up too long after "Gameplay"`: up for 10 minutes, and Gameplay was before it | |
| `{string} is on my deck` · `my deck's {string} says {string}` | Given, Then | `my deck's "Warnings" says "All good"` | |

## My running order

- `my show {string} has the parts:` may have the columns part, scene, says, planned, moves on by itself. After Then it is exactly these, in this order.
- `the part {string} does:` is what, is: the names under "Add something", exactly these and in this order.
- A hotkey, a deck button or a rule within a second of the last move, start or end is taken for a slip and ignored: put `2 seconds pass` before the next one. The dashboard's own buttons aren't.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the part {string} does:` | Given, Then | `the part "Chat" does:` what, is | Chat switches the scene, says "Hello!" and then … |
| `I make a show from {string}` | When | `I make a show from "A normal stream"` | I pick "A normal stream" |
| `I have the part {string} open` · `I have the show {string} open` | Given | `I have the part "Chat" open`: its page in the Studio | I am on the page of the part "Chat" |
| `I change the part {string} to have:` | When | `I change the part "Chat" to have:` what, is | I change its length to 10 minutes |
| `the part {string} switches to the scene {string}` | Given, Then | `the part "Ending" switches to the scene "none"`: none is no scene | |
| `the part {string} is planned for {string}` | Then | `the part "Chat" is planned for "24 hours"` | |
| `the show has been in the part {string} for {time}` | Given | `the show has been in the part "Chat" for 10:05` | |
| `the show moves on to the part {string}` | Then | `the show moves on to the part "Gameplay"`: by itself, once | |
| `the part has {time} left` | Then | `the part has 9 minutes left` | |
| `I have a minute to press {string}` | Then | `I have a minute to press "Stay here"`: it is offered, the show stays 60 seconds, and then moves on | |
| `ShowSteward has done these:` | Then | `ShowSteward has done these:` what, times: since the story began | |
| `the show says this didn't work:` · `the show says nothing went wrong` | Then | `the show says this didn't work:` what, why, button. Exactly these | |
| `my panic button switches to the scene {string}` | Given | `my panic button switches to the scene "BRB"` | |
| `a screen reader is on` · `a screen reader has only said {string}` | Given, Then | `a screen reader has only said "Now in Chat, part 2 of 5. Planned for 10 minutes."`: since it came on | the clock isn't read out each second |
| `my PC sleeps for {time}` | When | `my PC sleeps for 20 minutes` | |
| `OBS is told to {string} {int} time(s)` | Then | `OBS is told to "Start Streaming" 1 time`: since the story began | OBS starts streaming once |
| `OBS {string} when it is told to {string}` | Given | `OBS "does nothing" when it is told to "Start Streaming"`. Also "closes", "starts and stops again" | |
| `the show asks {string}` | Given, When | `the show asks "Not quite ready"`: only the page is running, and is sent the question | |
| `ShowSteward is told I answered {string}` | Then | `ShowSteward is told I answered "Not now"` | it is as if I pressed "Not now" |
| `{string} opens over {window}` | Then | `"Not quite ready" opens over the dashboard` | |
| `the {panel} panel's buttons are:` | Then | `the Running order panel's buttons are:` button. Exactly these | |
| `I can't choose {string} in the menu of {string}, as {string}` | Then | `I can't choose "Delete" in the menu of "Gameplay", as "You are in it now"` | |
| `nothing is waiting to be saved` | Then | | it is saved without me doing anything |
| `the list of what it did has:` | Then | `the list of what it did has:` what, how it went (done, not sent or didn't work), why | it is listed, not done |

## The pre-show check

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I start the pre-show check` | When | It doesn't wait: for a story about what happens while it listens | |
| `the pre-show check says nothing about {string}` | Then | `the pre-show check says nothing about "music"` | |
| `the pre-show check asks to be done again` | Then | | |
| `the pre-show check is listening to my microphone` | Then | | it listens first |
| `my microphone picks up {string}` | Given, When | `my microphone picks up "my voice"`. Also "my voice, quietly", "nothing", "a fan" | I say something · I talk quietly |
| `my microphone in OBS is {string}` | Given | `my microphone in OBS is "set to Monitor Only"` | |
| `my reminders are:` | Given, Then | `my reminders are:` reminder, ticked | |

## Welcoming a raid

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I welcome/welcomed {who}` · `I welcome {who}, without {string}` | Given, When | `I welcome OtherStreamer, without "Shout them out"`: what is ticked in the Studio, but that | |
| `{who}'s raid can be welcomed` · `no raid can be welcomed` | Then | `Rookwood's raid can be welcomed`: it has "Welcome them" | the raid still has its button |
| `the welcome says:` | Then | `the welcome says:` line, why, button | |
| `ShowSteward has shouted out {who} {int} time(s)` · `ShowSteward has said hello to {who} {int} time(s)` | Then | `ShowSteward has shouted out Rookwood 0 times`: since the story began | no shoutout is sent |
| `I shouted out {who} on Twitch {time} ago` | Given | `I shouted out ModMina on Twitch 30 seconds ago` | |

## Recaps and end credits

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `this happens on my stream:` | When | `this happens on my stream:` who, what | |
| `{int} people say {string} in chat within a minute` | When | `7 people say "THE CHICKEN" in chat within a minute`: each of them once | chat goes wild |
| `{int} person chats/people chat each minute` | Given, When | `1 person chats each minute`: from the start of the stream | a quiet chat |
| `Twitch has {int} marker(s) from me` | Then | `Twitch has 1 marker from me`: since the story began | no marker is made |
| `the recap says:` | Then | `the recap says:` what, is | |
| `the recap has the moments:` | Then | `the recap has the moments:` time, moment, words. Exactly these | |
| `the recap's list to thank is:` | Then | `the recap's list to thank is:` who. Exactly these, in this order | |
| `I have {int} recap(s)` | Given, Then | `I have 1 recap` | the recap is still there |
| `my recap is ready` | Given, When | | |
| `my layout {string} has end credits` | Given | `my layout "Ending" has end credits` | |
| `the end credits have:` · `the end credits have nobody in them` | Then | `the end credits have:` group, line. Exactly these: everybody in them, in the groups that are switched off in the widget too. A line of my own words has no group, and is there only when the story is about it | |
| `viewers see these, rolling from the top:` | Then | `viewers see these, rolling from the top:` words, in this order | |

## A rehearsal

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press {string} in the Rehearsal bar` | When | `I press "Follow" in the Rehearsal bar`: a pretend viewer follows | |
| `a pretend viewer says {string} in chat` | When | `a pretend viewer says "!hug" in chat` | |
| `the Rehearsal bar says {string}` · `the Rehearsal bar is striped` · `no window has the Rehearsal bar` | Then | `the Rehearsal bar says "Rehearsal"`, on the window in front | |
| `the title of the window ends in {string}` · `the window has no title` | Then | `the title of the window ends in "Rehearsal"` | |
| `no rehearsal is running` | Given, Then | | the rehearsal has ended |
| `the rehearsal's summary says:` | Then | `the rehearsal's summary says:` line, more | |
