# The sentences about donations, Integrations and setup

Beside [the shared ones](../sentences.md), which come first. `{service}` is any that brings money: `Ko-fi`, `Tiltify`, `DonorDrive`, `Twitch charity`, `StreamElements`, `Streamlabs`, `Patreon`, `Fourthwall`, `Buy Me a Coffee`, and `Throne`, which brings gifts and no money. Where a sentence is about `the relay`, that is ShowSteward's own.

- `{alert}` has four more here: `shop order`, `commission`, `gift to chat` and `wishlist gift`.
- `Streamlabs's`, as in `Streamlabs's recent events are:`, so that every service has the same sentence.
- `Tiltify is connected`, `DonorDrive is connected` and `Twitch charity is connected` follow the campaign "Cats in hats" unless the story names another, or says `I follow nothing on Twitch charity`. `Patreon is connected` and `Fourthwall is connected` also mean they are no longer "Coming soon". Throne is connected from its first gift on, and Buy Me a Coffee from its first message, which the story doesn't count.
- **Say `When all the alerts have played`** before the next donation: an alert still on stream makes the next one wait.
- **Late means more than a minute old.** A donation that comes sooner goes straight into the alerts queue, in the order it came. So let `2 minutes pass` between the donation and `my internet comes back` or `the relay answers again`. ShowSteward tries by itself, less often the longer it lasts: after 2 minutes away it is back within 3, and both sentences wait for that.
- What ShowSteward writes is said by `the page says`, `{string} says {string}` and `I am told`. None of it needs a sentence here.

## What people pay

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{who} pays/paid {money} on {service} for {string}` | Given, When | `Kettle_Kat pays £12.00 on Ko-fi for "3 things from my shop"`: also "a new membership", "the next month", "a commission", "5 of the gift Hoodie" | buys 2 things from my shop · starts a membership · commissions me |
| `{donor} donates/donated {money} on {service} for {int} coffees, with {string}` | Given, When | `Kettle_Kat donates £15.00 on Buy Me a Coffee for 3 coffees, with "Keep it up!"`. Any other donation there is for 1 coffee | buys me 3 coffees |
| `{donor} donates/donated {money} on {service} with the hidden note {string}` | Given, When | `Kettle_Kat donates £5.00 on Buy Me a Coffee with the hidden note "Just for you"` | writes to me privately |
| `{donor} starts/started monthly support of {money} on {service}` | Given, When | `Rookwood starts monthly support of £5.00 on Buy Me a Coffee`: each month, and without a level | |
| `{donor} pauses on {service}` | When | `Rookwood pauses on Buy Me a Coffee`: their membership. Beside `moves to` and `cancels` | |
| `{service} refunds {donor}'s {money}` | When | `Buy Me a Coffee refunds Kettle_Kat's £15.00` | I give Kettle_Kat her money back |
| `these people donate/donated on {service}:` | Given, When | `these people donate on Ko-fi:` who, amount. In that order | Kettle_Kat, Rookwood and SubSam donated in that order |
| `{int} people donate/donated {money} on {service}` | Given, When | `210 people donate £3.00 on Tiltify`: one after another | hundreds of donations |
| `{int} people have donated on {service} since` | Given | `498 people have donated on Ko-fi since`: since the last one the story told of. They are in the list as ShowSteward starts | a list that is nearly full |
| `{who} donates {money} on {service} with a message of {int} words` | When | `Kettle_Kat donates £5.00 on Ko-fi with a message of 20 words` | |
| `somebody with a name of {int} letters donates {money} on {service} with a message of {int} letters` | When | | |
| `{who} asked {service} to keep them private` | Given | `Kettle_Kat asked Ko-fi to keep them private` | a private donation · a patron who hides who they are |
| `{service} sends the last donation again` | When | `Ko-fi sends the last donation again` | sends the same donation twice |
| `{service} sends a donation of {money} from {string}` | When | `StreamElements sends a donation of £5.00 from "Anonymous"`: with exactly this name, or "" for none | somebody tips with no name |
| `{service} sends {string}` | When | `Fourthwall sends "an order for a free sample"`: something that is no payment to me | |
| `{service} doesn't try it again` | Then | `Buy Me a Coffee doesn't try it again`: the relay thanked it for what it sent last | |
| `{service} sends these with every payment:` | Given | `Ko-fi sends these with every payment:` words | an order comes with an email address |
| `{service} passes on what happens on Twitch` | Given | `Streamlabs passes on what happens on Twitch`: follows and subs as well as money | |
| `I send/sent a test of {money} from {service}` | Given, When | `I send a test of £3.00 from Ko-fi`: the test button of Ko-fi or Buy Me a Coffee | Ko-fi's first message arrives |
| `I send a test {alert} of {money} from ShowSteward` | When | `I send a test shop order of £7.00 from ShowSteward` | |

## What ShowSteward has of them

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{service}'s recent events are:` | Given, Then | `Ko-fi's recent events are:` who, amount, and any of for, message, its alert, why it was only listed. Exactly these, newest first. "a test" and "Someone" are a who; its alert is "played", "none" or "waits for the next stream" | the donation is listed · is listed as "…" · is listed once |
| `these came from {service}:` | Given | `these came from Patreon:` who, amount, for, its alert. Connects it too | |
| `{service} has {int} recent event(s)` | Then | `Ko-fi has 200 recent events` | all 210 donations are listed |
| `{who} {is} in {service}'s recent events` | Then | `Kettle_Kat isn't in Ko-fi's recent events` | is no longer listed |
| `{service}'s recent events say {string}` | Then | `Patreon's recent events say "Rookwood moved up to Gold"`: the newest line | |
| `{service} counts {int} event(s) this month` | Then | `Ko-fi counts 1 event this month` | the donation is counted |

