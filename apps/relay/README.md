# The relay

Ko-fi, Patreon, Fourthwall, Throne and Buy Me a Coffee can only send donations and gifts to an address on the internet, the sign-ins of Tiltify, Streamlabs, Patreon and Fourthwall need a secret that cannot be inside an app anyone can open, and viewers need somewhere to look up a streamer's sounds while ShowSteward is closed. This small program does those three jobs, and carries the mod view, and nothing else. It is a Cloudflare Worker at `https://relay.showsteward.com`. **It has been online since 2026-12-26 for the sounds page and the mod view, and takes donations from 2026-12-27.**

It is not part of the desktop app: nothing here, and none of Cloudflare's tools, goes into a ShowSteward release. Without it, everything in ShowSteward works except Ko-fi, Tiltify, Streamlabs, Patreon, Fourthwall, Throne, Buy Me a Coffee, the list page of sounds and the mod view. What it is ready for is turned on in `RELAY_ONLINE` (`packages/protocol/src/relay.ts`): `soundsPage` and `modView` are on from 0.0.23, and `donations` from 0.0.28. While a use is off, its screens say it works once the relay is online, and it can't be started. Each service also has its own switch, `SERVICE_READY` in `packages/protocol/src/donation-services.ts`: one that is not ready shows "Coming soon" in the app whether the relay is online or not.

The addresses, messages and limits are in [`packages/protocol/src/relay.ts`](../../packages/protocol/src/relay.ts). Why there is a relay: decision records 8, 51, 65, 110 and 111.

## What it does

- **Ko-fi.** Each copy of ShowSteward gets an install with two keys. The write key is in the link the streamer pastes into Ko-fi, and can only send messages in. The read key stays in the app, and collects them. The relay holds a message until the app says it has handled it, locked so that only that app can read it.
- **Patreon and Fourthwall.** The same as Ko-fi, with an install for each service. Their links end in the service's name (`/k/<install>.<write key>/patreon`), and both services sign what they send, so the relay checks the signature before it reads or stores anything. The app gives the relay the webhook's key with `PUT /v1/webhook-key`.
- **Throne**. Gifts from a wishlist. The streamer pastes the link into Throne, as into Ko-fi, and it ends in `/throne`. Throne signs every message with one key of its own, whose public half is in `src/signatures.ts`, so there is no webhook key to give. That says Throne sent it, not for whom, so a link belongs to the Throne account of the first gift that is taken: gifts for any other are refused and counted, and the app tells the streamer. "Make a new link" forgets it. A message signed more than 24 hours before or after the relay's own time is refused.
- **Buy Me a Coffee**. The streamer pastes the link into a webhook there, and it ends in `/bmac`. It can sign what it sends, with a secret the relay would have to be able to read, so ShowSteward doesn't ask for it: whoever has the link is believed, and "Make a new link" stops them. It stops sending to an address that fails too often, so everything that comes to the right link is answered `200`.
- **Tiltify, Patreon and Fourthwall sign-ins.** It sends the browser to Tiltify's sign-in page (or Patreon's, or Fourthwall's) and back to ShowSteward on the same computer (`127.0.0.1`, never anywhere else), and adds the secret when ShowSteward asks for or renews a key.
- **The list page of sounds**. `#sounds` in chat answers with `showsteward.com/sounds/<channel>`, a read-only page of the sounds anyone in chat can play. See the section below.
- **Streamlabs**. The same as Tiltify, asking Streamlabs only for `socket.token`. After the sign-in ShowSteward listens to Streamlabs' own socket: no donation passes through the relay.
- **The mod view**. Mods the streamer chooses help run the stream from `showsteward.com/mods/<channel>`. The relay checks who each mod is with Twitch and carries sealed messages between their page and the streamer's ShowSteward, which it can't read. See the section below.

## What it keeps, and for how long

