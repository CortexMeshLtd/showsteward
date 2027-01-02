# The sentences about the overlay

Beside [the shared ones](../sentences.md), which come first.

## Games, widgets and rules on stream

In this part `{thing}` is also `widget` (named as Add widget names it, or by its own name: `Socials`), `workspace` (a set of layouts with a name, as in "Your layouts"), `viewer game` (`Slots`, `Heist`), `currency`, `scene` and `source`. So `I have the widget "Event list", with:`, `I change the widget "Event list" to have:`, `I have the widget "Event list" open`, `the workspace "Blocks" has:` and `there is no scene "Live"` are all sentences of the shared list. `{alert}` is also `slots jackpot` and `big heist`. A step of a rule is written as the rule's row says it: `Hide the whole overlay`, `Hide Text: Socials for 20 seconds`, `Say "Back!"`.

`I choose the game "Minecraft"` puts it on stream; `Default` is no game picked.

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the rule {string} says {string}` | Then | `the rule "Hide it" says "The overlay was already hidden."`: what became of its last run, or of a test | the rule's result says "…" · the result says "…" |
| `I start the tops again` | When | | I press "Start again now" and say yes |
| `all my alerts are off` | Given | so that an event isn't held back by its alert | |
| `on stream, {string} {is} lit` | Then | `on stream, "Rookwood" is lit`: a row, a name or an amount | her row comes in lit for 3 seconds · the whole row is lit |
| `on stream, {string} has {int} events` | Then | `on stream, "Event list" has 2 events`: in an outline where one case has none | still has the follow · is empty |
| `on stream, {string} counts down each second` | Then | `on stream, "Ad playing" counts down each second` | the seconds left go down by one each second |
| `these emotes float up:` | Then | `these emotes float up:` emote, times, size. Exactly these, since the last look | that emote floats up · 3 of them float up · only Rookwood's emote |
| `the emote wall leaves out {string}` | Given, Then | `the emote wall leaves out "StreamBot"` | is told to leave that bot out |
| `Twitch plans an ad break of {time} in {time}` | Given, When | `Twitch plans an ad break of 90 seconds in 5 minutes`: it starts only when `an ad break of … starts` says so, or when that time has passed | Twitch has an ad of 90 seconds planned |
| `I snooze the ad for 5 minutes` | When | | which moves it 5 minutes later |
| `the heist ends with:` | Given, When | `the heist ends with:` who, takes home (or `caught`). After Given it fixes how the next one ends, when its time to join is over. After When these people have had their heist, the first one started it, and its result has just come | when only Kettle_Kat gets away · a crew takes home |
| `a heist has {int} seconds left to join, with:` | Given | `a heist has 45 seconds left to join, with:` crew, put in | a heist with Kettle_Kat and Rookwood is on stream |
| `the time left pulses` | Then | on stream, or in the preview of the page that is open | |
| `the viewer game {string} is played in {string}` | Given | `the viewer game "Heist" is played in "Gems"` | the heist is played in Gems |
| `{who} plays the slots for {int} Coins and gets {string}` | When | `Kettle_Kat plays the slots for 50 Coins and gets "three 7s"` | wins the jackpot |
| `the deck button {string} says {string}` | Then | `the deck button "Overlay" says "Overlay hidden"` | the button's answer is "…" |
| `the deck button {string} {is} lit` | Then | `the deck button "Overlay" is lit` | |
| `I have as many {string} as there can be` | Given | `I have as many "games" as there can be` | I have 50 games |

### At @core

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I clear the alerts that are waiting`, `I hold alerts`, `I skip {who}'s {alert} alert` | When | `I skip Kettle_Kat's cheer alert`: waiting or playing | I dismiss its alert · I skip the rest of it |
| `I export the game {string}` | When | `I export the game "Minecraft"`; `… without its theme` | |
| `I add the game from the file` | When | after `I choose the file "…"`, which only looks in it. `, with:` what, is: `Its HTML`, and `Scene for …` | I press "Add game" |
| `I added the game {string} from a friend's file` | Given | `I added the game "Minecraft 2" from a friend's file` | I have just added Minecraft 2 from the file |
| `I have none of these:` | Then | `I have none of these:` what | are gone · nothing of it is left |

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the preview shows:` | Then | `the preview shows:` words, from top to bottom | the preview has · says |
| `the preview is drawn in the theme {string}` | Then | `the preview is drawn in the theme "Clean"` | the canvas is drawn in Clean |
| `on stream, these are drawn in the theme {string}:` | Then | `on stream, these are drawn in the theme "Neon":` what | in the look of Neon |
| `these are only icons, in a row one line high:` | Then | what | the drop-down is only its icon |
| `{string} is at the top right of the canvas` | Then | `"Heist card" is at the top right of the canvas` | |

## What an assistant builds in OBS

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my assistant made these in OBS:` | Given | `my assistant made these in OBS:` scene, sources, transition | Claude built Starting, Live and Ending |
| `my assistant did these in OBS, and I allowed them:` | Given | line. As the AI assistants page says it | Claude moved my source "Logo" |
| `OBS's transition is {string}` | Given, When, Then | `OBS's transition is "Swipe"`. After When, I chose it | is Fade again |
| `OBS finds these on my computer:` | Given | `OBS finds these on my computer:` webcams, microphones | OBS has the webcams |
| `I add/added the source {string} to the scene {string}` | Given, When | `I added the source "My notes" to the scene "Live"` | I have added my own source |
| `I remove what ShowSteward made in {string}` | When | `I remove what ShowSteward made in "Live"`: "Remove" on its row of Made by ShowSteward | I press "Remove" on |
| `the scene {string} has:` | Then | `the scene "Starting" has:` source | has only "My notes" in it |

