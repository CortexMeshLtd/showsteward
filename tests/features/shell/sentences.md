# The sentences of shell

Beside [the ones every part says](../sentences.md), and in the same form. Look there first.

## The Studio, its pages and its menu

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `these buttons open:` | Then | `these buttons open:` button, on, opens. Pressed one after another, each from this same page. `opens` is a page, a window or an address in my browser. `on` only when two buttons have the same name. In a list, a column `opens` says the same of the row's button | a scenario or a row for each link of a page |
| `{window} is on the {page} page` | Given, Then | `the Studio is on the Home page` | I am still on that page · I am back on · the Studio stays on Alerts |
| `I open each of these pages:` | When | `I open each of these pages:` page | I open every other page under App in turn |
| `I open each page of the menu` | When | | |
| `none of them says {string}` | Then | `none of them says "the rights to"` | |
| `the page's title is {string}` | Then | `the page's title is "Good afternoon"`: the whole title, and nothing after it | |
| `the page's headings are:` | Then | `the page's headings are:` level, heading | a screen reader's list of headings is |
| `the page's columns are:` | Then | `the page's columns are:` left, right, or only `only`. In this order | the recap and Next stream are in one column, and |
| `the page has {int} column(s)` | Then | `the page has 3 columns` | its settings are in two columns |
| `everything starts right under the page's title` | Then | | every column starts at the top |
| `the bar at the top says {string}` | Then | `the bar at the top says "About and support › Licences and notices"` | its path says |
| `I go back with {string}` | When | `I go back with "Esc"`: `Back`, `Back to Home`, a part of the path, `Esc`, `Alt + Left` or `the back button on my mouse` | I press Back in the bar · I press the mouse's back button |
| `{string} is lit in the menu` | Then | `"Themes" is lit in the menu` | |
| `the groups open in the menu are {string}` | Given, Then | `the groups open in the menu are "Look, App"`, `"none"` or `"all"`. Exactly these | Look is still open and Sound is folded |
| `I fold/folded {string}` / `{string} is folded` / `{string} is open` | Given, When / Then | `I fold "Connections"`. To open it: `I open "Connections"` | |
| `every feature of ShowSteward is in my menu` | Given | | |
| `I have never opened a group in the menu` | Given | | |
| `I press {string} on "the dashboard"` / `"the tray icon"` | When | `I press "Open Studio" on "the tray icon"`: a button outside the Studio | I press "…" in the main window · I choose "…" from the tray icon |

## Home

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have set up:` | Given | `I have set up:` what, has. All of it works unless `has` says otherwise | OBS is set up and working |
| `nothing has been set up` | Given | | neither Twitch nor OBS has ever been set up |
| `my last stream was:` | Given | `my last stream was:` what, is. With `its recap is ready` when Home shows it | |
| `my next stream on Twitch is:` | Given | `my next stream on Twitch is:` what, is | |
| `my Twitch schedule has {string}` | Given | `my Twitch schedule has "nothing"` | |
| `I was signed out of {service}` | Given | `I was signed out of Twitch`: the sign-in ended by itself. When I do it: `I disconnect Twitch` | my Twitch sign-in ended |
| `the overlay was taken out of the scene {string}` | Given | `the overlay was taken out of the scene "BRB"` | |
| `my folder has missed the last {int} backup(s)` | Given | | two backups to my folder in a row were missed |

## What ShowSteward tells me, copies and saves

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I am told only {string}` | Then | `I am told only "Lost the connection to OBS"`: that, and no other message | and nothing about Twitch |
| `what I copied has:` / `what I copied has none of these:` | Then | `what I copied has:` words | pasting gives |
| `I cancel choosing where` | When | | I change my mind about saving |
| `I choose the folder {string}` | When | `I choose the folder "Desktop"` | and choose where |
| `{string} has the button {string}` / `{string} has no button {string}` | Then | `"OBS" has no button "Fix"` | there is no "Fix" beside it |

## Updates

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the update {string} is {string}` | Given, When, Then | `the update "2.0.4" is "ready"`: `out`, `downloading`, `ready` or `installed` | version "…" has downloaded |
| `I chose {string} for the update` | Given | `I chose "When I next quit" for the update`, or `"nothing"` | |
| `ShowSteward is version {string}` / `ShowSteward was built on {string}` | Given | | |

## Profiles, set-up files and backups

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the profile {string} is in use` | Given, Then | `the profile "Main" is in use` | |
| `I import the file {string}` | When | With `, with:` what I ticked | I open it and press "Import" |
| `the newest backup says {string}` / `the newest backup has the {thing} {string}` | Then | `the newest backup says "Taken before a restore"` | there is a new backup, taken before |
| `the backup on line {int} is chosen, and what it would change shows` | Then | | |