## Gifts from my wishlist

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{donor} buys me {string} for {money} on {service}` / `{donor} buys me {string} for {money} on {service}, with {string}` | When | `Kettle_Kat buys me "Mug" for £9.00 on Throne`, with what they wrote to me | gives me a Mug |
| `{donor} buys me the surprise gift {string} for {money} on {service}` | When | `Rookwood buys me the surprise gift "Cat ears" for £15.00 on Throne`: what it is, only the viewer knows | |
| `{donor} puts {money} towards {string} on {service}` / `…, with {string}` / `…, which pays for all of it` | When | `SubSam puts £5.00 towards "Camera" on Throne`. With what they wrote, or as the payment that was still missing, on Buy Me a Coffee | chips in |
| `{string} is fully funded on {service}` / `the surprise gift {string} is fully funded on {service}` | When | `"Camera" is fully funded on Throne` | |
| `somebody with a name of {int} letters buys me an item of {int} letters on {service}` | When | | |
| `{donor} buys me {string} for {money} on {service}, and it {odd}` | When | `Kettle_Kat buys me "Mug" for £9.00 on Throne, and it doesn't say what it cost`: what Throne can leave out is a list, in steps/donations/wishlist.ts | |
| `{donor} buys me {string} for {money} on {service}, which takes {time} to send it` | When | `… on Throne, which takes 24 hours to send it` | |
| `{service}'s pictures can't be fetched` / `{service}'s pictures can be fetched again` | Given / When | `Throne's pictures can't be fetched`: their site never answers | |
| `{service}'s pictures are {pictures}` | Given | `Throne's pictures are GIFs`: also "gone", "too big", "on my own network" and the others in run/throne-site.ts | |
| `ShowSteward has asked for {int} of {service}'s pictures` | Then | `ShowSteward has asked for 1 of Throne's pictures`: in the whole story | |
| `viewers see the picture of {string}` / `viewers don't see the picture of {string}` | Then | `viewers see the picture of "Mug"`: the alert has it, from ShowSteward's own address. The second also means it was never asked for | |
| `viewers see a gift icon in place of the picture` | Then | which icon is the theme's own | |
| `the {alert} alert has the item's picture on stream` | Then | on the real overlay page, so only with `@real-overlay` | |
| `viewers don't see any of these:` | Then | words. The alert has played, and they are nowhere on it | |
| `my recap thanks {who} for {string}` / `my recap's donations come to {money}` | Then | `my recap thanks Kettle_Kat for "Mug"`: of the stream that has just ended | |
| `{string} counts donations, and is at {string}` | Given | `"Goal bar" counts donations, and is at "£0 of £100"` | |
| `{string} is nowhere on my PC` | Then | `"Cat ears" is nowhere on my PC`: it closes ShowSteward first, so it comes last | |
| `my set-up is from the version before Throne` / `my alerts have {string}, switched {switch}` | Given / Then | `my alerts have "Wishlist gift", switched on` | |

