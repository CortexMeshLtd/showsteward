# The sentences about chat

Beside [the shared ones](../sentences.md), which come first. Some words of this part:

- `{who}` is also mossy_owl and alexplays (the made-up viewers of "Chat lines" under Test) and CosyBuilder (a third channel). Who somebody is on Twitch is in their name: ModMina is a moderator, VipVera a VIP, SubSam a subscriber.
- A word nobody wants to read is said in square brackets: `Kettle_Kat says "[a slur]" in chat`.
- The filters are switches: `"Links" is on`, `"Swearing" is on`, `"Capitals" is on`, `"Emote spam" is on`. Several together are `my settings are:`.
- The chat box is `"Send a message"`: `I type "hello" in "Send a message"`, then `I press the key "Enter"`. At @core it is `I say "hello" in chat`.
- `I press "Timeout 1m" on Kettle_Kat's message` is also said at @core: what the choice does, not the menu. It is always about their newest message.
- What Twitch is asked, and which account it comes from, is `Twitch is sent:`, with `Message`, `From`, `Reply to`, `Time out`, `For`, `Why`.

## What is in my chat

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my chat ends with:` | Then | `my chat ends with:` who, says, marked. The newest lines, newest last, with nothing between them; a line of ShowSteward's own has no who. Marks: `removed` (taken away by a moderator, crossed out on the page), `held`, `allowed by me`, `denied by me`, `first message`, `you`, `ShowSteward`, `sub`, `vip`, `mod`, `link allowed by ModMina`, `deleted: a link`, `not deleted: a link`, `from OtherStreamer`, `beneath: hello again` (words under the line), `grey`, and at @screen how it looks: `dimmed`, `dimmed on amber`, `quiet grey`, `highlighted` | the Chat panel shows "…" from · it is marked as removed · a grey line stands in its place |
| `my chat has the line {string}` | Then | `my chat has the line "You turned on shield mode."` | a grey line in chat says "…" |
| `my chat has the pictures:` | Then | `my chat has the pictures:` message, picture | chat shows Twitch's picture of |
| `above my chat, {string} has:` | Then | `above my chat, "Shield mode" has:` what, is. The bars: `Shield mode`, `Shared chat`, `Pinned message`, `On stream` | a red bar says I turned it on · a blue bar names |
| `above my chat, {string} {is} showing` | Then | `above my chat, "Pinned message" isn't showing` | the bar goes · the bar is back |
| `the Chat panel has the chips:` | Given, Then | `the Chat panel has the chips:` chip | |
| `the Chat panel is made {string}` | When | `the Chat panel is made "a little narrow"` | there is little room for the button |

## What people do in chat and on Twitch

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{int} messages are/were said in chat` | Given, When | `250 messages were said in chat` | |
| `{who} chooses {string} on Twitch` | When | `ModMina chooses "Clear chat" on Twitch` | clears chat on Twitch |
| `{who} chooses {string} for {who} on Twitch` | When | `ModMina chooses "Timeout 1h" for Kettle_Kat on Twitch`: `Delete message`, `Ban`, `Pin`, `Allow`, `Deny` | deletes it on Twitch · bans them · allows it |
| `{who} turns/turned {switch} {string} on Twitch` | Given, When | `ModMina turns on "Shield mode" on Twitch` | |
| `{who} is called {string} on Twitch` | Given | `Kettle_Kat is called "Damn_Dave" on Twitch` | a viewer with a swear word in their name |
| `I share chat with {who}` | Given | `I share chat with OtherStreamer` | |
| `{who} joins my shared chat`, `my shared chat ends` | When | `OtherStreamer joins my shared chat` | shared chat starts |
| `AutoMod holds/held {string} from {who}` | Given, When | `AutoMod holds "that boss is evil" from Kettle_Kat`, and `…, because of "Bullying"` | |
| `Twitch does as it is asked, but doesn't answer` | Given | the message may be there, and ShowSteward can't know | takes it but never answers |
| `Twitch has no account called {string}` | Given | `Twitch has no account called "Kettel_Kat"` | their account has gone |
| `Twitch is sent {string} {int} time(s)` | Then | `Twitch is sent "Time out" 1 time`: since the last When | asked once only |
| `Twitch isn't sent {string}` | Then | `Twitch isn't sent "Time out"` | |
| `I press {string} on {who}'s message, with {string}` | When | `I press "Ban" on Kettle_Kat's message, with "Spam"` | with a reason |
| `I open the menu of {who}'s message` | When | `I open the menu of Kettle_Kat's message` | |

## Which account ShowSteward talks from

My own account is called by its name, `comedymonkey`, beside the bot's, `comedybot`: `I am signed in to Twitch as "comedymonkey"`.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I connect/connected my bot account {string}` | Given, When | `I connected my bot account "comedybot"` | a bot account is connected |
| `my bot account can't chat, as {string}` | Given, When | `my bot account can't chat, as "its Twitch sign-in has ended"`: until that is put right | |
| `my bot account can't send {int} message, as {string}` | Given | `my bot account can't send 1 message, as "it sent too much too fast"`: the next one would go | |

## The filters

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{int} caught messages are waiting to be deleted` | Given | `200 caught messages are waiting to be deleted`: besides those Twitch is being asked about | |
| `these messages are/were caught:` | Given, When | `these messages were caught:` who, says, done | a chat filter deleted "…" from |
| `these messages are/were caught within {time}:` | Given, When | `these messages were caught within 1 minute:` for, how many, from how many people | |
| `{int} links are/were posted within {time}` | Given, When | `209 links are posted within 1 second` | bots flood my chat |
| `{who} has been caught {int} time(s) this stream` | Given | `Kettle_Kat has been caught 30 times this stream` | |
| `{int} message(s) has/have been caught this stream` | Then | `1 message has been caught this stream` | This stream still has nothing caught |
| `{int} of the messages are left in Twitch chat` | Then | `9 of the messages are left in Twitch chat` | |
| `no message is deleted` | Then | beside one that is | |
| `{who} is timed out for {time}` | Given, Then | `Kettle_Kat is timed out for 10 minutes` | |
| `{string} has {string}` | Given, Then | `"Never catch" has "damn"` | is on the list |
| `these words are blocked on Twitch:` | Given, Then | `these words are blocked on Twitch:` word, added by. Exactly these | |
| `the word {string} {is} blocked on Twitch` | Given, Then | `the word "spoiler" is blocked on Twitch` | is on Twitch's blocked words |
| `I block/unblock the word {string}` | When | `I block the word "spoiler"` | |
| `AutoMod is at {string} on Twitch` | Given, When, Then | `AutoMod is at "level 3" on Twitch` | |

## A message on stream or pinned

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `on Twitch, the pinned message is {string}` | Then | `on Twitch, the pinned message is ""`: nothing is pinned | |
| `I test/tested the {thing} {string}, with {string}` | Given, When | `I test the rule "Quote me", with "the bridge is finally done"` | |
| `the source {string} is taken out of the scene {string}` | When | `the source "ShowSteward Overlay: Main" is taken out of the scene "Gameplay"` | |