## Checks

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the check {string} is {string}` / `the check {string} says {string}` | Then | `the check "Overlay in OBS" is "a warning"`: `passed`, `closed`, `a warning` or `a problem`. On the page: `"OBS" says "Pass"` | |

## The bar at the left, its icons and panels

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `every icon is in the bar` | Given | | |
| `the bar has:` | Then | `the bar has:` icon. Exactly these, in this order | |
| `the {string} icon is/isn't in the bar` | Then | `the "Chatters" icon isn't in the bar` | |
| `I press the {string} icon` | When | `I press the "Chatters" icon` | |
| `the {string} icon says {string}` | Then | `the "Music" icon says "Music"`: when I point at it, and to a screen reader | |
| `the {string} icon shows {string}` | Then | `the "Music" icon shows "three still bars, in a ring that is half full"`: its picture, number or colour | |
| `the {string} icon's panel opens/closes/is open` | Given, Then | `the "Giveaway" icon's panel opens`: beside its icon and level with it | |
| `both {thing} panels say {string}` / `:` | Then | `both Counters panels say "Deaths: 12"`: the dashboard's and the icon's | |
| `both windows say/list/are …` | Then | `both windows are light`: the dashboard and the extra window of the story | |
| `the mixer is {string}` | Given | `the mixer is "not set up"` | |
| `my music is {string} by {string}, {string}` | Given | `my music is "Night Drive" by "Paper Lanterns", "in my library, and not playing"`: song, artist, what it is doing | |
| `{int} counters fit in the compact strip` | Then | | |
| `the compact strip shows at least {int} lines of chat` | Then | | |

## Connections, OBS and the overlay's address

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my connections are:` | Given, When | `my connections are:` what, is. What isn't named works | OBS is connected, Twitch is signed in, and |
| `the connection to {service} is lost for {time}` | When | `the connection to OBS is lost for 14 seconds`: ShowSteward is connected again exactly that long after it went, whenever its next try would have been | can't be reached, and answers again |
| `I press the pill at the top` | When | | I press the health pill |
| `the connection to Twitch is lost, and {int} try/tries get(s) it back / don't get it back` | When | `the connection to Twitch is lost, and 2 tries don't get it back` | |
| `OBS {version} is closed, with the scenes:` | Given | `OBS 33.0.3 is closed, with the scenes:` scene, layout | |
| `OBS's password is {string}` / `OBS is open on port {int}` | Given | | |
| `I change the source {string} in OBS to have:` | When | what, is | |
| `another program has the overlay's address` | Given | On port 4800, before ShowSteward starts | |
| `the overlay has another address` / `every ShowSteward source in OBS has the overlay's address` | Then | | |
| `the overlay server starts` / `can't start` / `stops` | Given, When | | |
| `I take the key out of the address of {string} in OBS` | When | | |

## Signing in to Twitch

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press "Authorise" on Twitch's website[ as {string}]` | When | `I press "Authorise" on Twitch's website as "OtherStreamer"`. To decline it: `I press "Cancel" on Twitch's website` | I approve it on Twitch |
| `I am shown a code to approve` | Then | After `I press "Connect Twitch"`. Its look is on the Twitch page, at @screen | |
| `Twitch asked me {int} time(s) to allow {string}` | Then | `Twitch asked me 1 time to allow "sending chat messages"`: that and nothing else | |
| `Twitch lets ShowSteward do everything but {string}` | Then | | |
| `nothing in ShowSteward asks for a permission` | Then | | |
| `my channel on Twitch is {string}` | Given | `my channel on Twitch is "a Partner"` | |

## The background service, crashes and closing

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `ShowSteward's background service stops[ {int} times in 10 minutes]` | When | By itself, or ended in Task Manager. The number is all of them, the last included: it starts again after 3, and at the next I am asked | |
| `ShowSteward's background service doesn't answer for {time}` | When | It runs, but is frozen | |
| `the background service starts again` / `isn't started again` | Then | One runs in the end: a frozen one is ended first | it is ended and another is started |
| `{window} crashes {int} time(s) in 10 minutes` / `{window} opens again by itself` | When / Then | `the Studio crashes 3 times in 10 minutes`: all of them, the last included | |
| `{window} doesn't answer for {int} seconds` | When | | |
| `I can answer:` | Then | `I can answer:` answer. Exactly these | |
| `every ShowSteward window is closed` | Given | | |
| `ShowSteward is open and doesn't answer` | Given | Another copy, stuck, before I start a second | |
| `Windows shuts down` / `Windows isn't held up` | When / Then | Let go as soon as my changes are saved, or can't be | |
| `the tray icon is told {string}` / `:` | Then | `the tray icon is told:` words, as | |
| `the tray icon stops[ {int} times in 10 minutes]` | When | Without being asked to. The number is all of them, the last included: it comes back after 5, and not after the next | |
| `ShowSteward has been running for {time}` | Given | `ShowSteward has been running for 6 minutes` | |

## Windows and where they open

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the extra window {string}, with the panels {string}` | Given | `I have the extra window "Side", with the panels "Chat, Counters and Activity"`. It is open when the dashboard is | |
| `the window {string}` | | How an extra window is said in `{window}`: `I open the window "Side"` | |
| `I left {window} at {string}[, {string}]` / `{window} is at {string}[, {string}]` | Given / Then | `the Studio is at "second monitor, 1200 by 800", "maximised"`: where and its size, then how. Maximised or full screen, the size is what "Restore down" gives. It is never minimised | |
| `{window} is wholly on my main/second monitor` | Then | | |
| `{window} is/isn't in front of other windows` | Then | Always on top, or not | |
| `{window} comes to the front` | Then | | |
| `I unplug/plug in "my second monitor"` | When | | |
| `my second monitor is turned to portrait/landscape` / `my second monitor's scale is {int}%` / `my second monitor is changed to {string}` | When | In Windows. `my second monitor is changed to "640 by 360"`: its size. An open window moves only once time passes: within `1 second`, and for good after `3 seconds` | |
| `I open the dashboard again` | When | Closes it first | I close the dashboard, I open the dashboard |

## The first tips, what's new and Help

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have never opened the dashboard before` | Given | | |
| `a tip points at {string}` / `the dashboard shows no tips` | Then | `a tip points at "Test"`, or `"the pill at the top"` | |
| `I last used ShowSteward {string}` / `I open the dashboard of ShowSteward {string}` | Given / When | `I last used ShowSteward "2.1.0"`, or `"never"` | |

## How ShowSteward looks

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `only the chat in the preview is larger than before` | Then | Than when the story last looked, or began: so "Largest" is larger than "Larger" | |
| `the main buttons, what is chosen and the live colour are {string}` | Then | `the main buttons, what is chosen and the live colour are "Cyan"`: in the shade the theme in use has for it | |