## Their alerts

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{int} alert(s) plays` | Then | `1 alert plays`: exactly that many since the last thing I did. The other side of `no alert plays` | plays once · and no other alert plays |
| `the donation alert is up for {string}` | Then | `the donation alert is up for "6 seconds longer than usual"` | |
| `{who}'s donation alert plays before at least {int} of the late ones` | Then | | |
| `viewers see {int} letters of the {string}` | Then | `viewers see 39 letters of the "name"` | |
| `I hide my overlay` | When | `I hide my overlay`: with ShowSteward's own switch | |
| `I turn off the {alert} alert` / `I turned off the {alert} alert` | When / Given | `I turn off the donation alert` | |
| `the {alert} alert plays with {string}` | Then | `the wishlist gift alert plays with "Camera is fully funded"`: one that is from nobody in particular | |
| `the {alert} alert has played with {string}` | Then | `the wishlist gift alert has played with "Camera is fully funded"`: in this story, and over by now | |
| `{who} is looking at the Mod view` | Given | `ModMina is looking at the Mod view`: as a mod I trust | |
| `{who} doesn't see {string}` | Then | `ModMina doesn't see "Just for you"`: on her Mod view, which has the donation | |
| `the last that {service}'s card tells of doesn't say {string}` | Then | `the last that Buy Me a Coffee's card tells of doesn't say "Just for you"`: what every window has of it | |
| `nothing is read aloud` | Then | in the whole story | |

## A service, its settings and its sign-in

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my {service} settings are:` | Given, Then | `my Ko-fi settings are:` setting, is. In the words of its page; a note on it that was put away is "Got it" | Ko-fi's smallest amount is £2.00 |
| `I change my {service} settings to:` | When | `I change my Ko-fi settings to:` setting, is | I switch off alerts for Ko-fi |
| `my {service} settings have {string} {switch}` | Given | `my Throne settings have "Play alerts for what Throne sends" off` | |
| `{service} can be connected in this version` | Given | `Patreon can be connected in this version`: not "Coming soon", and not connected yet | |
| `Twitch no longer lets ShowSteward {string}` | When | `Twitch no longer lets ShowSteward "Twitch charity"` | Twitch takes the permission away |
| `I start signing in to {service}` | When | `I start signing in to Tiltify`: its sign-in opens in my browser | I pressed "Sign in with Tiltify" |
| `{service}'s sign-in opens in my browser` | Then | `Patreon's sign-in opens in my browser` | |
| `I sign in to {service}` / `I sign in to {service} again` | When | `I sign in to Tiltify`: from its button to the end | I finish signing in in my browser |
| `{service} asks ShowSteward to wait {int} minutes` | When | `Tiltify asks ShowSteward to wait 2 minutes` | |
| `{service} is connecting again` | Then | `Ko-fi is connecting again` | is trying again |
| `nothing of ShowSteward's is left on {service}` | Then | `nothing of ShowSteward's is left on Patreon` | what ShowSteward set up there is removed |
| `my computer's region is {string}` | Given | `my computer's region is "Ireland"` | |

## Campaigns

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I follow {string} on {service}` | Given, When, Then | `I follow "Cats in hats" on Tiltify`: connects it too | I follow my Tiltify campaign |
| `I follow nothing on {service}` | Given, Then | `I follow nothing on Twitch charity` | no campaign is running |
| `{string} is at {string}` | Given, When, Then | `"Cats in hats" is at "£200 of £1,000"`, or "£352.50 with no goal": the campaign's total | which has £200 of £1,000 |
| `{string} starts on {service}` / `{string} ends on {service}` / `{string} is removed from {service}` | When | `"Cats in hats" ends on Tiltify` | my campaign ends on Twitch |
| `my campaigns on Tiltify are, oldest first:` | Given | campaign, is, total | |
| `I have these campaigns on Tiltify:` / `I have no campaigns on Tiltify` | Given | campaign, total, milestone | |
| `I connect DonorDrive with {string}` | When | `I connect DonorDrive with "my team's page"`: what the address is of | |
| `DonorDrive was asked more than once, and never twice within 15 seconds` | Then | | |