## Layouts, and the scenes they show on

A layout's own source in OBS is `ShowSteward Overlay: Main`, and its picture is 1920 by 1080 unless a scenario says another. In `OBS has the scenes:` the layout is the one whose source is in the scene, and an empty cell is no overlay. `I have the layout "Main", with:` and `the layout "Main" has:` take widget, Across, Down, Width, Height, and any setting by its name on the page; the widgets go from the front to the back. A long message may be given by a part of it.

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the scene {string} has:` | Given, Then | `the scene "BRB" has:` source, Across, Down, Width, Height. From the front to the back. In Then exactly these, just there | Breaks' source is just where Main's was · my camera is still under it · nothing else has moved |
| `the layout {string} is the default` | Given, Then | `the layout "Main" is the default` | Main is the default layout |
| `the source {string} is at {int} in OBS` | Given, When, Then | `the source "ShowSteward Overlay: Main" is at 50 in OBS`: its slider | is turned down to half |
| `the source {string} has the filter {string}` | Given, Then | `the source "ShowSteward Overlay: Breaks" has the filter "Colour Correction"` | |
| `OBS has {int} source(s) {string}` | Then | `OBS has 1 source "ShowSteward Overlay: Main"`: one source, in however many scenes | it is the same source as in "BRB" · there is no second copy |
| `there is no source {string} in OBS` | Then | `there is no source "ShowSteward Overlay: Breaks" in OBS` | the old source is gone from OBS |
| `the address of {string} ends in {string}` | Then | `the address of "Breaks" ends in "/overlay/2"`: of a layout or a source | its address is the same as before |
| `the address {string} shows the layout {string}` | Then | `the address "/overlay/2" shows the layout "Main"` | |
| `I delete/deleted the source {string} from the scene {string}` | Given, When | `I delete the source "ShowSteward Overlay: Main" from the scene "Gameplay"` | it was taken out in OBS |
| `there is no {string} in the layout {string}` | Given, Then | `there is no "Alerts" in the layout "Breaks"`: a widget | Breaks has no Alerts |
| `I remove the widget {string} from the layout {string}` | When | `I remove the widget "Goal bar" from the layout "Main"` | |
| `the whole overlay is hidden` | When | | a rule hides the whole overlay |
| `OBS doesn't answer whether I am streaming` | When | | OBS hasn't said yet whether I am streaming |
| `my stream starts from another computer` | When | | I am live from another computer |
| `OBS refuses the change to the scene {string}, as {string}` | Given | `OBS refuses the change to the scene "BRB", as "BRB is locked"`: that scene alone. `OBS refuses, as` is everything asked of it | OBS will refuse the change to BRB |
| `OBS's canvas is {int} by {int}` | Given, When | `OBS's canvas is 1080 by 1920` | |
| `the overlay in OBS stops answering` | When | | its page stops answering in OBS |
| `Twitch's badge pictures {can} load` | Given | `Twitch's badge pictures can't load` | its badge pictures can't be loaded |
| `I refresh the overlay in OBS` | When | | |
| `I send these tests at once:` | When | `I send these tests at once:` test | quickly · one after another |