| What | How long |
|---|---|
| SHA-256 hashes of the two keys, never the keys | Until the install is removed |
| The public half of a key pair the app made. The private half never leaves the app | Until the install is removed |
| A salted hash of the streamer's own verification token from Ko-fi, once the app has said which is the right one | Until the link is changed or the install is removed |
| When the app last collected, how many messages were dropped unread or turned away, and the day a message last came with the number before that day's first | Until the install is removed |
| From a Ko-fi message, only the fields in `KOFI_KEPT`: name, message, amount, currency, kind, tier, number of items, ids, time, and Ko-fi's verification token. All of it sealed with the app's public key | Until the app has handled it, or 72 hours. At most 200 |
| The Twitch user id of the account an install was made for. The Twitch sign-in that shows it is passed to Twitch and forgotten | Until the install is removed |
| Which service a Patreon, Fourthwall, Throne or Buy Me a Coffee install is for | Until the install is removed |
| The key Patreon or Fourthwall signs the install's webhook with, as the app gave it. A signature can't be checked with a hash of the key. Someone with this key and the link could send pretend messages to this one install, and nothing more | Until the app gives a new one, or the install is removed |
| From a Patreon message, only the fields in `patreonMessageSchema`: the event, the member's and campaign's ids, name, status, amounts in cents, how often they pay, the last and next charge, free trial, gifted, and the tiers' ids, titles and amounts. Sealed as Ko-fi's are | Until the app has handled it, or 72 hours. At most 200 |
| From a Fourthwall message, only the fields in `fourthwallMessageSchema`: its id, kind, time, test mode, name, message, amount, status, number of items, what was given, the member's id and tier, a draw's length and its winners' names. Sealed as Ko-fi's are | Until the app has handled it, or 72 hours. At most 200 |
| From a Throne message, only the fields in `throneMessageSchema`: its id, kind, name, message, whether it is a surprise, the item's name and the address of its picture, the amount and currency. Of a surprise the item's name, picture and price are dropped first. Sealed as Ko-fi's are | Until the app has handled it, or 72 hours. At most 200 |
| From a Buy Me a Coffee message, only the fields in `bmacMessageSchema`: its kind, number and time, whether it is a test, name, note and whether that is hidden, the amount and currency, how many coffees or things, the wishlist item's name and whether it is paid for, the member's level, and whether they pay by the month or the year. Sealed as Ko-fi's are | Until the app has handled it, or 72 hours. At most 200 |
| A salted hash of the id of the streamer's Throne account, from the first gift that is taken | Until the link is changed or the install is removed |
| Beside each sealed message: its number, when it arrived, and salted hashes of who sent it and of its id | As long as the message |
| Anything from Tiltify or Streamlabs, or from the Patreon or Fourthwall sign-ins | Not kept |
| For a list page of sounds: the channel's Twitch login and name as Twitch shows it, the address of its picture on Twitch's picture server, each listed sound's name and whether it is a video, the time ShowSteward made the list, the time the relay got it, a SHA-256 hash of the page's key, and the Twitch user id the page was claimed for and when. Nothing about viewers or plays. The Twitch sign-in used to claim the page is passed to Twitch and forgotten | Until ShowSteward replaces it or takes it down, or 90 days after it was last sent |
| For each Twitch account with an install, under its user id: the ids of its installs and which service each is for, and how many installs it made and messages they stored that day | The installs until each is removed. The day's counts until midnight UTC, or until the next day something comes |
| For the mod view, for each channel that has it on: the channel's Twitch login, user id and name as Twitch shows it, the public half of a key pair the streamer's ShowSteward made, a SHA-256 hash of the key the relay gave it and when, whether the stream is live, and when ShowSteward was last connected. The Twitch sign-in used to claim it is passed to Twitch and forgotten | Until the streamer switches the mod view off, or 90 days after ShowSteward was last connected |
| For each mod the streamer chose: their Twitch user id, login and name, their level (Helper, Trusted or Custom), and how many changes they left there that day. Kept with the channel. Nothing about what they may tick | Until they are no longer chosen, or the mod view is off |
| For each device a chosen mod opened that channel with: its public key and kind (phone, computer or ShowSteward), at most 5 for each mod | Until they are no longer chosen, or 90 days after it was last used there |
| When a mod's access was taken away, and whether by the streamer or because Twitch no longer lists them as a mod (so their page can say so) | 30 days, or until they are chosen again |
| For each mod a channel chose, whether or not they ever signed in: the logins of the channels that chose them, under their Twitch user id, so their own list can have them. No name | Until no channel chooses them |
| For each mod who signs in: SHA-256 hashes of their session keys, each with the public key and kind (phone, computer or ShowSteward) of the device it was made on and the channels it is open in, at most 5. Their Twitch user id, login and display name, as Twitch gave them and never as a channel did. A SHA-256 hash of each ID token's nonce, so a sign-in can't be used twice. Never the ID token or an access token | Session keys 12 hours, or until signed out. Nonces until the ID token would have ended. The rest while the mod is chosen somewhere or signed in |
| For a streamer whose own ShowSteward asks which channels they mod for | Nothing, if no channel chose them. The ticket it asks with is signed, not stored |
| The key the relay signs those tickets with: 32 random bytes it made itself, which are never sent out | For good |
| For a list page, a channel's mod view and a mod: how many of each kind of thing were stored that day (`src/budget.ts`), so that nobody can use up the free day. Beside a channel's, its login | Until midnight UTC, also when the page or the mod view is switched off before then |
| Held changes a mod made while ShowSteward was closed: each sealed for the streamer's ShowSteward and, beside it, sealed for the mod's own device, with when it arrived and who sent it. At most 50 for each mod in each channel | Until ShowSteward has handled it, or 7 days |
| What happened to each held change (made, not made, or not made in time), with its line sealed for the mod's device | 7 days, at most 50 for each mod |
| A copy of what each mod may prepare, sealed by the streamer's ShowSteward for each of their devices | Until replaced, until the mod is no longer chosen, or 90 days |
| What mods and the streamer say to each other through the mod view: chat, actions and answers | Not kept: passed on at once, sealed, or dropped when the other end is not connected |