## The links I paste into Ko-fi, Throne and Buy Me a Coffee, and the relay

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I ask for my {service} link` | When | `I ask for my Ko-fi link` | |
| `I make a new {service} link` | When | `I make a new Throne link`: and paste it into Throne | |
| `I have no {service} link` | Then | | no link is made |
| `ShowSteward is waiting for {service}` | Then | `ShowSteward is waiting for Throne` | |
| `my Ko-fi link {is} the one I had` | Then | `my Ko-fi link isn't the one I had` | it is a different link |
| `my old {service} link no longer works` | Then | `my old Throne link no longer works` | |
| `{who} donates {money} through my old Ko-fi link` / `{donor} buys me {string} for {money} through my old {service} link` | When | | |
| `somebody sends a pretend donation of {money} to my {service} link` / `… to my old {service} link` | When | `somebody sends a pretend donation of £500.00 to my Buy Me a Coffee link`: or to Ko-fi's | |
| `somebody sends {notMine} to my {service} link` | When | `somebody sends a real gift for another Throne account to my Throne link`: also "a pretend gift that Throne didn't sign", "a real gift from Throne that is more than a day old" and the others in steps/donations/wishlist.ts | |
| `my ShowSteward is {aCopy}, and is told to try {service}` | Given | `my ShowSteward is the one I installed, and is told to try Patreon`: as somebody who builds ShowSteward can have it do | |
| `I changed the verification token on Ko-fi's website` | Given | | |
| `my password store has {string} for Ko-fi` | Given | `my password store has "another link's key" for Ko-fi`: or "nothing" | |
| `my password store {can} be read` | Given, When | `my password store can't be read` | |
| `a second copy of ShowSteward opens/opened with my Ko-fi link` / `the second copy of ShowSteward closes` | Given, When | | |
| `{int} copies of ShowSteward have a Ko-fi link for my Twitch account` / `a fourth copy asks for a Ko-fi link for my Twitch account` | Given, When | | |
| `the links of these copies work:` / `the link of the first copy no longer works` | Then | copy | |
| `the relay runs as it does online, and I have a Buy Me a Coffee link` | Given | the relay's whole program, as Cloudflare runs it, on this computer. In every other story its answers are a stand-in's | |
| `these come to the relay, in this order:` / `the relay answered, and held after each:` | When / Then | what, to / what, answer, messages | |
| `the relay isn't online yet` | Given | | |
| `the relay makes no link, because of {string}` | Given | `the relay makes no link, because of "too many links from my internet connection"` | |
| `the relay no longer accepts my Ko-fi link` | Given, When | | |
| `the relay needs a newer ShowSteward` | When | | |
| `{service} goes silent` / `{service} closes the connection` | When | `the relay goes silent`: the line stays open and nothing comes. A new line works, unless `the relay can't be reached` too | stops answering without a word |
| `the relay holds {int} messages` / `the relay holds nothing for {service}` | Then | `the relay holds 2 messages` | |
| `the relay has kept none of these:` / `nobody can read these at the relay:` | Then | words | |

