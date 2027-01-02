# Lessons from building the code behind the scenarios

Everybody who writes the code behind sentences reads this first, and again before each new file, as others add to it while you work. One line each, the rule first, then what happened. Not what is in [TESTING.md](../../../TESTING.md#writing-a-scenario) already; what writing the scenarios themselves has taught is in [lessons.md](../lessons.md).

Add yours under its heading, and say it in one line. If one there already says it, make that one better.

## To begin with

- **Look for the sentence before writing it.** `steps/shared` has what every part says (pages, buttons, messages); a part's own are in `steps/<part>`. Two ways of doing the same sentence are two things to keep right.
- **Nothing in a step waits.** When a step begins, everything is at rest: the Core, its threads, each page and what goes between them. Do the thing, call `world.moment()`, and look once. If something isn't there yet, what is at rest was judged wrongly in `windows.ts` or `settle.ts`: put it right there, for everybody.
- **A page is only touched through `screen.ts`.** It finds things by the words a person reads, and says what is there instead when it can't. A selector in a step belongs there as something every part can use.
- **A Given goes through the Core and never through the page.** It is quicker, and a scenario about removing a site doesn't fail because adding one is broken.
- **See it fail for the right reason.** The first trial turned "Loudness levelling" off, and it is off to begin with. `turn` refuses to do what is done already, so the scenario was put right instead of passing for nothing.
- **Break the app on purpose before taking `@to-build` off.** Change the word or the rule the scenario is about, see it fail with a message that names it, and put it back. Do it in a copy you can throw away, or look at `git diff` afterwards.
- **A window is one file here, and many in the app.** A part that is loaded when it is first needed arrives and then runs at a moment nothing can see, so `pages.mjs` builds each window whole. Anything about loading in parts has to be a journey.
- **"No window code answers …" means that Electron part isn't here yet.** Add the app's own host to `start()` in `windows.ts`. Only Electron's own windows are made up (`electron.ts`, `electron-web.ts`), and the app's host runs on them.
- **What the scenario says is right until the owner or a decision says otherwise.** When the app does something else, write it down as a fault and leave the scenario. Never bend the sentence to what the app does.
- **"I type" stays in the box, "I set" leaves it.** Many boxes save when they are left or on Enter. A scenario that types and then expects something saved or refused says `I set "Pot" to "10001"`, or presses the key "Enter" as well.
- **A shared sentence can finish a scenario of another part.** The run tries one as soon as all its sentences have code, and says "passes: take @to-build off". Take it off: that is how the Read aloud page's settings were the first of their part.
- **Whatever a whole Core reaches for when nobody says otherwise is the real thing on this computer.** Without `assistants` in `world.ts` it would have changed the owner's own Claude Desktop settings. Before a scenario uses a new part of the app, read its line in `core-deps.ts`.
- **`TO_BUILD=1` runs a scenario that still has `@to-build`,** and lists the sentences in it that have no code: `TO_BUILD=1 pnpm vitest run --mode int --project features music/the-queue`. Run the file you are on, not the area.
- **What I do at @core goes through `world.does(...)`.** It keeps what the app answered for "I am told", and what is said some other way (a notice, a warning) is added with `alsoTold` and `alsoWarned`. A step that calls the Core past it leaves "I am told" with the words of the step before.
- **Name a setting or a button once, in `steps/<part>/by-name.ts`.** "I turn on", "is on", "I set", "my settings are:" and "I press" all find it there. A button with an "Undo" in its message sets `world.undo` as well.
- **A sound that isn't a song is added with `alsoHeard`** (`run/hearing.ts`), so "viewers can hear" and "I can hear" know of it in every part.
- **A song here lasts 4:00 unless the story says how long,** and is a real MP3 with a true length, so the app reads it as it reads anybody's. ShowSteward starts without its own 60 songs, as reading them made every scenario slower: a story about them says so before anything else.
- **What the app gathers before it passes it on has not happened when the call answers.** The library tells the player of a new label within 0.4 seconds. One `world.moment()` after the doing, with why, and never a longer look in the Then.
- **A letter was lost, and it was the app.** Typing "tide" on the Plex page left "ide" in the box. A strange result on a page is looked up in the app before the step is changed.
- **The feature a shared sentence is changed for is not the only one that uses it.** After a change in `steps/shared` or `run/`, run the other files that say it too (`grep -rl` finds them).
- **A failing scenario is the app's fault until you have looked.** (The owner, 2026-12-30.) Find in the app's code what it did and why, and only then say whose fault it is: in your report each failure has that reason. A fault in the app is fixed at its cause, or written down and the scenario left `@to-build`. The step is changed only once you can say what it did that a person wouldn't.
- **Nothing may open a page of ShowSteward while it is closed.** The stand-in OBS loaded the music page between the close and the start of "ShowSteward restarts": viewers heard nothing afterwards, and Vitest ended with "connect ECONNREFUSED". `MusicWorld.stops()` forgets the address now.
- **Something that starts by itself needs OBS there first.** "starts with my stream" played to nobody: a Given for music that nobody presses Play for calls `world.music.ready()`.
- **"my keyboard", "my deck", "my phone's deck", "my Stream Deck" and "my Loupedeck" are in run/decks.ts**: `I press "<the action's words>" on "<it>"` works at @core and @screen, and "I am told" after it. On a keyboard Play, Pause, Next and Previous are the media buttons; on the web deck they are its Music page.
- **A pretend day takes over a minute to walk through.** Every timer in it is run, one after another: about 3 s for a pretend hour. "1 day passes" became "20 minutes pass", which is what the story needed.
- **Rules are run through `world.rules`** (run/rules-world.ts): a step's words are said with `aStep`/`actionStep`, a trigger or check with `inARule`. Building one on its page: steps/shared/rule-editor.ts.
- **A text in single quotes can have an apostrophe in it.** 'Everything is "Do not stream", as you're live.' matched no `{string}`; run/steps.ts reads it now.
- **Days pass by themselves now**: "3 days pass" leaps (`world.time.leap`, for a day or more, in `{time} pass`): as with a laptop's lid shut, each timer goes off once, late, at the next of the long waits, and the last minute is walked through. 2 s for three days, with a song on repeat.
- **Plex is `world.plex`** (run/plex-world.ts, steps/music/plex.ts): "from" can say Plex, my server goes away and comes back, and a library that only has a number of songs has "Tidewater" and "Amber" among them.
- **An address a page opens** (`window.open`) is in `computer.opened` now, as the app's own rule has it (run/windows.ts).
- **"There are 2 things about "Music""** was the page's row and the menu's entry: `Screen.thing` takes the page's own first now, as `press` did.
- **A button that opens another window hung for 30 s.** Both windows' waits asked the same page to come to rest at once, and one took the other's turn. run/settle.ts gives each its own now.
- **The first-run tips lay over the dashboard,** so nothing under them could be read or pressed. run/windows.ts starts with them read; a scenario about them sets `world.windows.tipsSeen = false`.
- **Looking at a panel of the dashboard no longer takes half a second** when the dashboard is in front, so a time on it can be read to the second: `"First Light" gets to 1:20`, then what the panel says.
- **A 4 minute song takes 9 s to end on a page.** Give the one that has to end a `length` of 0:40.
- **`"X" is dimmed` counts a quieter colour too** (run/screen.ts): the music lists dim a row by its colour, not by its opacity.
- **A page test that plays songs to their end gives them a `length`** ("0:20"): each second of a song is walked through on the page as well, and three songs of 4 minutes took 20 seconds.
- **A song Plex still converts is played by the page's real player** (packages/player/src/testing/song-player.ts): only the <audio> is made up. `openMusicPage` takes it as its last argument; a break in music/graph.ts is noticed.
- **"Nothing" is true at once.** "Viewers hear nothing" held right after OBS opened, whatever the page did next. Let the time pass in which the fault would show ("And 5 seconds pass").
- **ShowSteward looks for a closed OBS every 15 seconds at the most,** so "OBS opens" can take 15 pretend seconds: `obs.retry` just before it makes it one or two.
- **A steps file never imports the Core's stand-ins at its top** (ports/testing, mixer/testing): they follow every connection made after that, and the one to the browser then never "comes to rest". Import them inside the step.
- **OBS is steps/shared/obs.ts and `world.obs`**: scenes with the music really added by ShowSteward, my own changes there (each gives ShowSteward 3 s to see it), `nothing changes in OBS` and `ShowSteward isn't asked to do anything` (since the last When).
- **Questions with no page:** a part says its own with `alsoAsked` (run/telling.ts), each with what its answers do; "I am asked" and "I answer" at @core find them there.
- **"I am warned of nothing" leaves out what is so in every scenario:** no FFmpeg, a few kinds of Twitch event, and no overlay in OBS unless the story has one ("my overlay is open in OBS").
- **Sound devices are `world.sound`** (run/sound-devices.ts): the pages' list and ShowSteward's own player both have them, and never this computer's.
- **An alert, and what viewers hear of it:** `world.overlay` and steps/shared/alerts.ts. An older ShowSteward's settings: `world.older` before "I start ShowSteward".
- **"ShowSteward doesn't answer the page" / "answers the page again" / "saving is slow" / "can't write its settings"** are in run/background-service.ts and steps/shared/stream.ts: the windows have a way to the Core of their own, which is cut, slowed and given back. "My settings folder" is "My music" by default: labelling that one labels every song a story didn't put elsewhere.
- **Copying in a page went to this computer's own clipboard.** run/windows.ts gives each page one of its own now.
- **`import` of the Core's ports/testing in a file under run/ that the browser's connection is opened before** makes a 20 s hang ("a connection … the other end hasn't taken"): world.ts may import it, windows.ts may not.
- **A site is `world.sites`** (run/sites-world.ts): a site is known by its name ("Moonlit Music", "Moss Radio", "Epidemic Sound"), opened by the app's own web player and guards; only Electron's windows and the internet are made up. "The music is paused" is my own music, whatever the site does.
- **A break nothing notices may have a second guard behind it.** A page that isn't secure was still refused by the gate when the request check was taken out. Break both, once, and say so in the report.
- **A setting can change without `onSettingsChange` telling.** "Send music to stream" is in the player and not in the settings it compares, so a site went on to viewers. Subscribe to `music` with `change === "settings"`.
- **"At rest" now waits for a file to be closed** (ports/testing.ts). Node names it CloseReq, not FSReq, so a page that waits for many files was now and then looked at too early ("Reading the credits…").
- **A pretend clock stops `performance.now` too.** Timing a scenario from the inside said 0 ms: use `process.hrtime.bigint()`, and `--reporter=verbose` for each scenario's own time.
- **A folder's path on a page is its real place on the disk**: compare with `disk.real`/`disk.said`, never with "D:\Music".
- **"Remove", "label" and other things done to the Core while a page shows need a moment** before the page is looked at: end such a step with `world.moment()`.
- **"ShowSteward hasn't opened it" was checked before any time had passed,** and a break that opened it went unnoticed. "When 1 minute passes" first.
- **A playlist holds 1,000 songs at the most** (MUSIC_LIMITS.playlistTracks): "a playlist with 10,000 songs" can't be so.
- **Undo works on what was ticked, as it was then.** The rows kept from before a change don't have the change in them: "Undo" after excluding several did nothing. Look for the same in other lists.
- **`tsc` writes .d.ts files into another project's source** when a steps file imports from it without a reference to it in tests/features/tsconfig.json. The renderer has one now.
- **Starter songs by name are quick**: "from: Starter music" in "I have these songs:" copies only those; all 60 take 6 s to read.
- **A pretend timer that was called off still went off** when what called it off came from a page while time moved: a song was skipped at a crossfade, one run in three. packages/core/src/ports/testing.ts has it right now.
- **A scenario about the sound itself has `@real-sound`** (run/sound-page.ts): the real music page plays in the run's browser in pretend time and is measured, at @core. A dozen songs at most, and those that end 0:20 long.
- **Chrome makes a connection of its own to the address of a page it opens,** even when Playwright answers for it, and the wait for rest then hangs on it. Give the page a made-up address (https://….test) and pass on what it asks for.
- **A Given has to be a state the app can be in.** "Played lately" beside "Nothing playing" cannot be: a stopped song stays loaded, so the scenario now plays it on the way.
- **What a row says goes in the order the drawing has it: name, note, count, label.** " · " in "says" reads left to right, so the drawing in docs/v2/mockups settles the order, not the app.
- **Copy goes to a recorder.** The pages' browser could have written to the owner's own clipboard. `world.windows.copied` has what was copied; never read or write `navigator.clipboard`.
- **A page has its new size before it is told so.** "the Studio is 1500 by 1000" looked at a page still drawn for the old size, now and then. `Screen.size` waits for the page's own `resize` event now, not for `innerWidth`.
- **An excluded song isn't noted as passed over,** on purpose. For a "passed over" line, queue a song and delete its file.
- **Words that say just that come before a button that has them among others.** "Exclude" beside "Tidewater" measured the round now-playing button in the rail, whose name begins with the song. `screen.place` looks for the exact name first now.
- **A window the app opens itself is waited for as well.** "Fix" opened the Studio a moment after the scenario looked for it. `Windows.appShows` is part of what has to be at rest.
- **Give a song that ends its length.** A song nobody gives one is 4 minutes long, and a page is drawn for each quarter of a second of it: two of them were 12 seconds alone, and timed out on a busy PC.
- **A file that is being written has another name until it is whole** (".partial"). Counting files in a folder counted that one.

## Can the story fail?

Ask it of every Then: would it pass if the app did nothing, or the opposite? Two readers found 22 of 1,300 that would.

- **"Nothing", "still" and "doesn't" are true at once.** Let the time pass in which the fault would show, then look. The words that look on by themselves: "isn't showing", "viewers don't see", "nothing shows on stream", "…alert doesn't play".
- **What must not be there must first have been able to come.** A shut door proves nothing while nobody knocks: start a giveaway before "nobody can enter", sign in before "nothing is sent to Twitch", play a song to viewers before "viewers can't hear it", say `Twitch takes a while to answer` before "a moderator was quicker".
- **What a button takes away is there to begin with,** and what it sets is not the value it had. A drag, a size, an order or a profile that looks the same before and after proves nothing: an order needs rows that every other choice puts differently.
- **"Never again" needs the way it could come back,** and the clock has to stop where it would have.
- **"Once" is only shown by something that could say it twice.**
- **A limit is asked for past itself:** ask for as many as the app gives, and have one more than it keeps.
- **Words only a page says can't be missing from the Core.** Such a story is @screen.
- **A name the app never writes can't be missing either.** Read the button's own words in the renderer before "the page has none of these": a cross on a row is "Remove Stream music" there, not "Remove", and a label is "Stream music: Play on stream. Change the label". `run/check.mjs` finds only words that are nowhere at all ([words.mjs](../run/words.mjs)); "Token" and "Reply" are somewhere, on another page. Say what this page would show if it went wrong, or that it "has nothing to type in".
- **A small heading is drawn in capitals,** and the page then "doesn't say" it. Say what isn't there by its button.
- **Compare with what went in,** never with as much of it as came out, and never through the request that is being checked.
- **Leaving without saving has two halves:** nothing was saved, and the form closed.
- **"Deleting asks first" ends with a yes,** or a Delete that deletes nothing passes.
- **Leave no cell empty in a table on a page** unless nothing stands there.
- **A row of a table that no code reads is refused.** Throw for what you don't use.
- **In a table of examples, look at each row by itself:** one that failed before proves nothing now.
- **To know that something turns, look at that thing.** Something else on the page moved too.
- **Look before the end as well as after it.** What was there and has gone isn't seen afterwards.

## Breaking the app on purpose

- **It counts only when it fails at the sentence it was made for,** with words that name it. A time-out names no fault, and a break that empties the page is noticed by everything.
- **Not noticed? Look for a second guard first,** in the Core and in the page, and take both out. Then the clock and the stand-ins, and the story last.
- **The same file passes unbroken first,** and you look at how many scenarios ran: a pattern that names none, a break that isn't code and a file that won't load all run 0.
- **Many at once, when each is somewhere else:** a list of file, old words and new, all put in, one run, all put back. One that stops the whole part, or hides another, is run alone.
- **Run the list in the background, one list at a time,** and look for what is left behind (`git diff -- packages apps`) before a commit.
- **A stand-in that passes something on is broken once too.**
- **When an old test goes, break what only it said,** and see the new line fail.

## Time

- **Let no more pass than the story needs.** A minute costs 0.4 s, a rehearsal's a second. A leap skips what happens every few minutes; two hours or more are leapt.
- **Wait clearly longer than the app does,** and say for what: 500 ms for a deck, 600 for a draft, 700 for a page that saves as I go, a second for a moderator's page, 5 s for Health and for a counter just set.
- **The clock on a page is up to a second behind.** Say something that isn't a time, or set the time before the window opens.
- **Two things at one instant have no order,** and a guard against double presses swallows the second.
- **A page that never hears back gives up after 10 seconds.** ShowSteward asks for a closed OBS every 15 at the most.
- **A copy of the settings is made 30 seconds after a save:** let a minute pass before one is damaged.
- **Threads and the disk aren't seen by `time.settle()`.** Wait for what they leave behind, or mark them with `atWorkOn` in the app. Real files and OBS answer on two clocks: "one of the two", and "the other".
- **`beforeWhen` looks as every group of Whens begins,** whatever sentence it is for; `justBefore` before one sentence only.
- **A story that is held half way needs an end of its own,** and one that runs out of time says nothing about the one after it: read the first failure of a file first.
- **Chance is swapped before ShowSteward starts** (`chanceForTests`).

## What is where

- **The stream** is `world.overlay` (run/overlay-world.ts): the app's own player, with no browser, so no sizes, colours or movement. `on stream, "X" has:` is steps/shared/on-stream.ts. It is in OBS by itself for a story that speaks of the stream; one that sets a clock going, or closes ShowSteward, asks for `world.overlay.ready()` first.
- **An alert** plays when the one before it is over: "When all the alerts have played" goes between. Its words are read aloud after it. `setsOff("donation", …)` sets off another part's.
- **Lists, files and settings of your part:** `aList` (run/by-name.ts), `inAFile` (steps/shared/a-file.ts), `Fields` (run/fields.ts), `aStep` for rules (steps/<part>/rules.ts), `aColumn` and `aPart` (run/seeing.ts).
- **"I have … open" and "I open …"** are built from parts in open-pages.ts, so searching for the whole sentence misses them. A nearer way is an `ownWay`.
- **Something new for the Core in run/world.ts that is a function** needs a line in run/app/doors.ts, or every journey stops at its first sentence.
- **A list of names, a connection or a page a story opens closes with it:** `world.after(…)`.
- **A step takes only the type of run/world.ts,** and nothing from `tests/plan`: small helpers have a copy in `run/`.
- **The icon by the clock watches over a frozen service** as the real one does (run/tray.ts): with no window open, it is what starts the service again. `every ShowSteward window is closed` leaves no window program either.
- **What Windows says** comes through the tray icon, and "I am told" looks there too: with no window open "1 time" is two.
- **A pretend network refuses what it doesn't know.** Let through only what is surely on this computer. `Disk.real("D:\\")` is the real drive: always a folder below it.
- **Hundreds of something kept begin in the kept file** (`world.rewrite`), written in the version the app keeps now.
- **`disk.waitsAt(name)` holds one file, `disk.goesOn()` lets it in.** `secretsAre` (run/secrets.ts) looks for a secret everywhere, and is seen to find one first.
- **A restore waits while I am live,** a rule does its steps one after the other, and going back to an older ShowSteward ends a rehearsal.
- **The demo of a layout plays alerts of its own in OBS:** `"Demo in OBS" is off` first.

## Pages

- **A box saves when I leave it.** Time passing doesn't: Enter, or "Tab". Typing the wrong thing goes key by key, as a box may save the first letter.
- **Ask for a thing by the role the app gives it,** and say so when nothing is found: a helper that quietly does nothing passes.
- **A page can have more than one `body`, and a picture its own `.card`** in a shadow root: look at the page itself first.
- **A page with several lists needs each by its name** (`aria-labelledby`).
- **`filter({ has })` looks from inside the row.** "b" is right, ".setting b" finds nothing.
- **A finger belongs to what it landed on, down to the word on the button.** A story about one is a touch on the words, not a mouse.
- **A colour in the CSS can beat ".dim", and `overflow: hidden` can still be scrolled:** a box that never moves is `overflow: clip`.
- **`page.addStyleTag` is held back by the page's own rules;** use `document.adoptedStyleSheets`.

## Code

- **Never call a property `then`.** `await` takes the object for a promise and waits for ever.
- **A step with `...names` gets the table too.** Name each one.
- **What saves inside another error carries its cause,** or "The disk is full" is never said.
- **Find in a list that can change, then act.** A loop over windows that put themselves back never ends.
- **Listen first, then ask.**

## Runs and merges

- **Before the queue: `node tests/features/run/check.mjs`** (a second), the types, and one file of your part loaded. A sentence made in a loop, or a setting named twice, only shows when it loads.
- **After a merge the same again:** two people mend one thing in two ways, and git sees no clash.
- **A story over 18 lines or 5 Whens takes its whole file out of the run.** Look at the number that ran.
- **The queue passes its command through a shell:** `-t` takes one word, and no `|`. Anything longer goes in a script, and that script never asks the queue for places itself.
- **Look at when a results file was written before you believe it,** and use `grep -a` on it.
- **A story with a phone or a moderator in it needs no whole app.** Only these do: closing the last window, starting again, quitting, a restore, the hidden player, and one window's unsaved work asked about from another.
- **Two parts can both be right and still disagree.** Look for the other one's sentence before calling it a fault.
- **An animation of my own is in a frame that may run no script,** and Playwright's clock waited there for ever: @real-overlay hung on every such animation. run/overlay-in-page.mjs takes the clock out of those frames, and the page moves what is in them.
- **A picture from run/media-files.ts has no pixels,** and is a broken one on the real overlay. Take an SVG where it has to be seen.
- **What a screen reader is told as a page changes** is counted from `a screen reader is on` (run/show-page.ts): each time a live region says something else.