### At @core

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I choose these scenes for the layout {string}:` | When | `I choose these scenes for the layout "Breaks":` scene. All it has from now on, in one go | I untick "BRB" for Breaks · in place of "BRB" |
| `ShowSteward lists the scenes:` | Then | `ShowSteward lists the scenes:` scene, shows. These are among them | is listed with "No overlay" · shows Breaks through "BRB" |
| `ShowSteward doesn't warn about the scene {string}` | Then | `ShowSteward doesn't warn about the scene "Gameplay"` | doesn't ask about it again |
| `I leave the scene {string} without an overlay` | When | `I leave the scene "Interview" without an overlay` | I leave it out |
| `I choose {string} for {string}` | When | `I choose "Put it back" for "Breaks"`, `I choose "Keep both" for "Gameplay"`: the page's button for what is wrong with that layout or scene | |
| `I add the widget {string} to the layout {string}` | When | `I add the widget "Poll" to the layout "Main"` | |
| `I make a copy of the layout {string}` | When | `I make a copy of the layout "Breaks"` | I choose "Duplicate" |
| `I make the layout {string} the default` | When | `I make the layout "Breaks" the default` | |
| `I fit my layouts to {int} by {int}` | When | `I fit my layouts to 1080 by 1920` | |
| `the layout {string} is {int} by {int}` | Given, Then | `the layout "Main" is 1920 by 1080` | |
| `I swap my old sources` | When | | I press "Swap them in OBS" |
| `the overlay in OBS couldn't load, as ShowSteward was closed` | Given | | OBS was opened first |
| `the overlay in OBS never gets ready` | Given | | |
| `OBS was asked to load the overlay again {int} time(s)` | Then | `OBS was asked to load the overlay again 1 time`: since the story began | |
| `the overlay has loaded {int} more time(s)` | Then | `the overlay has loaded 0 more times`: at @screen too. Since the last look | neither starts again · loads the new one by itself, once |
| `the overlay in OBS gives its address as {string}` | When | `the overlay in OBS gives its address as "none"`: the page isn't let in, as nobody can tell that it is ShowSteward's own | OBS opened the overlay with an address that isn't ShowSteward's own |

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I add the widget {string}` | When | `I add the widget "Goal bar"`: "Add widget", then its name | I press "Add widget" and choose "…" |
| `I choose {string} in the preview` | When | `I choose "Chat" in the preview` | I click Chat in the picture |
| `the preview shows {string}` | Then | the shared sentence: a widget by its name too | the goal bar is back in the picture |
| `I drag {string} to Across {int}, Down {int}` | When | `I drag "Chat" to Across 200, Down 400` | to the top left |
| `only {string} has an outline and its name in the preview` | Then | `only "Chat" has an outline and its name in the preview` | no other widget's name shows |
| `the settings of {string} are open` | Then | `the settings of "Chat" are open` | is chosen in the picture |
| `the keyboard is in the settings of {string}` | Then | `the keyboard is in the settings of "Goal bar"` | |
| `{string} has a lock beside its name` | Then | `"Chat" has a lock beside its name` | |
| `no widget is chosen` | Then | | |
| `I press the eye on {string}` | When | `I press the eye on "Chat"`: on its row in the list | |
| `the layout {string} is open` | Then | `the layout "Guests" is open` | Guests opens |
| `the green dot is on {string}` | Then | `the green dot is on "Breaks"`: that layout's tab, and no other | the green dot goes from Main's tab to Breaks' tab |
| `I go to the row of {string} with the keyboard` | When | `I go to the row of "Goal bar" with the keyboard`: in the list of widgets. The shared `I go to "Goal bar" with the keyboard` is the widget in the preview, where the keys do other things | the focus is on Goal bar's row |
| `the goal bars say:` | Then | `the goal bars say:` layout, says | |
| `ShowSteward isn't asked to change OBS` | Then | | nothing changes in OBS |