## StreamElements

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I connect StreamElements with {string}` | When | `I connect StreamElements with "my Overlay Token"`: also "my JWT", "half of my JWT" | |
| `I approve tips myself on StreamElements` | Given | | |
| `{int} tip(s) is/are waiting for me on StreamElements` | Then | `1 tip is waiting for me on StreamElements` | |
| `I press {string} on {who}'s tip on StreamElements` | When | `I press "Allow" on Kettle_Kat's tip on StreamElements` | |
| `{who}'s tip waits for me on StreamElements` | When | | |
| `StreamElements moves ShowSteward to another server` | When | | |

## Members, patrons and gifts

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{who} joins/joined {string} on {service} for {money}` | Given, When | `Rookwood joins "Gold" on Patreon for £10.00`. As Given it connects the service too | becomes a paid patron |
| `{who} moves to {string} on {service}` / `{who} cancels on {service}` | When | `Rookwood moves to "Silver" on Patreon` | |
| `{who}'s time on {service} runs out` / `{who}'s payment fails on {service}` | When | `SubSam's payment fails on Patreon` | |
| `I link {who} to {who} on {service}` | When | `I link Kettle_Kat to Rookwood on Patreon`: a viewer, then who pays | |
| `{who} is linked only to {who} on {service}` / `{who} is linked to nobody on {service}` | Then | | |
| `I have {int} role called {string}` | Then | `I have 1 role called "Patron"` | |
| `ShowSteward has forgotten who my members are on {service}` | Then | what they paid is still among my donations | |
| `a draw for {int} {string} starts on Fourthwall` / `{who} and {who} win the draw for {string} on Fourthwall` / `nobody wins the draw for {string} on Fourthwall` | When | `a draw for 5 "Hoodie" starts on Fourthwall` | |
| `{service} stopped sending, because the relay couldn't be reached` / `{service} had stopped sending, and was told to send again` | Given, When | | |
| `{service} didn't send it` | Given | `Fourthwall didn't send it`: the payment said just before | |

## Goals and counters

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{int} pretend viewer(s) follow/follows me` | When | `2 pretend viewers follow me`: in a rehearsal | |
| `on stream, {string} has no bar to fill` | Then | `on stream, "Goal bar" has no bar to fill` | |

## Pages

### At @screen

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the list {string} starts with:` | Then | `the list "Available" starts with:` service, says | |
| `I can't press {string} on any of these:` | Then | service. Shared: any list of things that can have the button | |
| `{string} is folded into one row` | Then | `"Ko-fi donations are delayed" is folded into one row` | |
| `my {string} is connected as a deck` | Given | `my "Stream Deck" is connected as a deck` | |
| `{string} shows dots in place of the words` | Then | | |
| `I make a new goal bar in the layout {string}` | When | its settings are open afterwards | |
| `nothing on the Integrations page is connected` / `only {service} is connected on the Integrations page` | Given | | |

## Music folders and Plex

### At any level

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I finish {string} in setup with only these ticked:` | When | `I finish "Connect Plex" in setup with only these ticked:` choice. As far as Continue | I tick only "Music" and continue |
| `I choose the Plex server {string} in setup` / `I remove the Plex server {string}` | When | | |
| `only {string} of my Plex server {string} is in use` | Given | | |
| `the next code from Plex is {string}` / `the code from Plex runs out` | Given, When | | |
| `nothing is deleted from Plex` / `I am still signed in to Plex` | Then | | |
| `ShowSteward has read {int} of the {int} files in the folder {string}` | Given | | |
| `my library has {int} songs in folders of my own` / `my library has {int} songs from {string}` | Given | | |
| `the song {string} is in my folder {string}` | Given | `the song "Tidewater" is in my folder "My music"` | |
| `I have these folders:` | Given | `I have these folders:` name, has: `3 songs from 2 albums and 2 artists`, `an AIFF file and a WMA file` or `nothing`. ShowSteward doesn't have them yet | |
| `the folder {string} is as I left it` / `every file in the folder {string} is as it was` | Then | ShowSteward still has it, with all that was in it / the files themselves | the folder on my PC is as I left it |
