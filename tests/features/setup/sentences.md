# The sentences about setup, backups and bringing settings across

Beside [the shared ones](../sentences.md), which come first.

- **"No backup is made", "1 backup is made" and "ShowSteward isn't asked to do anything" count since the last `When`,** so a story can say them after each one.
- **`{app}` is here `Firebot` or `Intermission V1`.** The same sentences are said of both.
- **A Windows path in a table needs two backslashes before a letter that means something:** `\n` is a new line there and `\\` is one backslash. In a sentence it is written as it is.

## Whole backups

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `backups are made {string}` | Given, Then | `backups are made "every day at 04:00"`, `"every week on Friday at 22:00"` or `"after each stream"`: whole copies are on, and go to the folder "D:\My backups" unless the story says another | whole copies are switched on · I chose a folder for my copies |
| `a backup is being made` | Given | | a copy has started |
| `the backup is finished` | When | | it is done |
| `{int} backup/backups is/are made` / `no backup is made` | Then | `1 backup is made` | a backup is saved in my folder |
| `the backup is {string}` | Then | `the backup is "running slowly"`, or `"paused"` | |
| `the folder {string} has:` | Given, Then | `the folder "D:\My backups" has:` file, and in a Given also made by. Exactly these; one the story made is `a new backup` | |
| `the new backup has:` / `has none of these:` | Then | `the new backup has:` what | |
| `the backups open with:` | Then | `the backups open with:` password, the oldest backup first; `none, in any zip tool` when it isn't locked | |
| `my backups are locked with {string}` / `I lock my backups with {string}` | Given / When | `my backups are locked with "eightlong8"` | |
| `my backups need/don't need my attention` | Then | At @screen it is `"Needs attention" says "Backups aren't being made"` | |
| `my last backup is {int} days old` | Given | `my last backup is 3 days old` | the last good one was 3 days ago |
| `the last {int} backups weren't made` | Given | `the last 2 backups weren't made` | |
| `the next backup goes wrong, as {string}` | Given | `the next backup goes wrong, as "it reads back wrong"` | the drive is failing |
| `I choose the folder {string} for my backups` | When | `I choose the folder "E:\Backups" for my backups` | |
| `the folder {string} is on {string}` | Given | `the folder "E:\Backups" is on "a USB drive"` | |
| `nothing is saved anywhere else` | Then | | |
| `OBS starts/stops dropping frames` | When | | |

## Restoring

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the backup {string}` / `, with:` | Given | `I have the backup "Old PC", with:` what, is | a backup of my old PC |
| `everything of mine is as it was` | Then | Everything I made or set, compared with when the story began | nothing of mine has changed |
| `everything in the backup {string} is here` | Then | `everything in the backup "Old PC" is here` | |
| `the {thing} {string} is as I left it` | Then | `the command "!hype" is as I left it`. Also of a file, a folder, a theme, a backup, or a scene in OBS | my "!hype" is untouched |
| `"Back on air" has:` | Then | `"Back on air" has:` service, is: `Done`, `Later` or `to do`. A service I sign in to again is `Done` too | |
| `ShowSteward looks/hasn't looked for the folder {string}` | Then | | |
| `ShowSteward starts again by itself` | Then | | |

## Bringing settings from another app

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `Intermission V1 is on this PC` | Given | Its settings and its program, where V1 installs itself | |
| `I come/have come to {string} for {app}` | Given, When | `I have come to "What to read" for Firebot`: that page, with everything before it done. `in setup` at its end when it is one of setup's steps | |
| `ShowSteward reads {app}` | When | At @core: what "Read them" does | |
| `the check says {string} for {string}` | Then | `the check says "As it is" for "!hug"` | |
| `the check says, for {string}:` | Then | `the check says, for "Replace mine":` name, says | |
| `I bring/brought everything across from {app}` / `, with:` | Given, When | `I bring everything across from Firebot, with:` name, choice. `For all of them` is a name too; what isn't named keeps the choice it starts on | |
| `what is here is:` | Then | `what is here is:` what, name, is. Exactly these of what came across, or took part in the story | |
| `everything from {app} is here` / `nothing from {app} is here` | Then | | |
| `I take it all out again` | When | Only the last import | I undo the import |
| `what stays if I take it all out is:` | Then | `what stays if I take it all out is:` what, why: what I am told before | |
| `nothing is read, as {string}` | Then | `nothing is read, as "This file couldn't be opened"`: the title the page gives that reason | |
| `{string} can be used by {string}` | Then | `"!hug" can be used by "mods"` | |
| `V1's pages are in {int} scenes in OBS` | Given | `V1's pages are in 4 scenes in OBS`: 11 sources in all. For any part, as `I brought everything across from Intermission V1` is | |
| `all {int} of V1's sources show/are hidden in OBS` | Then | `all 11 of V1's sources show in OBS` | |
| `I am reminded/not reminded of {string}` | Then | `I am reminded of "V1's pages aren't placed yet"`: on Backups and moving | |

## Setup

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I come to {string} in setup` | When | `I come to "Choose your alerts" in setup` | |
| `I come/have come to the Finish page` | Given, When | | |
| `I put setup off with {int} of the 7 steps done` | Given | `I put setup off with 3 of the 7 steps done`: ShowSteward opens on the dashboard then. Setup that isn't put off opens by itself | |
| `the steps of setup are:` | Then | `the steps of setup are:` step, is | |
| `the {step} step is/isn't done` | Then | `the Music step is done` | |
| `I start setup again` | When | At @core. On screen it is `I press "Start again"` | |
| `setup asks about {string}` | Then | `setup asks about "Twitch, OBS, Theme"`: exactly these steps, in this order | |
| `I have done/skipped the {step} step(s)` / `I finish the {step} step(s)` / `I skip every step of setup` | Given, When | `I skipped the Theme and Music steps` | |
| `these steps of setup are left: {string}` / `{int} of the {int} steps of setup are done` | Given | `these steps of setup are left: "Alerts, Commands"`, or `"none"` | |
| `setup is/isn't open` / `I open setup` / `I close setup` / `setup opens in the dashboard` | Given, When, Then | At @screen | |
| `setup is as small as it goes` / `setup is {int} by {int}` | When | At @screen | |
| `I choose in setup:` | When | `I choose in setup:` card, switched. The others stay as they are | |
| `this copy of ShowSteward was made without a Twitch sign-in` | Given | | |
| `setup shows a/another/the same Twitch code` | Given, Then | | |
| `I approve the code on Twitch` / `{string} approves the code on Twitch` | When | `"second_monkey" approves the code on Twitch` | |
| `Twitch is asked for {string}` | Then | `Twitch is asked for "chat, alerts and who is in chat only"` | |
| `OBS is like this: {string}` | Given | `OBS is like this: "the overlay is in OBS but its page isn't running"`. Only in a table of ways OBS can be; one state alone is `OBS is closed` or `my overlay is open in OBS` | |
| `I play the alert {string} in setup` | When | | |
| `I add these packs in setup:` | When | `I add these packs in setup:` pack, and its links | |

## The Studio's menu

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my menu has {int} pages` | Then | `my menu has 20 pages` | |
| `{string} is/isn't in my menu` | Given, Then | `"Counters" is in my menu`: a page, or after Then a whole group (`"Sound"`). With the Studio open it is read from its menu | |
| `I take {string} out of my menu` | When | `I take "Counters" out of my menu` | |