## The demo in OBS

What plays is my own alerts and made-up chat lines, without a sound.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the demo is playing in the layout {string}` | Then | `the demo is playing in the layout "Breaks"` | Breaks plays there · my alerts and made-up chat lines play |
| `the demo isn't playing` | Then | and nothing of it is left on the overlay | no made-up chat line or alert is left |
| `the demo has/hasn't played {string}` | Then | `the demo has played "a chat line"` | |

## What is on stream, layout by layout

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `on stream, the layout {string} has:` | Then | `on stream, the layout "Main" has:` widget, Across, Down, Width, Height, says. What can be seen of it, and nothing else. A widget with several lines has a row for each | viewers see Chat at 200 across |
| `{who}'s {alert} alert plays in the layout {string} only` | Then | `Kettle_Kat's follow alert plays in the layout "Main" only`: picture and sound, and none in the other layouts | Breaks shows no alert and makes no sound |
| `Activity lists {who}'s {alert} alert as not shown` | Then | `Activity lists Kettle_Kat's follow alert as not shown` | |
| `on stream, {string} moves/doesn't move` | Then | `on stream, "Chat" doesn't move` | no line moves or fades in again · it slides in as ever |
| `{string} is at the {string} of the layout {string}` | Given | `"Now playing" is at the "bottom right" of the layout "Main"` | |

## Now playing

`on stream, "Now playing" has:` takes what and is: Title, Artist, Cover (`yes` or `none`), Under the artist, Mark. Any song a scenario plays is marked Play on stream unless its Given says another.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I skip to {string}` | When | `I skip to "Tidewater"` | |
| `I pause the music` · `I play the music again` | When | | |
| `{string} takes {time} to load` | Given | `"Tidewater" takes 2 seconds to load` | |
| `nothing sent to my overlay has {string}` | Then | `nothing sent to my overlay has "Secret Song"` | nothing sent to the overlay names it |
| `I show the Now playing card now` | When | "Show" beside "Show it now" | I ask to show the card now |
| `the web player's site says it plays {string}` | When | `the web player's site says it plays "Golden Hour"`, `… by "Ava Low"` | "Golden Hour" ends and "Night Bus" starts |
| `my assistant is told to ask me about:` | Then | `my assistant is told to ask me about:` what, which. Exactly these | Claude is told to ask me which one |
| `the scenes were made in the scene collection {string}`, `I open the scene collection {string} in OBS` | Given, When | `I open the scene collection "Recording" in OBS` | |

## Other sentences about layouts

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `one of the demo's alerts comes on stream` | When | | an alert of the demo is on screen |
| `no guide line is showing` | Then | | |
| `I drag {string} to {int} pixels from the left safe edge` | When | `I drag "Chat" to 5 pixels from the left safe edge` | |
| `the overlay in OBS is from the ShowSteward before this one`, `the overlay hears of the new ShowSteward` | Given, When | | is out of date |
| `a song with a title too long for the card starts` | When | | |
| `on stream, {string} slides in from the {string}`, `… tucks away to the {string}` | Then | `on stream, "Now playing" slides in from the "right"` | |
| `no music is playing` | Given | | |
