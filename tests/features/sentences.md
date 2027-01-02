# The sentences

Every scenario is made of these. Each different sentence is code that somebody writes and keeps, so the same thing is always said the same way, whatever the part of ShowSteward.

## How to use them

1. **Look here first,** then in the part's own list, `tests/features/<part>/sentences.md`. Most scenarios need nothing else.
2. **Put what differs in quotes, a number or a table.** Never make a new sentence for another name, setting or amount.
3. **Several lines about one page or thing are one line with a table under it.** The first row of a table is always its headings.
4. **Say one thing in a sentence.** "I am live and my overlay is open in OBS" is two sentences, joined by `And`. Every pair joined in one line is a sentence more to keep.
5. **Name what you mean.** Not "it says" or "it is off": say which button, row or setting.
6. **What ShowSteward writes goes in quotes,** letter for letter: buttons, settings, widgets and messages. Words that have quotes in them go in single quotes: `I am told 'Added to "Friday"'`.
7. **An outline changes values, not sentences.** A cell holds a name, a number, `on` or a message. When a cell must hold a whole sentence, every one of its rows is a sentence from these lists.
8. **What happened before the story is said in the past:** `Given Kettle_Kat followed me`, `When Kettle_Kat follows me`. Both forms are one sentence here, with one piece of code: `follows/followed`.

**A part's own sentences** go in `tests/features/<part>/sentences.md`, in the same form as here. Write one only for what this list can't say, and only when many scenarios will say it. One that two parts need moves here.

**How to read the tables.** "After" is the word a sentence may follow. After `Given` it puts something in place, after `When` it does it, and after `Then` it looks. The same sentence after `Given` and after `Then` has code for each (`run/steps.ts` holds only one of them today, so it has to learn that first). "Instead of" shows ways it was said before. A sentence that ends in `:` has a table under it, and its headings are beside the example.

### The words in curly brackets