The email address, postal address, telephone number and Discord account in a Ko-fi message are dropped before the message is sealed. From Patreon, everything outside the member's listed fields is dropped: the email, the creator's note, the postal address and the user resource. From Fourthwall, the email, the marketing choice, the postal addresses, telephone numbers, tracking data and metadata of an order, and a draw winner's email and link to claim the gift are dropped. From Throne, the streamer's own name there and anything not in the list above are dropped. From Buy Me a Coffee, the email, the postal address, answers to a shop's or commission's questions, attachments, what a member says as they leave, and the payment's and supporter's numbers are dropped. Fourthwall's thank-yous, order updates and any kind not in `FOURTHWALL_TYPES`, `THRONE_TYPES` or `BMAC_TYPES` are not stored at all. An install nobody collects from for 90 days is deleted, and "Disconnect" in ShowSteward deletes it at once.

**Cloudflare's own copies.** Whoever holds the Cloudflare account can put an object's storage back to any moment of the past 30 days, and that cannot be switched off. This is why messages are sealed: a copy brought back can be read only by the streamer's own app. How it is done is at the top of [`relay.ts`](../../packages/protocol/src/relay.ts), under "Sealed messages".

**When it is full.** At 200 messages, the oldest one from the sender with the most goes, so somebody who floods a link pushes out their own. Once the app has said which sender is the real one, messages from any other are not stored at all, only counted. The app says it once for each link: the relay takes it only while it knows none, and a new link ("Make a new link") asks again.

**Logs.** None. Cloudflare's invocation logs record the whole address of each request, and the address Ko-fi sends to holds the write key, so `wrangler.jsonc` turns off every log and trace, and lint refuses `console` here. Two things to know:

- `wrangler tail`, and "Live" in Cloudflare's dashboard, show whole addresses while they are open. Do not use them on the real relay.
- Cloudflare itself carries the traffic, and its own statistics for the domain can list the addresses asked for. Someone with a link can only send pretend donations. Until the first real message has come, ShowSteward can't tell those apart; after that it ignores any without the streamer's own verification token. A Patreon or Fourthwall link is no use without the webhook's key too. Someone with a Throne link could only have real gifts for a Throne account of their own sent to it, and once the streamer's first gift has come those are refused. Someone with a Buy Me a Coffee link can send pretend payments until the streamer makes a new link.

## How it answers

