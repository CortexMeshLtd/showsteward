# The sentences about viewers, rewards and polls

Beside [the shared ones](../sentences.md), which come first. My own channel is `MyChannel`, so `I sign in to Twitch as "MyChannel"` is me again after another channel.

**Since the last When:** `ShowSteward isn't asked to do anything`, `no alert plays`, `nothing is said in chat`, `nothing is sent to Twitch`, `nothing shows on stream` and `nobody's Coins change` look only at what came from the story's last `When` and the `And`s under it, so what was asked, played, said or sent before that doesn't count.

**Chance:** `chance picks {string} for {string}`, after Given, says what chance will pick, one after another, and by commas: `chance picks "No armour, No sprinting" for "Forfeits"`. The second name is a wheel, `the draw` (a giveaway's), or a game: `Raffle`, `Slots` (the three reels of each spin), `Duel` (who wins) or `Heist` (everybody who gets away; the rest are caught). When the names run out, chance is real again. It is said before the press or the message, because that is when most of them are picked, and no time passes. It isn't needed where only one person can be drawn.

## The Viewers page

What ShowSteward keeps about people. The columns are the page's own (`your note`, `roles`, `first seen`, `last here`, `streams`, `watch time`, `messages`), with `streams chatted in` for who is a regular, `watch time this stream` and `messages this stream` for somebody's card, and `since then` for a ban or a time-out. Anything a table leaves out is empty, and somebody with no `last here` was here today.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `these people are on the Viewers page:` | Given | `these people are on the Viewers page:` name, and any of the columns above | Kettle_Kat is a regular with the note "…", last here 5 weeks ago |
| `only these people are on the Viewers page:` | Then | `only these people are on the Viewers page:` name, and any of the columns above | none of them are on the Viewers page |
| `nobody is on the Viewers page` | Given, Then | `nobody is on the Viewers page` | the Viewers page shows nobody from my channel |
| `{int} people are on the Viewers page` | Given | `120 people are on the Viewers page` | ShowSteward knows 120 people from my chat |
| `{who} is on the Viewers page with:` | Then | `Kettle_Kat is on the Viewers page with:` what, is | Kettle_Kat has 13 messages · Last here says "Today" for Kettle_Kat |
| `{who} is watching` | Given, When | `Rookwood is watching`: Twitch lists them in my chat, and they say nothing | |
| `{int} minutes of my stream are counted` | When | `5 minutes of my stream are counted`: never "5 minutes pass" for watch time | |
| `I write the note {string} about {who}` | When | `I write the note "Loves copper" about Kettle_Kat`. "" empties it | |
| `I give {who} the role {string}` · `I take the role {string} off {who}` | When | `I give Kettle_Kat the role "Friend"` | |
| `I delete everything about {who}` | When | `I delete everything about Kettle_Kat` | |
| `my friend …` · `a friend is watching my stream on Twitch` | By hand only | | |

## Channel rewards

A reward's table has the words of its page: `Made on` (`ShowSteward` unless it says `Twitch`), `Cost`, `Cooldown`, `At most in a stream`, `At most for each viewer`, `When redeemed`, `Animation`, `Chat message`, `Paused`. What is left out is as a new reward starts.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `on Twitch, {string} has:` | Then | `on Twitch, "Hydrate!" has:` what, is. A reward, a poll or a prediction, as Twitch has it | viewers pay 750 points for it · Twitch has the reward with all of that |
| `on Twitch, my channel rewards are:` | Then | `on Twitch, my channel rewards are:` name | is gone from Twitch · Twitch has no new reward |
| `{who}'s {string} is marked {string} on Twitch's own page` | When | `Kettle_Kat's "Hydrate!" is marked "done" on Twitch's own page` | ModMina marks it as done on Twitch |
| `Twitch doesn't tell ShowSteward` | When | `But Twitch doesn't tell ShowSteward`: about what was said just before | and Twitch says nothing |
| `I accept {who}'s {string}` · `I refund {who}'s {string}` | When | `I accept Kettle_Kat's "Hydrate!"` | |
| `Twitch refuses, as {string}` | Given, When | `Twitch refuses, as "AutoMod turned down the title"`: the next change ShowSteward asks for, such as a new reward or a poll. Reading still works, as a list is read before a reward is made | |
| `I am making the channel reward {string}` | Given | `I am making the channel reward "Hydrate!"`: its page is open with the name typed, and nothing is saved | |
| `{int} (more) channel rewards were made on Twitch` | Given | `10 more channel rewards were made on Twitch` | |
| `I have {int} more channel rewards` | Given | `I have 9 more channel rewards`: "Reward 1" on, for 500 points each | |

## Lists and boxes, at @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the list {string} goes from {string} to {string}` | Then | `the list "Viewers" goes from "Rookwood" to "SubSam"`: its first and last row | the person … is at the top |
| `the preview has:` | Then | `the preview has:` line | it shows a made-up one |

## Polls, predictions and hype trains

A poll with no table has the choices "Castle" and "Dome", is open for 2 minutes and was started here. A prediction with no table has "Yes, first try" and "No chance".

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the poll {string} is running, with:` | Given | choice, votes; or what, is, where its time or its extra votes matter: `Choices`, `Votes`, `Voting is open for`, `Points for each extra vote`. A prediction that is running or locked too: `Outcomes`, `Points`, `People`, `Viewers can predict for`, with ";" between | |
| `the poll {string} is running` | Given | `the poll "Which boss first?" is running` | a poll is running · a poll shows on stream |
| `the prediction {string} is locked` | Given | `the prediction "Will I win?" is locked`, or `… is locked, with:` outcome, points, people | a prediction is locked |
| `I start the poll {string}` · `I start the prediction {string}` | When | `I start the poll "Which boss first?"`, or `…, with:` what, is | I start another poll |
| `the poll {string} starts on Twitch's own page` | When | `the poll "Which boss first?" starts on Twitch's own page` | started on Twitch's own site |
| `I end the poll {string} on Twitch's own page` | When | `I end the poll "Which boss first?" on Twitch's own page`: before its time is up | that poll has already ended on Twitch |
| `the poll ends` | When | `the poll ends`: its time is up | |
| `the poll {string} is {string} on my dashboard` | Then | `the poll "Which boss first?" is "hidden on stream" on my dashboard`. The same for a prediction | the poll is in my dashboard, still running |
| `no poll is on my dashboard` | Then | `no poll is on my dashboard`. The same for a prediction | no poll is running · shows no last poll |
| `on stream, {string} is the winner in {string}` | Then | `on stream, "Castle" is the winner in "Poll"` | its winner shows on stream |
| `I am writing the poll {string}, with {string} and {string}` | Given | `I am writing the poll "Where next?", with "Castle" and "Dome"`: every box is right, and it isn't started. The same for a prediction | |
| `these widgets are on my overlay:` | Given | `these widgets are on my overlay:` widget | the hype train bar is on my overlay |
| `I press {string} for {string}` | When | `I press "Test in OBS" for "Poll"` | |
| `{string} is set to {string} for {string}` | Given | `"Show the winner for" is set to "30 seconds" for "Poll"`: a setting that two widgets have | |
| `the top people of the hype train are:` | When | `the top people of the hype train are:` who, for. Twitch's own progress says so, and nobody cheers or gifts just then | Kettle_Kat has cheered the most |
| `my best hype train is {string}` | Given | `my best hype train is "level 5"` | |
| `the hype train ends` | When | `the hype train ends` | the train ends |
| `the hype train alert plays with:` | Then | `the hype train alert plays with:` words | an alert says "…", "…" and "…" |
| `I bring my settings across from Firebot` · `I take out what came from Firebot` | When | | |

## Giveaways and the Coins raffle

A giveaway's table has the words of its page (`Prize`, `Entry command`, `Close entries by itself after`, `Must still be in chat at the draw`), and one that is running has these too: `Entries` (open, closed, cancelled), `Entered`, `Time left`, `Winner`, `In the draw`, `Still in chat`, `Answered`. What is left out is as a new giveaway starts, with the prize the same as its name. A giveaway needs no signing in first: say it only where it matters.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I run/ran the giveaway {string}` | Given, When | `I run the giveaway "Elden Ring key"` | I press "Run" on the Giveaway panel |
| `the giveaway {string} is open/closed/over/cancelled` | Given, Then | `the giveaway "Elden Ring key" is closed` | entries are closed · its entries stay open |
| `the giveaway {string} isn't running` | Given, Then | `the giveaway "Elden Ring key" isn't running` | no giveaway opens |
| `the giveaway {string} is running, with:` | Given. At @screen When too | `the giveaway "Elden Ring key" is running, with:` what, is | my giveaway is for followers and costs 100 Coins |
| `these people are in the giveaway:` | Given, Then | `these people are in the giveaway:` who. The newest first; `how` they came in may stand beside | the panel lists Kettle_Kat above Rookwood |
| `the giveaway lists {who} as {string}` | Then | `the giveaway lists Kettle_Kat as "not let in: doesn't follow"`, or as `"!join"` | the panel lists |
| `the draw lands` · `the draw lands on {who}` | When | `the draw lands on Kettle_Kat`: its 5 seconds pass, or the wheel's with the names on it. Who was picked is said before, with `chance picks`. A Coins raffle has no draw: its winners are picked and said as its time ends | the card lands on |
| `{who} is drawn` · `nobody is drawn` | Then | `nobody is drawn`: on stream, in chat and on my dashboard | nobody is named · somebody else is drawn |
| `{who} won the giveaway {string}` | Given, Then | `Kettle_Kat won the giveaway "Elden Ring key"` | Kettle_Kat has won |
| `the giveaway history has:` · `the giveaway history is empty` | Given, Then | `the giveaway history has:` any of Date, Prize, Entered, Winners, Run by, Who entered | History has it as cancelled |
| `chat is reminded {int} times` | Then | `chat is reminded 2 times` | chat gets a reminder after 2 minutes and after 4 |
| `pretend people are in the giveaway` | Then | | pretend entrants come in |
| `Twitch doesn't answer who is in my chat` | Given | | Twitch can't say who is in chat |
| `a Coins raffle is open` · `no Coins raffle is open` | Given, Then | `a Coins raffle is open`: as a Given I am live and "Raffle" is on, as none can open without | a raffle has just opened |
| `someone in chat is picked {int} times` | When | `someone in chat is picked 4000 times`: each pick is cancelled before the next, as one waits for the other | |
| `I clear the giveaway history` | When | at @core. At @screen, `I press "Clear history…"` and the answer | |
| `Twitch refuses to give back {who}'s points` | Given, When | `Twitch refuses to give back Rookwood's points`: theirs only. For the next change whoever it is about, `Twitch refuses, as {string}` | |
| `{who} changes the {thing} {string} in my mod view to have:` | When | what, is | |

Buttons at @core are those of a deck and the Run menu: `Close entries`, `Open again`, `Draw a winner`, `Draw again`, `Accept the winner`, `Cancel the giveaway`, `Pick someone in chat now`, `Start a Coins raffle`. These are the Giveaway panel's own, and at @core they ask for the same thing: `Send a reminder now`, `Add 5 minutes` (to the time entries stay open), `Draw another` (one more winner, beside those there are), `End with 2` (fewer winners than were asked for), `Accept all 3`, `Draw again for Rookwood` (that winner only), `Export entrants and winners` (a file) and `Try it with pretend entrants`.

`Followers, for at least 7 days` as `Who` sets both of the page's settings, as how long somebody has followed only counts where `Who` is `Followers`.

## Wheels

A wheel's table has the words of its page (`A command`, `Say it in chat`, `Take that choice off until you reset it`), and `Choices`, by commas, with "(off)" or "(2 shares)" behind one that is. A wheel with no table has "No armour" and "No sprinting". `I press "Spin Forfeits"` is the Run menu or a deck, and `Reset`, in the wheel's own menu, puts every choice back on. At @core `Undo`, straight after a delete, brings the wheel back as it was. A spin takes about 10 seconds with its result, and the next one waits for it.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} {is} in the layout on air` | Given | `"Wheel" is in the layout on air`: a widget | the layout on air has a Wheel |
| `the wheel {string} lands on {string}` | When, Then | `the wheel "Forfeits" lands on "No armour"`: as When, the time passes until it has landed; `chance picks` says on what | the next spin lands on |
| `on stream, {string} has:` | Then | `on stream, "Wheel" has:` what, is. A table with these headings needs only the rows named | the wheel on stream names Kettle_Kat |
| `the channel reward {string} spins the wheel {string} for {int} points` | Given | made in ShowSteward, waiting for my yes, unless it says otherwise | |
| `the {thing} {string} answers to {string}` | Given | `the counter "Dares taken" answers to "!dare"` | "!dare" belongs to |

A reward may be `there to redeem` or `paused` in `on Twitch, {string} is {string}`.

## Points and games

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `watching earns nothing` | Given | beside `chatting earns nothing`, where I am live and a balance must be exact | |
| `I have the currencies {string}` | Given | `I have the currencies "Coins, Gems"` | |
| `{string} is saved as {string}` | Then | `"Smallest bet" is saved as "10"`: what is kept, whatever the box says | the smallest bet stays 10 |
| `I am live, with every game on` | Given | the ready-made bets and waits | Slots is on, with bets from 10 to 1,000 |
| `no heist or duel is open` | Then | `no heist or duel is open`: no crew is being gathered, and nobody has been challenged | no duel starts · no heist starts |
| `I changed the game {string} to have:` | Given, When | `I changed the game "Raffle" to have:` what, is, with the words of its page and `Switched` | |
| `ShowSteward says {string} in chat {int} times` | Then | `ShowSteward says "Hype!" in chat 6 times`: since the story began, as with a wheel's spins | |
