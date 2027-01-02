# The scenarios

What ShowSteward does, in the streamer's own words. Each sentence is the test that runs. The rules for writing one are in [TESTING.md](../../TESTING.md#writing-a-scenario); this page has the words to use, so that the same thing is always said the same way.

- `<part>/<what>.feature`: the scenarios, in a folder for each part of ShowSteward ([segments.mjs](../../tools/check/segments.mjs)).
- `steps/`: the code behind the sentences, with [lessons](steps/lessons.md) of its own. `run/`: what reads and runs them.
- [left-out](left-out/README.md): the steps of the old plan with no scenario of their own, each with its reason.
- [lessons.md](lessons.md): what writing them has taught. Read it first, and add to it.
- `node tests/features/run/check.mjs`: whether every scenario is right, no name is there twice, and no step of the plan was lost. Give it a part (`music`) or groups of the plan (`9t 40`) for those only. `--sentences` lists every sentence and how often it is said.

**[sentences.md](sentences.md) has the sentences every scenario is made of.** Each different one is code to write and keep. Look there before writing one of your own.

## Who is speaking

"I" is the streamer. Others have names, always the same ones:

| Who | Name |
|---|---|
| A viewer | Kettle_Kat |
| Another viewer | Rookwood |
| Someone who has never chatted before | NewHere |
| A subscriber | SubSam |
| A VIP | VipVera |
| A moderator | ModMina |
| Another channel | OtherStreamer |

## Sentences to use

Say these the same way every time. Put anything that changes in quotes, or as a number.

| About | Sentences |
|---|---|
| My stream | `I am live` · `I am not live` · `my stream starts` · `my stream ends` · `my stream drops` · `my stream comes back within 10 minutes` |
| Twitch | `I am signed in to Twitch` · `I am not signed in to Twitch` · `Twitch can't be reached` · `Kettle_Kat follows me` · `SubSam subscribes at tier 1` · `Kettle_Kat cheers 100 bits` · `OtherStreamer raids me with 42 viewers` |
| Chat | `Kettle_Kat says "hello" in chat` · `ShowSteward says "Welcome!" in chat` · `nothing is said in chat` |
| What must never happen | `nothing is sent to Twitch` · `nothing changes in OBS` · `nothing shows on stream` · `viewers hear nothing` |
| OBS | `OBS is connected` · `OBS is closed` · `OBS closes` · `the scene on air is "Gaming"` · `I switch to the scene "Gaming"` |
| Music | `music is playing` · `viewers can hear "Song"` · `the music is paused` · `I have a playlist "Cosy building" with 3 songs` |
| Time | `10 minutes pass` · `less than 30 seconds later` · `the next day` |
| ShowSteward | `ShowSteward restarts` · `I have just installed ShowSteward` · `I turn on "Lower music during alerts"` · `"Lower music during alerts" is on` |
| Pages | `I am on the Commands page` · `I open the Commands page` · `the page says "No commands yet"` · `I am told "Choose a track first"` · `I press "Save"` |