| | |
|---|---|
| A message stored, one that is held already, or one turned away because it is not from the real sender | `200` |
| A wrong or old link, or any unknown address | `404`, always the same one |
| Right link, not a Ko-fi message | `400`; over 64 KB `413` |
| A Patreon or Fourthwall message with no signature, or a wrong one, or before the app has given the webhook's key | `401`, "That message is not signed by the service." Not stored; counted as turned away |
| A Throne message that Throne didn't sign, or signed more than 24 hours from now | `401`, the same words. Not stored, and not counted: it says nothing about the streamer's account |
| A gift for another Throne account than the link's | `200`, as for one that is taken. Not stored; counted as turned away |
| A signed Fourthwall or Throne message of a kind ShowSteward does not use | `200`, not stored |
| Anything else to the right Buy Me a Coffee link: another kind, a payment without an amount, something that isn't its message | `200`, not stored |
| A Ko-fi link with `/patreon`, `/fourthwall`, `/throne` or `/bmac` on the end, or the other way round | `404`, the same one |
| `PUT /v1/webhook-key` | `204`; `400` for a body that is not `{ "secret" }` or an install for Ko-fi or Buy Me a Coffee, whose messages aren't checked, or for Throne, which has one key for everybody |
| A wrong read key, on every address that takes one, the WebSocket included | `401`, before the WebSocket opens |
| `POST /v1/installs` without `Authorization: Twitch`, or with a sign-in Twitch doesn't know or that isn't ShowSteward's | `401`, `403`. `502` Twitch could not be asked, `503` not set up (no `TWITCH_CLIENT_ID`), `429` ten made for that account today |
| A new install without a public key that works | `400` |
| Too many requests | `429` with `Retry-After`, a minute, or an hour for one of the day's counts. The numbers are in [Limits](#limits) |
| Anything over http | A page is sent on to https (`301`). Anything else is refused (`403`): what it carried has been on the internet in the open. Every https answer has `Strict-Transport-Security`, a year |
| Storage refused, most likely the daily free limit | `503` |
| `PUT /v1/sounds` | `204` with the page's key, `201` and `{ "key" }` for a claim. `400` not a list, `413` over 64 KB (both before any key is looked at), `401` no key, a wrong one, or one over 30 days old, `403` a Twitch sign-in that is not ShowSteward's or not for that channel, `502` Twitch could not be asked, `503` claims not set up (no `TWITCH_CLIENT_ID`) |
| `DELETE /v1/sounds` | `204`, also when there was nothing to delete with a Twitch sign-in. `401` and `403` as for `PUT` |
| `GET /sounds/<channel>` | The page, `200`. No list for that channel, never one, taken down, or an address that cannot be a channel: one `404` page, the same for each, "This list isn't available right now". Too many from one address: a `429` page that looks the same, "Too many lists were opened from here", never kept by the browser |
| `PUT /v1/mods/link` | `200` with the channel key, `201` for a claim, both with `{ "notYet" }`, the chosen mods there was no room for today, and a claim with `"key"`. `400` not a link, `413` over 128 KB (both before any key is looked at), `401` no key, a wrong one, or one over 30 days old, `403` a Twitch sign-in that is not ShowSteward's or not for that channel, `502` Twitch could not be asked, `503` not set up (no `TWITCH_CLIENT_ID`) |
| `DELETE /v1/mods/link` | `204`, also when there was nothing to delete with a Twitch sign-in. `401` and `403` as for `PUT` |
| `GET /v1/mods/app` | The streamer's ShowSteward's WebSocket. `401` before it opens for a wrong channel key, `426` without a WebSocket |
| `POST /v1/mods/sessions` | `201` and the session. `400` not a sign-in, `401` an ID token or Twitch sign-in that is refused (wrong signature, audience, issuer or nonce, ended, or used before), `413` over 6 KB, `502` Twitch's keys could not be read |
| `DELETE /v1/mods/sessions`, `GET /v1/mods/channels` | `204`, or `200` and the list, 40 channels a page (`next`: ask again with `?after=` that login; a sign-in has the first page and `channelsNext`), as the Cloudflare free plan allows 50 calls a request. `400` for an `after` that is not a login. `401` for a wrong or ended session key, on these and every address that takes one |
| Anything donations use (`/k/`, `/v1/installs`, `/v1/links`, `/v1/events`, `/v1/webhook-key`, `/oauth/`) while `DONATIONS` is not `"on"` | `503`, "This relay does not take donations yet.", whatever was sent. No object is woken and nothing is stored |
| `POST /v1/mods/tickets` | With `Authorization: Twitch`, ShowSteward's own sign-in: `201` and `{ "ticket", "until" }`, a ticket that lists that account's channels and does nothing else, for 7 days. Nothing is stored for it. `403` a Twitch sign-in that is not ShowSteward's, `502` Twitch could not be asked |
| `GET /v1/mods/channels` with `Authorization: Ticket <ticket>` | `200` and the channels that chose that account (ShowSteward asks at start and hourly). `401` a ticket that has ended, or that this relay didn't sign as it is. A Twitch sign-in is not taken here |
| `GET /v1/mods/copy`, `GET /v1/mods/held` | `200`, or `404` when there is none, or the mod is not chosen there, or the mod view is off: the same answer for each |
| `POST /v1/mods/held` | `201`, also for one sent again. `409` at 50 waiting, or an id that is somebody else's. `413` too large. `404` as for `GET` |
| `DELETE /v1/mods/held/<id>` | `204`, or `404` |
| `GET /v1/mods/live?channel=` | The page's WebSocket, with the session and the device's public key as subprotocols, never in the address. `400` without both. The relay's first message is the hello; closes are below |
| `GET /mods`, `/mods/<channel>`, `/mods/<channel>/<area>` | The page, `200`, the same page for every channel whatever the relay holds. An address that can't be a channel or an area: `404` |
| `/oauth/tiltify/token` | Tiltify's own status and answer. From the relay itself: `{ "error", "message" }` with `bad_request` (400), `tiltify_not_set_up` (503), `tiltify_unreachable` or `tiltify_bad_answer` (502) |
| `/oauth/streamlabs/token` | Streamlabs' own status and answer. From the relay itself: `bad_request` (400), `streamlabs_not_set_up` (503), `streamlabs_unreachable` or `streamlabs_bad_answer` (502) |
| `/oauth/patreon/token`, `/oauth/fourthwall/token` | The same, with `patreon_` or `fourthwall_` in place of `tiltify_` |