| Written here | In a scenario |
|---|---|
| `{string}` | Any words in quotes |
| `{int}` | A whole number, with no comma: `1000` |
| `says/said` | Either word, and both mean the same |
| `time(s)` | With the s or without it |
| `{who}` | One of the [names](README.md#who-is-speaking), ModOtto for a second moderator, or `somebody` for a person with no name |
| `{switch}` | `on` or `off` |
| `{is}` | `is` or `isn't` |
| `{can}` | `can` or `can't` |
| `{doing}` | What alerts are doing: `playing`, `paused` or `held` |
| `{colour}` | `red`, `amber`, `green` or `grey` |
| `{row}` | `line`, `message` or `card` |
| `{time}` | `3 seconds`, `1 minute`, `2 hours`, `5 days`, `6 weeks`, `1 year` |
| `{money}` | `£5.00`, `US$5`, `€10` |
| `{currency}` | What my viewer points are called: `Coins` or `Gems` |
| `{service}` | `Twitch`, `OBS`, `Ko-fi`, `StreamElements`, `Streamlabs`, `Tiltify`, `DonorDrive`, `Fourthwall`, `Patreon`, `Buy Me a Coffee`, `Twitch charity`, `Discord`, `Plex`, `Spotify`, `Philips Hue`, `Home Assistant` or `the relay` |
| `{alert}` | `follow`, `sub`, `resub`, `gift`, `cheer`, `raid`, `donation`, `membership`, `hype train`, `reward`, `sound` |
| `{thing}` | Something I make and give a name: `command`, `command group`, `timed message`, `counter`, `quote`, `rule`, `sound`, `animation`, `song`, `playlist`, `theme`, `layout`, `game`, `show`, `giveaway`, `wheel`, `channel reward`, `role`, `goal`, `extra window`, `profile`, `backup`, `folder`, `file` |
| `{things}` | The same, more than one: `commands`, `quotes` |
| `{window}` | `the dashboard`, `the Studio`, `the compact strip`, `setup`, `my mod view`, `my web deck`, `my extra window` or `my overlay` |
| `{page}` | A page of the Studio, as its menu writes it: `Commands`, `Chat filters`, `Home` |
| `{panel}` | A panel of the dashboard, as its title writes it: `Music`, `Chat` |

### Two stories made of them

```gherkin
  @core @commands/a-command-for-subs
  Scenario: A command for subs, from making it to deleting it
    Given I am signed in to Twitch
    When I make the command "!lurk", with:
      | what           | is                     |
      | Reply in chat  | Enjoy the lurk, {user} |
      | Who can use it | Subs                   |
    And SubSam says "!lurk" in chat
    Then ShowSteward says "Enjoy the lurk, SubSam" in chat
    When Kettle_Kat says "!lurk" in chat
    Then nothing is said in chat
    When I delete the command "!lurk"
    And SubSam says "!lurk" in chat
    Then nothing is said in chat

  @screen @commands/looking-after-my-commands
  Scenario: Looking after my commands on their page
    Given I have these commands:
      | name   | who can use it |
      | !hello | Everyone       |
      | !lurk  | Subs           |
    When I open the Commands page
    Then the list has:
      | Command | Who can use it |
      | !hello  | Everyone       |
      | !lurk   | Subs           |
    When I open the command "!lurk"
    And I press "Delete"
    Then I am asked "Delete !lurk?"
    When I answer "Delete"
    Then I am told "Deleted !lurk"
    And "!lurk" isn't in the list
```

## Where a story starts

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have just installed ShowSteward` | Given | `I have just installed ShowSteward` | this version starts for the first time · I open ShowSteward for the first time |
| `I am signed in to Twitch` | Given, Then | `I am signed in to Twitch` | I am signed in to my channel |
| `I am not signed in to Twitch` | Given, Then | `I am not signed in to Twitch` | I am signed out |
| `I sign/signed in to Twitch as {string}` | Given, When | `I sign in to Twitch as "OtherStreamer"` | I am signed in as Comedymonkey · I sign in to my channel again |
| `my channel {is} an Affiliate` | Given | `my channel is an Affiliate` | my channel can have rewards · my channel has channel points · I am live, and not an Affiliate or a Partner |
| `Twitch has not let ShowSteward {string}` | Given | `Twitch has not let ShowSteward "Run ads"` | I have not allowed Ads · one permission is missing |
| `I let/allowed ShowSteward {string} on Twitch` | Given, When | `I let ShowSteward "Run ads" on Twitch` | I approve it on Twitch · I allow it on Twitch |
| `my settings are:` | Given, Then | `my settings are:` setting, is | a Given for each setting · no other setting says so |
| `{string} is {switch}` | Given, Then | `"Only while I'm live" is off` | is switched off · is still on · is not ticked · Chat modes shows it on |
| `{string} is set to {string}` | Given, Then | `"Gap between alerts" is set to "3.5 s"` | is "…" · is at 5 · shows 5 · is still 5 · is picked · is chosen |

## Things I have, by name

One set of sentences for everything in `{thing}`. What a thing is like goes in the table, in the words its own page uses.

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the {thing} {string}` | Given | `I have the counter "Deaths"` | I have a theme called "…" · I made the reward "…" · there is a counter "…" |
| `I have the {thing} {string}, with:` | Given | `I have the command "!hello", with:` what, is | a counter "…" at 5 that answers to "…" and goes up by 5 · "!hello" has a cooldown of 10 seconds for everyone |
| `I have these {things}:` | Given | `I have these sounds:` name, cost, switched | I have the free sounds #bonk and #airhorn, and #goat, which costs 5 Coins |
| `I have no {things}` | Given | `I have no quotes` | I have deleted all my shows · I already have no animations |
| `the {thing} {string} is {switch}` | Given, Then | `the rule "Hello" is off` | "…" is switched off · "…" is off |
| `the {thing} {string} has:` | Then | `the command "!hello" has:` what, is | its name is "…" · it costs 5 · it is for Everyone |
| `the {thing} {string} is at {int}` | Given, Then | `the counter "Deaths" is at 12` | Deaths is 12 · the goal bar is at 5 |
| `my {things} are:` | Then | `my playlists are:` name, songs. Exactly these, in this order | the order is "…", "…", "…" · my commands are as they were |
| `there is no {thing} {string}` | Then | `there is no sound "#hype"` | it isn't added · it is deleted · it isn't there any more · the command isn't made |
| `the {thing} {string} is as I left it` | Then | `the theme "My Marquee" is as I left it` | mine is kept · nothing here has changed · it is as it was · it isn't changed |
| `the {thing} {string} {is} on stream` | Given, Then | `the theme "Marquee" is on stream` | Neon is on stream · Main is showing in OBS · "…", a theme of mine, is on stream · it is not on stream any more |
| `I have {int} {things}` | Given, Then | `I have 0 quotes`, `I have 200 commands`, `I have 96 subs` | |

### At @core

On a page, the same is done with the buttons.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I make the {thing} {string}` | When | `I make the playlist "Friday"` | I make a role called "…" · I add "…" |
| `I make the {thing} {string}, with:` | When | `I make the command "!hug", with:` what, is | I save a command that answers to "…" |
| `I change/changed the {thing} {string} to have:` | Given, When | `I change the sound "#bonk" to have:` what, is | I set its price to 50 · I give "…" the command "…" |
| `I rename/renamed the {thing} {string} to {string}` | Given, When | `I rename the counter "Deaths" to "Falls"` | I name it "…" · I try to rename #bonk to "…" |
| `I delete/deleted the {thing} {string}` | Given, When | `I delete the theme "Creeper Cosy"` | I remove that file · I take it out |
| `I turn/turned {switch} the {thing} {string}` | Given, When | `I turn off the command "!hello"` | I switch it off · I switched off "…" |
| `I test/tested the {thing} {string}` | Given, When | `I test the rule "Hello"` | I press "Test this rule" · I test it |
| `the {thing} {string} runs/plays` | When, Then | `the rule "Hello" runs` | it runs · it can · Hype burst plays on stream |
| `the {thing} {string} runs/plays {int} time(s)` | Then | `the rule "Hello" runs 20 times` | runs once · only 20 of them run |
| `the {thing} {string} doesn't run/play` | Then | `the rule "Hello" doesn't run` | it doesn't run · #bonk doesn't play · that step is left out |

## Pages and windows

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I open {window}` | When | `I open the dashboard` | I look at the dashboard · I look at the Music panel · I look at the strip · I am in the Studio |
| `I open the {page} page` | When | `I open the Commands page` | I open Diagnostics · I open Home in the Studio · I look at the Queue page |
| `I am on the {page} page` | Given | `I am on the Commands page` | I have it open · I am looking at it |
| `I open the {thing} {string}` | When | `I open the command "!hello"` | I open it · I open its page · I open the page of "…" |
| `I have the {thing} {string} open` | Given | `I have the layout "Main" open` | I am on the page of "…" · I have it open in Overlay layouts · Main is open in Overlay layouts |
| `I open {string}` | When | `I open "When it runs"`: a part of the page, a menu or a list | I open it out · I open its "…" menu |
| `I close/closed {window}` | Given, When | `I close the Studio` | I close it with its X · I close a window |
| `I go to another page` | When | `I go to another page` | I leave the page · I leave it |
| `I go to another page and come back` | When | `I go to another page and come back` | it is still so when I come back to the page · I close the Studio and open it again |
| `the {page} page opens` | Then | `the Themes page opens` | I am back on the Finish page · the page "…" opens |
| `{window} opens` | Then | `the dashboard opens` | I see the dashboard · the Studio comes to the front |
| `{window} {is} open` | Given, Then | `the Studio isn't open` | the dashboard is still there · every window is closed · the dashboard is closed |
| `{string} opens` | Then | `"Delete theme" opens`: a question, menu or small window | it opens with "…" |
| `{string} closes` | Then | `"Delete theme" closes` | the question is gone · the panel closes · it goes |
| `{string} opens in my browser` | Then | `"twitch.tv/activate" opens in my browser` | OBS's own download page opens |
| `the {panel} panel is on my dashboard` | Given, Then | `the Giveaway panel is on my dashboard` | "…" is on my dashboard · I add the "…" panel |
| `these pages say:` | Then | `these pages say:` page, words. Each is opened and read | the Appearance page says "…", and the About page "…" |
| `no other window opens` | Then | | |
| `I close every window of ShowSteward` | When | `I close every window of ShowSteward`: it runs on beside the clock | hidden beside the clock |
| `ShowSteward's tray icon is/isn't running` | Given | Without it, ShowSteward can't reach a site's own buttons or its song | |
| `my browser says {string}` | Then | `my browser says "You're signed in to Patreon"` | |
| `the page has, in this order:` | Then | `the page has, in this order:` what. Other things may be between them | |
| `the page has these to change:` | Then | `the page has these to change:` words, is. Each box by the words beside it, and the whole of what is in it | |
| `I can change:` | Then | what: these boxes and choices are there, and none is greyed out | |
| `the title bar says {string}` | Then | `the title bar says "comedymonkey · Minecraft"` | |
| `I drag the panel {string} to the right of {string}` | When | `I drag the panel "Music" to the right of "OBS"`. `"the board"` is its right edge | I drop Music on OBS |
| `I drag the edge between {string} and {string} to the left` | When | `I drag the edge between "Chat" and "OBS" to the left` | |
| `I add the {panel} panel to my dashboard` | When | `I add the Reward requests panel to my dashboard` | |

## Pressing, choosing and typing

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press/pressed {string}` | Given, When | `I press "Start show"`. At @core only a button that does one thing wherever it is, as on a deck | I press it · I press the button · I click · I press Next |
| `I turn/turned {switch} {string}` | Given, When | `I turn on "Lower music during alerts"` | I switch "…" on · I tick "…" · I untick "…" |
| `I set {string} to {string}` | Given, When | `I set "Gap between alerts" to "3.5 s"` | I change "…" to "…" · I move "…" to 5 · I set the goal bar's "…" to "…" |
| `I move/moved {string} above {string}` | Given, When | `I move "Gameplay" above "Chat"` | I put "…" in front of "…" · I drag "…" to the top |
| `I move/moved {string} below {string}` | Given, When | `I move "Chat" below "Gameplay"` | I drag it to the end |
| `I am/was told {string}` | Given, Then | `I am told "Choose a track first"` | it is refused, and I am told "…" · a message says "…" |
| `I am told nothing` | Then | `I am told nothing` | I am not warned of anything · nothing is said about it |
| `I am/was asked {string}` | Given, Then | `I am asked "Clear the queue?"` | the question says "…" · I am asked first, with "…" · the page asks "…" · I am asked whether to save |
| `I am not asked anything` | Then | `I am not asked anything` | nothing is asked · I am not asked about it |
| `I answer/answered {string}` | Given, When | `I answer "Keep editing"` | I say yes · I press "…" and say yes · I press "…" in the question |
| `I use the hotkey {string}` / `{int} times` | When | `I use the hotkey "Ctrl + Alt + P"`: the keys, pressed in any program | I press Ctrl + Alt + P in another program |
| `I hold down {string}` / `I let go of {string}` | When | `I hold down "Hold to lower music"` | |
| `I add the trigger/check/step {string}` | When | `I add the step "Send a chat message"`: from the list that "Add a …" opens, in the rule or command that is open, without saving | I choose "…" in the list of steps |
| `I press {string} on my phone` · `my tablet` · `my Stream Deck` | When | `I press "Pause alerts" on my phone`, by the button's own name | I tap the button · I press the key |
| `I press {string} on my deck` / `I press {string} for {string} on my deck` | When | `I press "Louder" for "Microphone" on my deck` | |

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press/pressed {string} on {string}` | Given, When | `I press "Delete" on "!lurk"`: on that row, card, panel, step or message | I press "…" beside "…" · for "…" · by "…" · under "…" · in the Music panel · on that line |
| `I press/pressed {string} on {who}'s {row}` | Given, When | `I press "Replay" on Kettle_Kat's line` | I press "…" on her line in Activity · I choose "…" on a message from Kettle_Kat |
| `I choose/chose {string}` | Given, When | `I choose "Neon"`: a tab, a card or something in an open list | I pick "…" · I go to the tab "…" |
| `I choose/chose {string} for {string}` | Given, When | `I choose "Skip it and note it" for "If one waits too long"` | I choose "…" under "…" · I choose "…" at "…" |
| `I choose/chose {string} in the menu of {string}` | Given, When | `I choose "Make a copy" in the menu of "Neon"` | I choose "…" in its menu · I press "…" and choose "…" |
| `I type/typed {string} in {string}` | Given, When | `I type "Friday" in "Name"` | I type "…" · I search for "…" · I look for "…" · I typed "…" as the smallest amount |
| `I fill/filled in:` | Given, When | `I fill in:` box, words | I type "…" in "…" and "…" in "…" |
| `I point at {string}` | When | `I point at "Connected"` | I rest the mouse on "…" · I hold the mouse over it |
| `I add/take {string} to/off {string}` | When | `I add "imgur.com" to "Sites anyone can link to"` | |
| `I press the key {string} {int} times` | When | `I press the key "Right" 8 times`: quickly | |
| `I can't type in {string}` | Then | | |
| `I tick:` / `only these are ticked:` / `nothing is ticked` | When / Then | `only these are ticked:` choice | |
| `these are ticked:` / `{string} isn't ticked` | Given, Then | | |
| `I open {string} in setup` / `I am on {string} in setup` | Given, When | `I open "Where is your music?" in setup`: a page by its heading, or "Donations" | |
| `I open the menu of {string}` | When | `I open the menu of "Water"`: its "…". To choose something in it: `I choose "…" in the menu of "…"` | |

## What a page shows

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the page says {string}` | Given, Then | `the page says "No commands yet"` | it says "…" · there is "…" · a line says "…" · under it it says "…" · it is headed "…" |
| `the page says:` | Then | `the page says:` words | several lines of "the page says" · it says "…", with "…" |
| `the page doesn't say {string}` | Then | `the page doesn't say "Connected"` | the notice goes · "…" is gone · there is no "…" |
| `{string} says {string}` | Given, Then | `"Neon" says "On stream"`: that row, card, button or setting | its row says "…" · its button says "…" · "…" is labelled "…" · "…" is marked "…" · beside "…" it says "…" |
| `these say:` | Then | `these say:` what, says | a Then for each row or card |
| `the {panel} panel says {string}` | Given, Then | `the Music panel says "No music yet"` | the panel says "…" |
| `the {panel} panel says:` | Then | `the OBS panel says:` words | the panel says "…", with "…" |
| `{window} says {string}` | Given, Then | `the dashboard says "Low disk space"` | a card says "…" · the title bar says "…" · the bar says "…" · the top bar says "…" |
| `the preview shows {string}` | Then | `the preview shows "Kettle_Kat just followed"`, or `"the colour #b3122b"` of any words in it | the preview draws my HTML · I see it in the preview |
| `my card is {string} with {string} edges in:` | Then | `my card is "#f3e6cc" with "#b3122b" edges in:` where: `the preview`, `Follow's picture`, `my stream`. Needs `@real-overlay`, and HTML for `Alert card` that is `a card in the theme's own colours` | every alert looks as in my theme |
| `I {can} press {string}` | Then | `I can press "Undo"`, `I can't press "Save"` | it offers "…" · there is a "…" button · with "…" · "…" is greyed out · is dimmed · can't be pressed yet |
| `I can press:` | Then | `I can press:` button | it offers "…", "…" and "…" · I can press "…" or "…" |
| `I can't press {string}, as {string}` | Then | `I can't press "Rename", as "Built-in themes keep their name"` | "…" is greyed and says "…" · its row is dimmed, says "…" |
| `the page has no {string}` | Then | `the page has no "Undo"`: a button, box, heading or row that isn't there at all | there is no "…" button · "…" isn't there · it offers no "…" |
| `I can choose these for {string}:` | Then | `I can choose these for "Who can use it":` choice | "…" is there to choose · under "…" are "…" and "…" |
| `{string} is chosen` | Given, Then | `"Mine only" is chosen` | is picked · is lit in the menu · opens with "…" chosen |
| `{string} has the words {string}` | Given, Then | `"Name" has the words "Thursday stream"` | what I typed is still there · "…" is filled in · "…" is still in the box |
| `{string} is empty` | Then | `"Name" is empty` | the box is empty again |
| `{string} is {colour}` | Then | `"OBS" is amber` | it says "…" in red · with a green dot · the icon is grey |
| `the list has:` | Then | `the list has:` the list's own headings, or some of them. Exactly these rows, in this order | only "…" is listed · it lists these · they are listed 5, 5, 5 · the row "…" says "…" |
| `the list {string} has:` | Then | `the list "Up next" has:` song | the list under "…" has "…" and "…" |
| `the list is empty` | Then | `the list is empty` | nothing is listed |
| `{string} {is} in the list` | Then | `"Pink card.png" isn't in the list` | "…" is there · "…" is found · it is listed · it is gone from the page · "…" isn't in the list, and "…" is |
| `{string} doesn't say {string}` | Then | `"Still working" doesn't say "Ko-fi"`: one part of the page. `"Top bar"` is the dashboard's | |
| `{window} says:` | Then | `the dashboard says:` words | |
| `the page doesn't say {string}`, `the {panel} panel doesn't say {string}`, `{window} doesn't say {string}` | Then | `the Chat panel doesn't say "See AutoMod's held messages here"` | the notice goes |
| `the page has none of these:` | Then | `the page has none of these:` button. In an open menu: that menu | it has no Reply, no Delete message |
| `the page has all of these:` | Then | `the page has all of these:` words, wherever on it they are | |
| `the page says {string} {int} time` | Then | `the page says "Under your £2.00 minimum" 1 time` | |
| `the list {string} has {int} lines` | Then | | |
| `{string} is under {string}` | Then | a heading, a name or a row | |
| `{string} comes after {string}` | Then | `"Sounds" comes after "Mixer"`: in the Studio's menu, under the same heading | |
| `{string} is/isn't beside {string}` | Then | `"Exclude" is beside "Next"` | at the right of the title |
| `{string} is above/below {string}` · `{string} is left/right of {string}` | Then | `"Raid" is right of "Chatters"` | beside it is · under it is |
| `{string} is in the list {string}` | Then | `"Ko-fi" is in the list "Available"` | is back under Available |
| `{string} {is} playing` | Then | | |
| `only {string} is playing` | Then | `only "Text pop" is playing`: a tile, a preview or a sound, and no other | it plays, and the others stand still |
| `the list has {int} animations/files` | Then | exactly so many | every one is there again |
| `{string} has the buttons:` | Then | `"Updates" has the buttons:` button. Exactly these | "What's new" is the only button there |
| `on each of these I can press:` | Then | `on each of these I can press:` on, buttons. Exactly these | its buttons are "…" and "…" · with "…" and "…" |
| `the {page} page says {string}` | Then | `the Automation page says "Step 1 needs a look"` | |
| `the question says {string}` | Then | `the question says "If you leave now, they are lost."`: under the title that `I am asked` gives; a part of it is enough | I am told that … |
| `the form has:` | Then | `the form has:` box, words | the form has the same question, choices and time |
| `the preview doesn't show {string}` | Then | `the preview doesn't show "Recent"` | has no title · shows no "…" |
| `the preview plays the alert` | Then | `the preview plays the alert`: by itself once it is drawn, or after "Play". Sounds says it too | I can press "Play" |
| `the Music panel has:` / `the compact strip has:` / `the player has:` | Then | `the compact strip has:` what, where. Exactly these | |
| `{who} can press {string}` · `{who} can press:` | Then | button | |

## Small windows, the keyboard and easy reading

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{window} is {int} by {int}` | Given, When | `the Studio is 1366 by 768` | the main window is 5 × 5 · in a window of 5 × 5 |
| `{window} is as small as it goes` | Given, When | `the Studio is as small as it goes` | the smallest window · the Studio window is narrow |
| `{window} is on a portrait monitor` | Given, When | `the Studio is on a portrait monitor` | narrow and tall |
| `nothing is cut off` | Then | `nothing is cut off` | nothing goes past the side · nothing of the card is cut off · the whole name shows · both names wrap |
| `I see the whole of {string}` | Then | `I see the whole of "Everything we heard on the longest night of summer"` | I see its whole name · its name isn't cut |
| `ShowSteward is on a Mac` | Given | `ShowSteward is on a Mac`, before any page is open. Its keys are `Command + S` | my computer is a Mac |
| `{string} is in view` | Then | `"Save" is in view` | its main button is in view · its title and its buttons are in view |
| `these pages fit in every size of window:` | Then | `these pages fit in every size of window:` page | a scenario or a row for each page and size |
| `I press the key {string}` | When | `I press the key "Ctrl + S"` | I press Enter · I press Escape · I press the right arrow · I press my hotkey |
| `I go to {string} with the keyboard` | Given, When | `I go to "Chat" with the keyboard` | I press Tab until the focus is on "…" |
| `the keyboard is on {string}` | Given, Then | `the keyboard is on "Name"` | the focus is on "…" · "…" has the focus · the cursor is in "…" |
| `the keyboard reaches everything on the page` | Then | `the keyboard reaches everything on the page`: in the order it is read | I have been on every button, switch, box and link once · I press Tab until I am round the page |
| `a screen reader reads these buttons:` | Then | `a screen reader reads these buttons:` button. These among others, in any order | each button says what it is for |
| `a screen reader can name everything on the page` | Then | `a screen reader can name everything on the page` | every button, box and switch has a name for a screen reader |
| `all the words are easy to read` | Then | `all the words are easy to read` | all text and the edges of boxes stand out enough · is dark enough to read easily |
| `the menu has:` | Then | `the menu has:` choice. Exactly these, in this order | a menu opens with these · I can press each one, when the page has a button of the same name |
| `I ask Windows for less motion` | When | | Windows is set to show less motion |

## My stream

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I am live` | Given, Then | `I am live` | I am streaming · my stream is running |
| `I am not live` | Given, Then | `I am not live` | I am offline |
| `I have been live for {time}` | Given | `I have been live for 2 hours` | my stream started an hour ago |
| `my stream starts` | When | `my stream starts` | I go live |
| `my stream ends` | When | `my stream ends` | I end the stream · I stop the stream in OBS |
| `my stream drops` | When | `my stream drops` | my stream is cut off |
| `my stream comes back` | When | `my stream comes back` | I start streaming again |
| `my stream comes back within {int} minutes` | When | `my stream comes back within 10 minutes` | |
| `{int} people are watching` | Given | `42 people are watching` | with 42 viewers |
| `my title is {string}` | Given, Then | `my title is "Building a castle"` | my title on Twitch is "…" |
| `my category is {string}` | Given, Then | `my category is "Minecraft"` | I am playing Minecraft |
| `an ad break of {time} starts/started` | Given, When | `an ad break of 90 seconds starts` | I run a 90-second ad · an ad break began |
| `the ad break ends` | When | `the ad break ends` | the ads are over |
| `my numbers on Twitch are:` | Given, Then | `my numbers on Twitch are:` what, is: Viewers, In chat, Followers, Subs, Sub points. `not said` is a number Twitch won't give | I have 4,812 followers |
| `my stream on Twitch has:` | Given, Then | `my stream on Twitch has:` what, is: Title, Category, Language, Tags, Content labels | |
| `my next ad is {time} away` | When | `my next ad is 2 minutes away` | |

## What people do on Twitch

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{who} follows/followed me` | Given, When | `Kettle_Kat follows me` | a follow comes in |
| `{int} people follow/followed me within {time}` | Given, When | `12 people follow me within 10 seconds` | 12 viewers follow me |
| `{who} subscribes/subscribed at tier {int}` | Given, When | `SubSam subscribes at tier 1` | SubSam subs |
| `{who} resubscribes/resubscribed for month {int} with {string}` | Given, When | `SubSam resubscribes for month 14 with "Still here"` | SubSam shares a resub |
| `{who} gifts/gifted {int} sub(s)` | Given, When | `Kettle_Kat gifts 5 subs` | Kettle_Kat gifts a sub to Rookwood |
| `{who} cheers/cheered {int} bits` | Given, When | `Kettle_Kat cheers 100 bits` | a cheer of 100 bits |
| `{who} cheers/cheered {int} bits with {string}` | Given, When | `Kettle_Kat cheers 100 bits with "Go on!"` | |
| `{who} raids/raided me with {int} viewer(s)` | Given, When | `OtherStreamer raids me with 42 viewers` | a raid comes in |
| `{who} redeems/redeemed {string}` | Given, When | `Kettle_Kat redeems "Hydrate"` | Kettle_Kat redeems it · uses my reward |
| `{who} redeems/redeemed {string} with {string}` | Given, When | `Kettle_Kat redeems "Pick a song" with "Tidewater"` | |
| `a hype train is at level {int}` | Given, When | `a hype train is at level 3` | a hype train is running at level 3 · the train reaches level 3 |
| `the poll {string} is running, with:` | Given | `the poll "Which map?" is running, with:` choice, votes | a poll is running |
| `the prediction {string} is running, with:` | Given | `the prediction "Will I win?" is running, with:` outcome, points | a prediction with "…" and "…" |
| `{who} donates/donated {money} on {service}` | Given, When | `Kettle_Kat donates £5.00 on Ko-fi` | tips me £5 on StreamElements · a donation of £5 comes in · a real donation |
| `{who} donates/donated {money} on {service} with {string}` | Given, When | `Kettle_Kat donates £5.00 on Ko-fi with "For the new mic"` | with the message "…" |
| `I send/sent a test {alert}` | Given, When | `I send a test follow` | I send the test "…" · a pretend donation |
| `{who} shares a watch streak of {int} streams` | When | `Kettle_Kat shares a watch streak of 5 streams` | |
| `{who} {is} in my chat` · `{who} leaves my chat` · `these people are in my chat:` | Given, When | `these people are in my chat:` who, and what matters: follows me, subscribes, has watched for | lurkers |
| `on Twitch, {string} is {string}` | Then | `on Twitch, "Which boss first?" is "running"`: running, ended, locked, taken out of chat, paid out to No chance, or cancelled, and the points given back | the poll has ended on Twitch |
| `on Twitch, {who}'s {string} is {string}` | Then | `on Twitch, Kettle_Kat's "Hydrate!" is "refunded"`: waiting, done or refunded | gets the points back on Twitch |
| `these are waiting in Reward requests:` | Then | `these are waiting in Reward requests:` who, reward. The longest waiting first | Kettle_Kat is waiting in "Reward requests" |
| `nobody is waiting in Reward requests` | Then | `nobody is waiting in Reward requests` | it is gone from "Reward requests" |
| `{who} {is} in the giveaway` · `{who} and {who} are in the giveaway` · `{int} people are in the giveaway` | Given, Then | `Kettle_Kat is in the giveaway` | 1 has entered · Kettle_Kat is in |
| `the wheel {string} spins {int} time(s)` · `doesn't spin` | Then. The first as When too | `the wheel "Forfeits" spins 3 times`: since the story began | the wheel stays still |

## Chat

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{who} says/said {string} in chat` | Given, When | `Kettle_Kat says "!hello" in chat` | Kettle_Kat uses "!hello" · types · chats · Kettle_Kat used "!hello" |
| `{who} says/said {string} in chat {int} times` | Given, When | `Kettle_Kat says "!hello" in chat 2 times` | twice within 10 seconds · three times |
| `these people chat:` | Given, When | `these people chat:` who, says | Kettle_Kat says "…" and then "…" · enough chat lines come in |
| `{int} people say/said {string} in chat` | Given, When | `5 people say "KEKW" in chat` | 5 people send "…" within 5 seconds |
| `I say/said {string} in chat` | Given, When | `I say "!hello" in chat` | I type "…" in chat · I send "…" from the chat box |
| `ShowSteward says {string} in chat` | Then | `ShowSteward says "Welcome!" in chat`: once | the command replies "…" · ShowSteward says "…" in chat, once |
| `ShowSteward answers {who}` | Then | `ShowSteward answers VipVera` | ShowSteward answers · it answers |
| `ShowSteward answers only {who}` | Then | `ShowSteward answers only ModMina` | Rookwood gets no answer |
| `ShowSteward answers {int} time(s)` | Then | `ShowSteward answers 1 time` | ShowSteward answers once · answers twice |
| `nothing is said in chat` | Then | `nothing is said in chat` | ShowSteward doesn't answer · stays silent · doesn't reply |
| `{who}'s message is deleted` | Then | `Kettle_Kat's message is deleted` | Twitch deletes the message · that message has gone · it is caught |
| `{who}'s message stays in chat` | Then | `Kettle_Kat's message stays in chat` | it stays · chat is left alone |
| `{who} {is} timed out` | Given, Then | `Rookwood isn't timed out` | I undo the time-out · Rookwood is not timed out |
| `{who} {is} banned` | Given, Then | `Rookwood is banned` | I take the ban back |
| `in my chat, {string} is {switch}` | Given, Then | `in my chat, "Followers-only" is on` | Twitch turns it on in my chat · slow mode is off · Chat modes shows it on |
| `ShowSteward has said {string} in chat {int} time(s)` | Then | `ShowSteward has said "Thanks!" in chat 1 time`: since the story began | |
| `ShowSteward doesn't say {string} in chat` | Then | `ShowSteward doesn't say "Follow me" in chat`: something else shows when to look | |
| `these people chat/chatted:` | Given, When | `these people chatted:` who, says | |
| `{who} says/said {string} in {who}'s chat` | Given, When | `Rookwood says "hello" in OtherStreamer's chat` | |
| `{who}'s message is marked {string}` | Then | `Kettle_Kat's message is marked "held"`: the last one they sent, in the page's words | it is crossed out · the line is marked as |
| `{who} turns/turned {switch} {string} in my chat` | When | `ModMina turns off "Shield mode" in my chat` | |
| `the Chat panel has {int} test lines` | Then | `the Chat panel has 5 test lines` | made-up lines, each marked as a test |

## Viewers and their points

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my viewer points are called {string}` | Given | `my viewer points are called "Coins"` | viewer points are on, called Coins, with the ready-made amounts |
| `chatting earns nothing` | Given | `chatting earns nothing`: say it wherever a balance has to be exact | |
| `{who} has {int} {currency}` | Given, Then | `Kettle_Kat has 100 Coins` | still has · has 30 Coins left · has the 5 Coins back · no Coins are taken |
| `these people have {currency}:` | Given, Then | `these people have Coins:` who, has | Kettle_Kat has 5 Coins and Rookwood has 5 · have 5 Coins each |
| `nobody's {currency} change` | Then | `nobody's Coins change` | no Coins are taken · nobody earns Coins for it |
| `{who} has the role {string}` | Given, Then | `Rookwood has the role "Regular"` | Rookwood has my role "…" |
| `I give {who} {int} {currency}` · `I take {int} {currency} from {who}` · `I set {who}'s {currency} to {int}` | When | `I give Kettle_Kat 40 Coins` | I add 40 Coins in Balances |
| `I reset everyone's Coins` | When | | |
| `{who}'s card has:` | Then | `Kettle_Kat's card has:` what, is | |
| `I open {who}'s card` | When | `I open Kettle_Kat's card` | |
| `{who}'s card opens` | Then | `Kettle_Kat's card opens` | |
| `{who} {is} on the Viewers page` | Given, Then | `NewHere isn't on the Viewers page` | ShowSteward has never seen NewHere in my chat · is gone from the Viewers page |
| `{who} {is} under {string}` | Then | `Kettle_Kat is under "Regulars only"`: that filter of the page | |
| `{who} doesn't have the role {string}` | Then | `Kettle_Kat doesn't have the role "Patron"` | |
| `I add {int} to the counter {string}` / `I set the counter {string} to {int}` | When | `I add 2 to the counter "Creepers"` | |

## Twitch and the other services

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{service} {is} connected` | Given, Then | `Ko-fi is connected`, `DonorDrive isn't connected` | is connected again · is still connected · is still not connected |
| `I connect/connected {service}` | Given, When | `I connect Plex` | I follow my DonorDrive page |
| `I disconnect/disconnected {service}` | Given, When | `I disconnect StreamElements` | I sign out of Twitch · I switch the connection to OBS off |
| `{service} can't be reached` | Given, When | `Twitch can't be reached` | Twitch is down · lost touch with it · the relay isn't online |
| `{service} answers again` | When | `Twitch answers again` | Twitch can be reached again · the bridge answers again · Twitch answers after all |
| `{service} doesn't answer` | Given, When | `Twitch doesn't answer`: it was asked, and says nothing | it gets no answer · Twitch is slow |
| `{service} refuses, as {string}` | Given, When | `Twitch refuses, as "That channel takes no raids"` | Twitch refuses it because |
| `my internet goes off` | When | `my internet goes off` | I was offline |
| `my internet comes back` | When | `my internet comes back` | I am online again |
| `{service} is sent:` | Then | `Twitch is sent:` what, is | ShowSteward asks Twitch to · the poll runs on Twitch with all of that · the post goes |
| `nothing is sent to {service}` | Then | `nothing is sent to Twitch` | nothing changes on Twitch · nothing is posted to Discord |
| `I sign in to {service} as {string}` | When | `I sign in to Fourthwall as "Rookwood Merch"`: the account, campaign or shop it is for | |
| `I press {string} on {service}'s website` | When | `I press "Cancel" on Tiltify's website` | I turn it down on Patreon |
| `{service} ends/ended ShowSteward's sign-in` | Given, When | `Tiltify ends ShowSteward's sign-in`: I removed it there, or it no longer takes the token | no longer accepts my JWT |
| `my Plex server {string} goes/went offline` / `comes back` / `is offline` | Given, When | `my Plex server "Attic" goes offline`. `Plex can't be reached` is Plex's own website | |
| `my Plex server {string} has the libraries:` | Given | `my Plex server "Attic" has the libraries:` library, songs, label. One with a label is in use | |
| `I approve ShowSteward on Plex` | When | `I approve ShowSteward on Plex` | |
| `{string} {is} in my computer's secure store` | Then | `"My bridge's key" is in my computer's secure store`, `"my JWT" isn't in my computer's secure store` | my JWT is deleted from this PC |
| `{string} gets the request, with:` | Then | `"https://board.example" gets the request, with:` what, is | |
| `no web request is sent` | Then | | |
| `my phone's deck has the buttons:` | Given | button: what it does. Then any of its settings, by their names in the deck layout: `label`, `In`, `Each press`, `Then`, `Mods can press this`, `Ask before running`. With no label it has the one ShowSteward gives it. My phone is paired too. A deck no scenario speaks of is a new copy's | my deck has a "…" button |
| `my phone is paired` · `my tablet is paired` · `{string} is paired` | Given | `"iPhone · Safari" is paired`, when its name matters | |

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `ShowSteward is asked to {string}, with:` | Then | `ShowSteward is asked to "Start a poll", with:` what, is. What the page sends when only the page is running | ShowSteward is asked for · ShowSteward asks Twitch for |
| `ShowSteward isn't asked to do anything` | Then | `ShowSteward isn't asked to do anything`: since the last `When`, and the `And`s under it | nothing is saved until I press "…" · it isn't done until I press "…" |
| `ShowSteward doesn't answer the page` | Given, When | `ShowSteward doesn't answer the page` | the background service stops · ShowSteward doesn't answer |
| `ShowSteward answers the page again` | When | `ShowSteward answers the page again` | the background service is back · ShowSteward answers |

## OBS

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `OBS is closed` | Given, Then | `OBS is closed` | OBS isn't open |
| `OBS opens` | When, Then | `OBS opens` | I open OBS · OBS is opened again |
| `OBS closes` | When, Then | `OBS closes` | I close OBS |
| `OBS has the scenes:` | Given, Then | `OBS has the scenes:` scene, layout, sources. Connects it too | OBS is connected, with my layout Main in "…" and my layout Breaks in "…" · OBS is connected, with the scenes "…", "…" and "…" |
| `my overlay is open in OBS` | Given, Then | `my overlay is open in OBS` | my overlay is in OBS, in the scene on air · ShowSteward Overlay is in OBS |
| `the scene on air is {string}` | Given, Then | `the scene on air is "Gaming"` | OBS switches to "…" · OBS stays on "…" · OBS goes back to "…" |
| `I switch/switched to the scene {string}` | Given, When | `I switch to the scene "Gaming"` | I change scene in OBS |
| `the source {string} {is} hidden in the scene {string}` | Given, When, Then | `the source "Webcam" is hidden in the scene "BRB"` | I hide "…" with its eye in OBS · "…" is back in "…" · it is shown again |
| `the source {string} {is} muted in OBS` | Given, When, Then | `the source "Mic/Aux" is muted in OBS` | my microphone is muted · I unmute "…" in OBS · my microphone is on in OBS |
| `nothing changes in OBS` | Then | `nothing changes in OBS` | "…" in OBS isn't touched · OBS stays as it is |
| `OBS {version} is open` | Given | `OBS 31.1.2 is open` | |
| `the source {string} has in OBS:` | Given, Then | what, is: `Volume`, `Track 2` | |
| `the source {string} {is} in the scene {string}` | Given, Then | also `is in every scene`, `is in none of my scenes` | |
| `I delete the source {string} from the scene {string} in OBS` | When | | is taken out |
| `I add/rename/delete the scene {string} in OBS` | Given, When | `I add the scene "Interview" in OBS`, `I rename the scene "BRB" to "Back soon" in OBS`. After Given: `I renamed …` | |
| `I rename/renamed the source {string} to {string} in OBS` | Given, When | `I rename the source "ShowSteward Overlay: Main" to "My alerts" in OBS` | I named it myself in OBS |
| `I take/took {string} out of the scene {string} in OBS` | Given, When | `I take "ShowSteward Music" out of the scene "Gaming" in OBS` | |
| `the filter {string} on {string} is {switch}` | Given, Then | `the filter "Red alert" on "Webcam" is on`: an OBS source's filter | |
| `the source {string} in OBS has:` | Given | `the source "Desk mic" in OBS has:` what, is | is muted in OBS · is at volume 0 · is only monitored |
| `OBS has the microphone {string}` | Given | `OBS has the microphone "Mic/Aux"` | |
| `the scene menu has:` | Then | scene | the menu lists |
| `I choose {string} in the scene menu` | When | | |
| `I switch to the scene collection {string}` | When | | I open the collection |
| `nothing else changes in OBS` | Then | beside what the story just said | |
| `OBS starts/stops recording` / `OBS {is} recording` | When / Given, Then | with `as "Hybrid MP4"` after it when the format matters | I press record |
| `OBS starts/stops streaming` | When | what a rule waits for. For the stream itself: `my stream starts` | |
| `I am warned only of {string}` | Then | `I am warned only of "Mic muted"`: as the OBS panel's chip says it | |
| `Diagnostics says {string}` | Then | | |
| `Diagnostics says:` | Then | `Diagnostics says:` check, how it is (`passes`, `warns`, `is off`), why, offers | "overlay in OBS" passes in Diagnostics |
| `my own browser source {string} shows the layout {string} in the scene {string}` | Given, When | `my own browser source "My overlay" shows the layout "Breaks" in the scene "Webcam"` | I add a browser source at Breaks' address |
| `the source {string} shows the layout {string}` | Then | `the source "My overlay" shows the layout "Main"`: its page has loaded, and is that layout | viewers see Breaks |
| `I give/gave the scene {string} the layout {string}` | Given, When | `I give the scene "Webcam" the layout "Breaks"` | I give Breaks the scene "Webcam" too |
| `ShowSteward warns about the scene {string}, as {string}` | Then | `ShowSteward warns about the scene "Gameplay", as "taken out"`: `no overlay`, `taken out` or `two layouts` | ShowSteward says that it was taken out |
| `my overlay opens in OBS` | When | `my overlay opens in OBS`: also again, after it was closed | my overlay shows it |

## What viewers see and hear

At @core: what the overlay in OBS is sent. At @screen: the overlay itself.

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `viewers see {string}` | Then | `viewers see "Kettle_Kat just followed"` | it shows on stream · the chat box on stream shows "…" · the card says "…" |
| `viewers don't see {string}` | Then | `viewers don't see "Kettle_Kat"` | it goes from the stream · viewers see no card |
| `on stream, {string} says {string}` | Given, Then | `on stream, "Goal bar" says "£120 of £500"` | the goal bar on my overlay is "…", at £5 of £5 · my goal bar shows |
| `on stream, {string} has:` | Then | `on stream, "Event list" has:` line. Exactly these, in this order | the top row of the event list says "…" and "…" |
| `on stream, {string} {is} showing` | Given, Then | `on stream, "Goal bar" isn't showing` | it is shown on the overlay · viewers see it back · viewers see no goal bar · the bar goes · is hidden |
| `on stream, {string} looks as it did` | Then | `on stream, "Goal bar" looks as it did` | the goal bar on stream has the built-in HTML · still has my HTML |
| `nothing shows on stream` | Then | `nothing shows on stream` | nothing of my overlay is on stream · nothing is playing on stream |
| `viewers {can} hear {string}` | Given, Then | `viewers can hear "Tidewater"`: a song, a sound or a source | viewers hear #bonk · "…" is playing · the music plays · viewers don't hear me · it is silent |
| `viewers can hear {string} at {int}` | Given, Then | `viewers can hear "Microphone" at 80` | viewers hear me at 80 · viewers hear it at 40 |
| `viewers can hear {string} read aloud` | Then | `viewers can hear "For the new mic" read aloud` | the voice says "…" · it is read on stream |
| `viewers hear nothing` | Then | `viewers hear nothing` | no sound plays |
| `I put the theme {string} on stream` | When | `I put the theme "Marquee" on stream`. At @screen that is `I press "Use on stream" on "Marquee"` | I use that theme |
| `on stream, {string} is at the {string}` | Then | `on stream, "Sound alert" is at the "Top left"` | |
| `on stream, {string} is empty` | Then | `on stream, "Event list" is empty` | nobody is on the Leaderboard · the event list starts empty |
| `{string} {is} hidden in the layout {string}` | Given, When | `"Effects" is hidden in the layout "Breaks"` | I hide it with its eye · "Show in this layout" is off |
| `I copy/copied {string} from the layout {string} to the layout {string}` | Given, When | `I copy "Chat" from the layout "Main" to the layout "Breaks"` | |
| `the animation {string} plays with:` | Then | `the animation "Hype burst" plays with:` what, is: Name tag, Sound, Volume, Where it shows. `none` when it has none | with Kettle_Kat and "!hype" on its tag |
| `the animation {string} finishes` | When | | Hype burst ends |
| `the animation {string} opens` | Then | its own page: the HTML, or the settings of a video | "…" opens in the HTML editor |

### At any level: a theme with my own HTML

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my theme {string} has my own HTML for {string}` | Given, Then | `my theme "My Marquee" has my own HTML for "Goal bar"` | "…" is on stream with my own HTML for goal bars · I have the HTML of … open in "…" |
| `my theme {string} has my own HTML for:` | Given, Then | `my theme "My Marquee" has my own HTML for:` widget | "…" is on stream with my own HTML for every widget |

## Alerts

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the {alert} alert is {switch}` | Given, Then | `the raid alert is off` | the Hype Train alert is on |
| `the {alert} alert has:` | Given, Then | `the cheer alert has:` what, is | the Cheer alert has the sizes 5 or more, 5 to 5, and 5 to 5 |
| `the {alert} alert has the sizes {string}` | Given, Then | `the cheer alert has the sizes "1,000 or more, 100 to 999"`: exactly these, from the top. `"none"` for no sizes | |
| `{who}'s {alert} alert is playing` | Given, Then | `Kettle_Kat's follow alert is playing` | an alert is playing · an alert is showing |
| `{who}'s {alert} alert is waiting` | Given, Then | `SubSam's sub alert is waiting` | is behind it · waits its turn · the alert is still waiting |
| `{who}'s {alert} alert plays` | Then | `SubSam's sub alert plays` | it plays its alert · the next alert plays · the Donation alert plays |
| `{who}'s {alert} alert plays with {string}` | Then | `Kettle_Kat's donation alert plays with "£5.00"` | the Donation alert plays with "…" and "…" |
| `{who}'s {alert} alert doesn't play` | Then | `Kettle_Kat's follow alert doesn't play` | is skipped · never plays |
| `{who}'s {alert} alert finishes` | When | `Kettle_Kat's follow alert finishes` | the alert has finished · its time is up |
| `the alerts play in this order:` | Then | `the alerts play in this order:` who, alert | they play one after the other |
| `{int} alert(s) is/are waiting` | Given, Then | `50 alerts are waiting` | alerts are held and 5 follow alerts are waiting |
| `alerts are {doing}` | Given, Then | `alerts are paused` | my alerts are paused · alerts pause · alerts keep playing |
| `I let alerts play again` | When | `I let alerts play again` | I resume alerts |
| `I replay {who}'s {alert} alert` | When | `I replay Kettle_Kat's follow alert` | I replay it from Activity |
| `no alert plays` | Then | `no alert plays`: since the last `When`, and the `And`s under it | no alert plays yet · no other alert plays |
| `the {alert} alert plays` | Then | `the hype train alert plays`: a test, or one that is about nobody. Where a viewer set it off: `Kettle_Kat's follow alert plays` | the test plays on stream |
| `all the alerts have played` | When | Every alert has finished, the ones that waited as well, and so has the gap after the last | it has finished playing · once they have all had their turn |
| `the alert on stream has no {row}` | Then | `the alert on stream has no second line`, or `no gap where a line is missing` | |
| `I open the {alert} alert` | When | `I open the cheer alert`: its own page | I press "Edit" beside Cheer |
| `I turn {switch} the {alert} alert` | When | `I turn on the follow alert` | |
| `the {alert} alert is as I left it` | Then | `the cheer alert is as I left it`: as it was saved last | stays for as long as it did before · that size isn't saved |

## Music

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have a playlist {string} with {int} songs` | Given | `I have a playlist "Cosy building" with 3 songs` | Use `I have the playlist "…", with:` when the songs' names matter |
| `music is playing` | Given, Then | `music is playing` | I have music on · viewers can hear my music |
| `I play {string}` | When | `I play "Tidewater"` | I press play on "…" |
| `I play the playlist {string}` | When | `I play the playlist "Cosy building"` | I start "…" |
| `I turn the music up/down to {int}` | When | `I turn the music down to 40` | I set the stream volume to 40% |
| `the music is at {int}` | Given, Then | `the music is at 40` | my stream volume is 40% · the music is as loud as it was before · the music is lowered |
| `the music is paused` | Given, Then | `the music is paused` | the music stops · no music is playing |
| `up next are:` | Given, Then | `up next are:` song. In this order | up next are "…", "…" and "…", in that order · with "…" up next |
| `{string} ends` | When | `"First Light" ends` | the track that's playing ends |
| `{string} is at {place}` | Given, Then | `"First Light" is at 1:20`: also `0:00` for its beginning | plays from its beginning · from the same place |
| `I can hear {string}` / `I can't hear {string}` | Given, Then | `I can hear "Quiet Hours"`: in my headphones | I still hear · only I hear |
| `I can hear {string} only from {string}` | Then | `I can hear "First Light" only from "Headphones (Arctis Nova 7)"`: also `"OBS's monitoring device"` and `"my computer's default device"` | from the device under "Play to" |
| `I hear nothing` | Then | `I hear nothing`: nothing plays in the window itself | without its sound |
| `I have no music of my own` | Given | With `"Starter music" is off` where there must be none at all | I have no music |
| `I remove/removed the folder {string} from ShowSteward` | Given, When | `I remove the folder "My music" from ShowSteward` | its folder has been taken out of ShowSteward |
| `{string} is/isn't in my library` | Then | `"Tidewater" isn't in my library` | |
| `ShowSteward follows {string}` | Given | `ShowSteward follows "Spotify"`: that app's songs show when my own music doesn't play | |
| `{string} plays {string} by {string}` | When | `"Spotify" plays "Tidewater" by "Northern Arcade"`: another app on this computer | a video plays in my browser |
| `the mixer is {switch}` / `I turn {switch} the mixer` | Given, Then / When | | I press "Switch the mixer on" |
| `the mixer has:` | Given, Then | sound, volume, silent in | all three are at 70 |
| `{string} is at {int} in my headphones` | Given, Then | | |
| `I unplug {string}` / `I plug in {string}` | When | `I unplug "Headphones (Arctis Nova 7)"` | |

The sentences of [music/follows-the-stream.feature](music/follows-the-stream.feature) have their code already and stay as they are. Those that aren't above belong to the music part:

`I chose a playlist to start with my stream` · `viewers can already hear music I put on` · `I am live and music is playing` · `my stream dropped while music was playing` · `I paused the music after my stream dropped` · `the playlist starts playing` · `the music I put on carries on` · `the music fades out over {int} seconds` · `the music stays paused` · `the same track carries on`

## Shows, rehearsals and panic

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my show {string} has the parts:` | Given, Then | `my show "Friday" has the parts:` part, scene, says, planned | my show "…" has the parts "…", "…", "…" and "…" · each part switches OBS to the scene of its own name · "…" is planned for 5 minutes |
| `the show is in the part {string}` | Given, Then | `the show is in the part "Chat"` | the show is still in "…" · the show is in its first part · the part starts |
| `no show is running` | Given, Then | `no show is running` | the show has ended |
| `everything the pre-show check looks at is fine` | Given | `everything the pre-show check looks at is fine` | the check says I am ready |
| `I start/started a rehearsal` | Given, When | `I start a rehearsal` | I start rehearsing · I am rehearsing · a rehearsal is running |
| `I end the rehearsal` | When | `I end the rehearsal` | |
| `panic is {switch}` | Given, Then | `panic is on` | panic goes on · panic doesn't go on · panic is still on |
| `I set off panic` | When | `I set off panic` | I press the panic button |
| `I undo panic` | When | `I undo panic` | I press "Undo" on the panic bar · I undo the panic |
| `I run the pre-show check` | When | It waits until the check is done. My voice is heard unless the story says otherwise | |
| `the pre-show check says:` | Then | `the pre-show check says:` line, why, colour, button. An empty button is no button | it says … in red, with … |
| `the pre-show check says {string}` · `the pre-show check doesn't say {string}` | Then | `the pre-show check says "You are ready"` | that line is gone |
| `panic has these steps of my own:` | Given | step, for: steps as Add a step names them | I added "Mute an OBS source" to panic |

## Activity, and being told outside ShowSteward

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `Activity says {string}` | Then | `Activity says "Kettle_Kat followed"` | Activity lists it · Recent events says "…" · its line in Activity says "…" · Activity says so, with Kettle_Kat's name |
| `Activity has:` | Then | `Activity has:` line, note. The newest lines, newest first | Activity says "…", with "…" |
| `Activity doesn't say {string}` | Then | `Activity doesn't say "Kettle_Kat"` | Activity says nothing about it |
| `Windows tells me {string}` | Then | `Windows tells me "Lost the connection to OBS"` | sent as a Windows notification |
| `Activity says {string} {int} time(s)` | Then | `Activity says 'Plex server "Attic" is back.' 1 time` | says once |
| `I am told:` | Then | `I am told:` words. For words with both kinds of quotes in them, or several messages | |
| `I am told {string} {int} time(s)` | Then | `I am told "Connecting to OBS again" 1 time`: in the whole story | once |
| `I am not told {string}` | Then | `I am not told "Lost the connection to Twitch"` | |
| `I am warned {string}` / `I am not warned {string}` / `I am warned of nothing` | Then | What the Core says is wrong, for as long as it is; `I am told` is an answer to what I did | ShowSteward says "…" is missing |
| `the message is gone from Windows' notification centre` · `the message is still in Windows' notification centre` | Then | the one that `Windows tells me {string}` found before it | |
| `no sound plays on any device` | Then | after `Windows tells me "Your microphone is muted in OBS"` | |
| `Windows tells me nothing` · `Windows has told me {int} time(s)` | Then | `Windows has told me 1 time` | no second message comes |
| `the rule's run says {string}` | Then | `the rule's run says "Music lowered to 10%"`: the run just made. With a table (`the rule's run says:` words), all its notes in order | the rule says |
| `the step {string} runs/doesn't run` | Then | `the step "Web request" doesn't run` | nothing is sent to the address |

## Moderators and assistants

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{who} is {string} in my mod view` | Given, Then | `ModMina is "Trusted" in my mod view` | ModMina is a Trusted mod · is switched on as Helper |
| `{who} opens/opened my mod view` | Given, When | `ModMina opens my mod view` | ModMina has my mod view open · they sign in to my mod view |
| `{who} presses/pressed {string} in my mod view` | Given, When | `ModMina presses "Pause alerts" in my mod view` | she presses "…" on her Live page |
| `{who} is told {string}` | Then | `ModMina is told "Someone else changed it first"` | her page says "…" · she is told |
| `{who} {can} see {string} in my mod view` | Then | `ModMina can't see "Mixer" in my mod view` | it lets her · a Trusted mod can · a Helper can't · it has nothing of |
| `my assistant is connected, and may:` | Given | `my assistant is connected, and may:` permission | my assistant is connected and may control my stream and moderate my chat · with every permission |
| `my assistant asks to {string}` | When | `my assistant asks to "Set off the panic button"` | my assistant tries to switch OBS to "…" |
| `my assistant asks to {string}, with:` | When | `my assistant asks to "Make a command", with:` what, is | my assistant makes a rule that |
| `my assistant is told {string}` | Then | `my assistant is told "The streamer said no."` | Claude is told "…" · it is told that |
| `the AI assistants page lists:` | Given, Then | `the AI assistants page lists:` line, note, buttons. The lines made since the story last looked at it, newest first, and no others; a long line may be given by its first words | the page has a line for it, with "Open" and "Undo" · has one line for all of it |
| `I undo {string}` / `I undo each of these` | When | `I undo "Minecraft deleted"`: "Undo" on the message that says so, on that line of Activity or on that line of the AI assistants page. Each of these: the lines just looked at, newest first | I press "Undo" on that line · on the message |
| `I am asked:` | Given, Then | `I am asked:` question, why. Both as they are on my screen; a long one may be given by a part of it | I am asked first, with "…" · the question says "…" |
| `my assistant is told:` | Then | `my assistant is told:` words. Part of the answer is enough | it is told that … |
| `my assistant {is} connected` | Given, Then | `my assistant isn't connected` | ShowSteward has it as connected now |

## Time, closing and starting again

### At any level

Time only moves in a `When`, so "2 seconds later" is never part of a `Then`: `When 2 seconds pass`, `Then SubSam's sub alert plays`. Around an edge, say both sides of it.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{time} pass/passes` | When | `10 minutes pass` | 5 minutes later · after 5 seconds · the time is up · less than 30 seconds later: `29 seconds pass` · the next day: `1 day passes` |
| `it is {string}` | Given, When | `it is "Friday 20:00"` | it is Thursday · at quarter to nine in the evening |
| `ShowSteward restarts/restarted` | Given, When | `ShowSteward restarts` | I close ShowSteward and open it again · it still does after a restart |
| `I close/closed ShowSteward` | Given, When | `I close ShowSteward` | I quit ShowSteward |
| `I start/started ShowSteward` | Given, When | `I start ShowSteward` | I open ShowSteward · I open ShowSteward again · ShowSteward starts |
| `ShowSteward crashes/crashed` | Given, When | `ShowSteward crashes` | ShowSteward stopped by itself |
| `my PC goes to sleep` / `my PC wakes up` | When | | |
| `ShowSteward is running on {string}` | Given | `ShowSteward is running on "a Mac"`; `Windows, with its tray icon` | |
| `{app} is/isn't open` / `{app} opens` | Given, When | `Firebot is open` | |
| `{app} has:` | Given | `Firebot has:` what, name, is | in Firebot I had … |
| `setup is at {string}` | Given, When, Then | `setup is at "Choose a look"`: the page's own heading, never the step's name | I am on the look step · setup asks "…" |
| `setup is/isn't finished` | Given, Then | It counts as finished, whatever was skipped | |
| `my set-up is from before {string}` | Given | `my set-up is from before "setup was there"` | I used an older version |
| `I restore/restored the backup {string}` / `, with:` | Given, When | `I restore the backup "Old PC"`: by its name, its time or its reason. With `only {string} from`, one part of it. The Given is for the page after it | |
| `I undo/undid the restore` | Given, When | | |
| `I switch to the profile {string}` | When | `I switch to the profile "Main"`. On its page: `I choose "Main"` | |

## Saving, and changes from two places

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `nothing is saved` | Then | `nothing is saved` | it isn't saved · nothing is added · nothing is kept |
| `the {thing} {string} is changed in another window` | Given, When | `the theme "Neon" is changed in another window` | another window saves it · she saves her change first |
| `the {thing} {string} is deleted in another window` | Given, When | `the theme "Neon" is deleted in another window` | it is deleted while I have it open |
| `the {thing} {string} is changed in another window to have:` | When | `the wheel "Forfeits" is changed in another window to have:` what, is | |

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have changed the {thing} {string} and not saved it` | Given | `I have changed the command "!hello" and not saved it` | I have unsaved changes to · I have typed HTML for Chat and haven't saved it |
| `my changes are still on the page` | Then | `my changes are still on the page` | what I wrote is still there · I am back in the HTML with my changes in it |
| `ShowSteward is asked to {string}` | Then | `ShowSteward is asked to "Install the update"`, when there is nothing to add in a table | |
| `ShowSteward is asked {int} time(s) to {string}, with:` | Then | `ShowSteward is asked 1 time to "Test an alert", with:` what, is | |
| `ShowSteward says it is done` | When | the answer the page was waiting for has come | |

That something was kept is shown by going away and coming back, or by a restart, and looking again. No sentence says "it is saved" by itself.

## Files and folders

Files and folders are a `{thing}` too: `I have the file "Pink card.png"`, `I have the folder "My music", with:`, `the file "commands.json" has:`.

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I choose/chose the {thing} {string}` | Given, When | `I choose the file "Minecraft.showsteward"` | I pick it · I import it · I add my music folder |
| `ShowSteward saves the file {string}` | Then | `ShowSteward saves the file "commands.csv"` | I export it · I make a set-up file · a backup is saved |
| `no file is made` | Then | `no file is made` | nothing is exported |
| `another program is using the file {string}` · `the file {string} was saved by a newer ShowSteward` | Given | `another program is using the file "recaps.json"`: it can't be read. A damaged one is another matter: ShowSteward puts it back from its copy | |
| `the file {string} is damaged` | Given | `the file "alerts.json" is damaged` | cut short · half-downloaded · changed by hand |
| `the {thing} {string} {can} be found` | Given, When | `the folder "My music" can't be found` | the USB drive was pulled out · my folder is gone · the drive is plugged in again |
| `my disk is full` | Given, When | `my disk is full` | |
| `I have copied {string}` | Then | `I have copied "https://ko-fi.com/kettle"` | what I copied is |
| `I add/added the file {string}` | Given, When | `I add the file "clip.mov"` | I drop it on the page · I have added the picture "…" |
| `I stop adding the file {string}` | When | `I stop adding the file "clip.mov"` | I press the X on its row |
| `I add/added these files:` | Given, When | `I add these files:` name, kind, size. Together, in this order | I add a PNG, a Photoshop file and a WAV together |
| `every file has had its turn` | When | At @screen: each file, or each one inside an animation's file, has been added | it has been added |
| `the file {string} {is} added` | Then | `the file "clip.mov" isn't added` | it is in Your files · it is there after all |
| `I have {int} files of my own` | Given, Then | `I have 2000 files of my own`. The same for animations | |
| `the file {string} waits for my stream to end` | Given, Then | | is held until my stream ends |
| `this computer {can} convert files` | Given | | the part of ShowSteward that converts files is missing |
| `I bring in the file {string}` | When | "Add", "Bring one in from a file" and that file. At @screen | I choose that file |
| `I drop the file {string} on the page` | When | At @screen | |
| `I save a {string}` | When | `I save a "set-up file"`, `I save a "support bundle"`: the file made has that name | |
| `the file {string} has none of these:` | Then | `the file "backup.json" has none of these:` words | it has neither the key nor |
| `I save my set-up to the file {string}` | When | With `, with only {string}` or `, without {string}` for its parts | I export |
| `I choose no folder` | When | I close the window that asks for one | |
| `my disk has room again` | When | | |

## What must never happen

Beside it, say what did happen, so the test knows when to look. These are in the lists above, together here because a scenario of its own often rests on one of them:

`nothing is sent to {service}` · `nothing is said in chat` · `nothing shows on stream` · `viewers hear nothing` · `viewers can't hear {string}` · `viewers don't see {string}` · `no alert plays` · `nothing changes in OBS` · `nobody's {currency} change` · `Rookwood isn't timed out` · `Rookwood isn't banned` · `nothing is saved` · `no file is made` · `I am not asked anything` · `I am told nothing`

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} is in none of ShowSteward's files` | Then | `"kat@example.com" is in none of ShowSteward's files`: the log, the backups and what I send to a friend too | isn't in any file of ShowSteward's · it is in neither file of the bundle · Kettle_Kat's name is nowhere in it |