A connection is closed with `4002` when the same install connects again, `4003` when the install is removed, and `4008` when it says more than ShowSteward ever does (`RELAY_CLOSE`). `4001` is not used: a wrong read key never gets a connection.

## Limits

**A request refused here still counts as a request to the Worker, so these limits save objects and rows, and Cloudflare's rule is what saves requests:** what it blocks never reaches the Worker. That rule is under [What is set in Cloudflare](#what-is-set-in-cloudflare). It lets one address send 20 in 10 seconds, so the 600 a minute here is only met without it.

For one internet address (one `/64` for IPv6), each minute:

| What | Limit | Binding in `wrangler.jsonc` |
|---|---|---|
| Requests of any kind | 600 | `ADDRESS_LIMIT` |
| Reading a list of sounds, on every hostname, names nobody has and names nobody can have included. Counted before the channel's object is woken | 20 | `SOUNDS_READ_LIMIT` |
| Sending or removing a list of sounds with its key. ShowSteward keeps itself to 9 in any minute (four at once, then one every 12 seconds) and sends the newest list once when it has to wait | 10 | `SOUNDS_SEND_LIMIT` |
| New installs. Each asks Twitch whose it is, and is not counted with the sign-ins below | 5 | `REGISTER_LIMIT` |
| Messages to one link | 120 | `WEBHOOK_LIMIT` |
| Everything that asks Twitch, Tiltify or Streamlabs, together: their sign-ins and renewals, claims of a list page or the mod view, tickets that list a mod's channels, and mods' sign-ins | 20 | `SIGN_IN_LIMIT` |
| "Make a new link", and a webhook's key, each counted apart | 20 | `SIGN_IN_LIMIT` |
| Patreon and Fourthwall sign-ins and renewals, together (Fourthwall's keys last minutes, so the app renews often) | 120 | `TOKEN_LIMIT` |

They use Cloudflare's rate limiting binding rather than an object of our own, because it stores nothing and does not use up the daily allowance of object requests. It counts in each Cloudflare location on its own and is approximate, which is enough to keep a flood out of the objects.

**Each connection has a budget of messages** (`src/budget.ts`). It is kept with the connection, so it is still right after the object has slept, and costs no rows. Over it, the connection is closed with `4008`. None can be met by an honest app or page:

| Connection | Budget | Why that is enough |
|---|---|---|
| ShowSteward collecting donations | 40, and 3 more for each event it is sent. It does not grow with time | It sends one "handled up to here" for each event and says who the sender is once for each link; "ping" is answered without being counted |
| A mod's page | 120 to begin with, one more each second, up to 300 | It sends only when somebody presses something or stops typing. Watching sends nothing |
| ShowSteward carrying the mod view | 600 and 5 for each device to begin with. 2 more each second and 6 for each page that is in, up to 120 | It sends each page what is new once a second at most: chat in one message and up to three screens. At start and at close it sends a copy for each device |

**In one day (UTC)**, whatever the address:

| Who | What the relay stores or does for them at most |
|---|---|
| One Twitch account's installs, all together | 2,000 messages, handed out in blocks of 50, and 10 installs made. It keeps 3 for each service: one more, and the oldest is removed |
| One install | 50 new links, webhook keys and notes of messages turned away, together |
| One list page | 1,000 lists, 50 claims |
| One channel's mod view | 600 mods chosen, one taken off and put back counted again (the rest are taken the next day), 2,000 changes of names, levels and live or not, 1,500 copies, 50 claims, 150 held changes from each mod, 1,000,000 messages from ShowSteward. 500 notes of access taken away, whatever the day |
| One person as a mod | 60 sign-ins, 500 pages of their list of channels |

What that is of the free day of 100,000 requests and 100,000 rows written:

| | Requests | Rows |
|---|---|---|
| One internet address, signed in to nothing | All of them, but only by staying just under Cloudflare's rule for under 6 hours (300 a minute, 432,000 a day) | None. An install is made only for a Twitch account (below), and a link that isn't one writes nothing. Reading lists, guessing names, wrong keys and forged tickets write none |
| One Twitch account's donations | The same as any address, and one object request for each block of 50 messages | About 11,000, if it sends itself all 2,000 messages and uses up every count above. Making more installs, or removing them and starting again, gets it no more. So it takes nine Twitch accounts to use up a day |
| One Twitch account, as a streamer | The same as any address, and at most 50,000 object requests for the messages of its mod view | About 20,000: 2,100 for the list page and up to about 18,000 for the mod view, if every count above is used up |
| One Twitch account, as a mod | The same as any address. A page that never stops sending comes to about 4,300 object requests a day, and a person has at most 5 devices | About 1,200 for sign-ins and lists, and about 1,000 for held changes in each channel that chose them |
| One Twitch account that only asks who chose it | The same as any address. Each answer costs an object request, and one more for each channel that chose them | None if no channel chose them; otherwise one for each time it asks, 500 at most. ShowSteward asks about 25 times a day |

## The list page of sounds

ShowSteward sends the list with `PUT /v1/sounds` whenever a sound is added, renamed, switched, priced or deleted, and each time it starts with the page on; switching the page off sends `DELETE /v1/sounds`. The body is `soundsPageListSchema` in [`packages/protocol/src/relay.ts`](../../packages/protocol/src/relay.ts), which the relay reads it with: the channel, its name as shown, its picture's address on Twitch's picture server (only `static-cdn.jtvnw.net/jtv_user_pictures/` or `/user-default-pictures-uv/`, from Twitch's Get Users; left out by older copies), whether Sounds is on, and each sound's name, whether it is a video and its wait. There is one copy per channel, in an object of its own named after the channel, and each new list replaces it. Core's side is `packages/core/src/sounds/page-client.ts`.

**Whose page it is.** The page is under a Twitch channel's name on ShowSteward's own address, so the relay makes sure it is that channel's streamer who puts it up. The relay knows nothing of the Ko-fi installs here, and an install key would only prove "some copy of ShowSteward", so it asks Twitch:

1. The first time, ShowSteward sends the streamer's Twitch access token: `Authorization: Twitch <token>`. The relay asks Twitch (`GET https://id.twitch.tv/oauth2/validate`) whose it is, and takes it only when Twitch says it was made by ShowSteward's own client (`TWITCH_CLIENT_ID` in `wrangler.jsonc`) for the channel in the list. The token is not kept or logged.
2. The relay answers with a key of the page's own and keeps only its hash. From then on ShowSteward sends that key alone: `Authorization: Bearer <channel>.<key>`. It works for 30 days, and then ShowSteward claims the page again: Twitch gives a name somebody let go to somebody else after a while. The relay keeps the Twitch user id with the page, and a claim by another account starts afresh.
3. A new claim with a token for the same channel replaces the key. So nobody who claims a channel's name first can keep it from its streamer, and a lost key is put right by the next claim. Two copies of ShowSteward signed in to the same channel take turns, each claiming the page back when its key stops working; the page shows the last list sent.
4. `DELETE` with a Twitch token takes down the page of the channel Twitch says the token is for, and no other.

What this costs: the streamer's Twitch access token passes through the relay when a page is claimed, about once a month. A token from the mod view's page is refused, though it has the same client ID: the page asks for `openid` and ShowSteward never does, which Twitch's answer shows. It is sent only over HTTPS to this fixed address, never kept, and nothing here logs. The privacy page says so (site/privacy, "The page listing your sounds").

**The page.** Drawn on the relay as plain HTML (`src/sounds-page.ts`), with everything from ShowSteward escaped. A small script, allowed by a new nonce in each answer's `Content-Security-Policy` and nothing else, copies a name when it is tapped and narrows the list as you type. Without it the whole list still shows. **It is loaded once a day at most:** a list with names is sent with `Cache-Control: private, max-age=86400`, so the visitor's own browser keeps it for a day, and an open page never asks again; a visitor who reloads the page gets a new one. A change, or switching the page off, can therefore take up to a day to reach somebody who has opened it already. "Sounds are off for now", an empty list and "This list isn't available right now" are `no-store`, as keeping them would hide the list for a day. In a kept copy, or one open for 5 minutes, the script takes off "Changed 5 minutes ago", which may no longer be true. The page never says whether the channel is streaming: a kept copy couldn't know, so ShowSteward doesn't tell the relay. No cookies, no counters, nothing loaded from anywhere but the channel's picture from Twitch's picture server (`img-src https://static-cdn.jtvnw.net`, drawn over the name's first letter, which shows when there is no picture), `X-Robots-Tag: noindex`, and nothing about viewers: no names, no plays. "Changed 5 minutes ago" is by the relay's clock, not the streamer's computer's.

**The address.** `showsteward.com/sounds/<channel>`. The website is Cloudflare Pages on the same domain, so `wrangler.jsonc` gives the relay two zone routes, `showsteward.com/sounds/*` and `www.showsteward.com/sounds/*`: Cloudflare runs a Worker route before Pages on that hostname, so only that path comes here and the rest of the site is untouched. The page also answers at `relay.showsteward.com/sounds/<channel>`.

## The mod view

The addresses, messages, seals and limits are at the top of [`packages/protocol/src/modview.ts`](../../packages/protocol/src/modview.ts); the seals themselves are in [`modview-crypto.ts`](../../packages/protocol/src/modview-crypto.ts), one implementation for the page, ShowSteward and the tests. The relay's part is in `src/modview/`.

**Who judges.** The streamer's ShowSteward. It reads Twitch's list of moderators, chooses who may use the mod view and what each may touch, checks every action, and does it. The relay only proves who a mod is, keeps the list of chosen mods ShowSteward last sent, and carries sealed messages.

**The streamer's side.** Switching the mod view on claims the channel as a list page of sounds is claimed: the first `PUT /v1/mods/link` carries the streamer's Twitch token, which the relay checks with Twitch (ShowSteward's client, that channel's login) and forgets, and answers with a key of the channel's own. Later sends carry that key, for 30 days; then the channel is claimed again. A newer claim replaces the key and closes a copy of ShowSteward connected with the old one. A token from the mod view's own page is refused, as for the list page. If Twitch gives the login to another account, the next claim starts again with nothing of the old one's. Switching it off (`DELETE /v1/mods/link`) deletes everything the relay holds for the channel at once, but for its login and the day's counts (until midnight UTC), and closes every page.

**A mod's side.** The page signs the mod in with Twitch's OpenID sign-in in their own browser. Their access token stays there: the page moderates on Twitch itself, as the mod, so Twitch's own logs show the mod. It sends the relay only the ID token, which proves who they are and can do nothing. The relay checks it against Twitch's published keys (`https://id.twitch.tv/oauth2/keys`, kept in memory for 10 minutes): signed with RS256 by one of those keys, issued by `https://id.twitch.tv/oauth2` for ShowSteward's client ID, not ended, with the nonce the page chose, and not used before. It answers with a session key bound to the public key of the device that signed in. A ShowSteward window signs in with ShowSteward's own Twitch sign-in instead, checked as a claim is.

**Their list of channels.** Any streamer can put any account on their list, so the relay's list is only what streamers say. The page and ShowSteward ask Twitch which channels the person really mods for and show only those, each with its login beside its name, and what a channel calls somebody never changes their own name.

**The ticket** (`src/modview/ticket.ts`). A ShowSteward asks at start and each hour which channels chose its own account. It proves who it is with its Twitch sign-in once a week, and gets a ticket: what it is for, the Twitch user id and login, when it was given and when it ends, signed by the relay (HMAC-SHA-256, checked by WebCrypto in constant time). So the relay stores nothing for the asking, and nothing at all about somebody no channel chose. The signing key is 32 random bytes the relay makes the first time it needs them, in an object of its own (`TicketKey`): nobody has to set it, and it is in no answer. A ticket can't be taken back, so it lasts 7 days (ShowSteward gets a new one in the last of them, and drops it on signing out of Twitch or changing account), and it opens that list and nothing else. One still out after its account has signed out everywhere, or been let go by every channel, still answers for what is left of its week: with the channels that choose the account then, or an empty list. It never brings back or stores anything.

**Who gets in.** A page connects to `/v1/mods/live?channel=<login>` with its session key and its device's public key as subprotocols. The session is checked first, before the channel is asked anything, so without one every channel answers the same. It gets in only when the session key works, the device is the one the session was made on, and the mod is on the channel's list. Otherwise it is closed with:

| Code | Why |
|---|---|
| `4001` | A wrong session key, or the right one from another device. The same at every channel |
| `4002` | The same device connected again, or ShowSteward changed the channel's key |
| `4003` | The streamer took this mod's access away, or switched the mod view off. The reason is when, in milliseconds |
| `4004` | Twitch no longer lists them as a mod. The reason is when |
| `4005` | Signed out, or the session ended |
| `4006` | Too large, or not a message |
| `4007` | Not chosen, or the mod view is off there. Nothing more is said |
| `4008` | More messages than any page or ShowSteward sends ([Limits](#limits)) |

When the streamer takes a mod's access away, every page of theirs closes at once, and none gets in until they are chosen again.

**Sealed.** Every message between a page and ShowSteward is sealed with keys made from the device's key pair, the channel's key pair, and two random nonces, one the page makes and one ShowSteward makes, new each time they start with each other. So a message from one connection can't be opened on another, whatever the relay does, and one sent twice is dropped. Held changes are sealed for the channel's public key with the device's own key, and ShowSteward opens them only as made by a device it already knew for that mod; copies are sealed for each device. The relay has none of the private keys. The page itself does come from the relay, so sealing doesn't protect against somebody who can change what the relay sends out.

**The channel's id.** The page moderates on Twitch at the id Twitch gave the relay when the channel was claimed (in the hello), checked against Twitch's own list for the mod. ShowSteward's welcome naming any other channel stops the page.

**While ShowSteward is closed**. A mod can leave up to 50 changes for each channel. They wait sealed on the relay for 7 days; ShowSteward collects them when it connects and says what it did with each, and the mod's page shows that. One not collected in 7 days is dropped, and the page says so. Each device of a chosen mod can fetch the copy ShowSteward last sealed for it, to see what it may prepare.

**Addresses.** The page and `/v1/mods/` are on the website's own name through four zone routes in `wrangler.jsonc` (`showsteward.com/mods*`, `www.showsteward.com/mods*`, `showsteward.com/v1/mods/*` and `www.showsteward.com/v1/mods/*`), so the page only ever talks to its own origin. `www.showsteward.com/mods` sends the browser on to `showsteward.com/mods`, so Twitch has one address to come back to. Everything also answers on `relay.showsteward.com`.

**The page's policy.** Each answer has a new nonce. `Content-Security-Policy: default-src 'none'; script-src 'nonce-…'; style-src 'nonce-…'; connect-src 'self' https://api.twitch.tv; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, with `X-Frame-Options: DENY`, `X-Robots-Tag: noindex`, no cookies and nothing cached. The sign-in leaves for `id.twitch.tv` by going to that page, which the policy does not need to allow.

**Testing.** `src/local/twitch-stand-in.ts` stands in for Twitch on this computer: the sign-in (approved at once as whoever the test chooses, or refused), its keys, `validate`, and the Helix calls the page and ShowSteward make, each checked as Twitch documents it. The relay's tests and the plan suite use it.

## Testing

```
pnpm test:int --project relay
```

This bundles the Worker as wrangler does, with the settings in `wrangler.jsonc`, and runs it in Cloudflare's own runtime (workerd) on this computer. Nothing goes online, and no Cloudflare account is needed. `src/testing.ts` adds a clock the tests can move; it is not part of what goes online. The plan suite starts the same thing with `tests/plan/support/relay.ts`.

To see what would go online, without sending anything:

```
pnpm --filter @showsteward/relay run check
```
