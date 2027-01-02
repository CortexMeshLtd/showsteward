# The sentences about music

Beside [the shared ones](../sentences.md), which come first. "Viewers can hear" is always about the stream and "I can hear" about me: a scenario about who hears what says both.

## Playing it

`I have these songs:` has the headings song, artist, album, length, label and from, as many as the story needs. `from` is `my folder`, `the folder "My music"`, `Plex` or `my Plex server "Attic"`. The settings of the Music pages are said with the shared `my settings are:` and `I set {string} to {string}`: Stream, Listen, Crossfade, Lower it by, Shuffle, Repeat. Each is written one way: Stream and Listen are numbers with no %, as beside their sliders (`45`, `0`), Crossfade is `4 s`, Lower it by is `30%`, and Repeat is `off`, `all` or `this track`.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} is playing` | Given, Then | `"First Light" is playing`: a song, whoever hears it | "First Light" plays |
| `the music stops` | When | `the music stops`: for good, with "Stop" on a deck or a key | |
| `{string} is playing with nothing after it` | Given | `"Amber" is playing with nothing after it` | the last track in the queue is playing |
| `{string} has {time} left` | When | `"First Light" has 4 seconds left` | the track reaches its last 5 seconds |
| `I can hear {string} without a break` | Then | `I can hear "Open Road" without a break`; for `viewers` too | it plays on · carries on without a gap |
| `I can hear {string} from {place}` | Given, Then | `I can hear "First Light" from 0:00` | |
| `viewers and I hear {string} at the same place` | Given, Then | `viewers and I hear "Open Road" at the same place` | viewers join in where I am |
| `viewers haven't heard {string}` | Then | `viewers haven't heard "Amber"`: not since the story began | the two before it aren't heard |
| `{string} fades into {string} over {int} seconds` | Then | `"First Light" fades into "Second Wind" over 2 seconds` | |
| `{string} carries on from the same place, with nothing missed or heard twice` | Then | `"First Light" carries on from the same place, with nothing missed or heard twice`: after a pause | plays on from where it paused |
| `{string} begins as {string} ends, never both at once` | Then | `"Low Sun" begins as "Amber" ends, never both at once`. This and the next five are measured: the scenario has `@real-sound` | |
| `there was no silence, and the sound never distorted` | Then | Since the first note of the story | no gap |
| `there was no click` / `its volume never jumped` | Then | `its volume never jumped`: for a change that fades | |
| `{string} fades out` / `fades out quickly` / `fades out at once` | Then | `"First Light" fades out quickly`: within half a second, and not cut off | |
| `viewers hear {string} at {string}` | Then | `viewers hear "Big Room" at "the level of my other songs"`, or `"the level of its file"` | |
| `it is never heard twice at once` | Then | `it is never heard twice at once` | |
| `an alert lowers the music` / `the alert ends` | When | At @screen, where no real alert plays | Kettle_Kat follows me |
| `nothing is up next` | Given, Then | `nothing is up next` | the queue is empty |
| `what has played this stream is:` | Given, Then | `what has played this stream is:` song, asked for by. Newest first. After Given: time, song, artist, from, note, and all of it is really played | |
| `what has played says that {string} was skipped, and why` | Then | `what has played says that "Broken" was skipped, and why` | the played list says |
| `I label {string} {string}` | When | `I label "Open Road" "Do not stream"` | |
| `{string} is labelled {string}` | Given, Then | `"Music" is labelled "Do not stream"`: a song, a folder or a Plex library | |
| `I hold the position at {place}` / `I let go of the position` | When | `I hold the position at 2:00` | I drag its position to |
| `I save the queue as the playlist {string}` | When | `I save the queue as the playlist "Evening"`: "Save as playlist", the name, "Save playlist" | |
| `I play {string} in the web player` | When | `I play "Moss Radio" in the web player` | I play something on a site |
| `{string} has no switch` / `these have no switch:` | Then | `"Lower music during alerts" has no switch`. With a table (what) when its words have quotes in them | |

## The music in OBS

`OBS has the scenes:` with `ShowSteward Music` under sources says where it is, before and after.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my music is in every scene in OBS` | Given | `my music is in every scene in OBS`: heard there, and OBS is connected | OBS is connected and "ShowSteward Music" is in every scene |
| `the scene {string} has/has no {string}` | Then | `the scene "Gaming" has no "ShowSteward Music"` | it isn't put back by itself |
| `I add {string} to OBS` | When | `I add "ShowSteward Music" to OBS`: with ShowSteward's own button | |
| `I remove {string} from OBS with ShowSteward` | When | `I remove "ShowSteward Music" from OBS with ShowSteward` | with ShowSteward's own button |
| `I delete {string} in OBS` | When | `I delete "ShowSteward Music" in OBS` | is deleted in OBS · has gone from OBS |
| `I make the scene {string} in OBS` | When | `I make the scene "Just chatting" in OBS` | |
| `I said {string} for {string}` | Given | `I said "Not in this scene" for "Ending"` | I had left it out of "Ending" |
| `OBS has not loaded {string}` | Given | `OBS has not loaded "ShowSteward Music"` | |
| `the slider of {string} is at {string} in OBS` | Given, Then | `the slider of "ShowSteward Music" is at "-12 dB" in OBS` | |
| `OBS's monitoring of {string} is {switch}` | Given, Then | `OBS's monitoring of "ShowSteward Music" is off` | |

## Plex, and folders that go away

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `my Plex server {string} has the libraries:` | Given | library, songs, artists, label. A library that says only how many songs it has has "Tidewater" and "Amber" among them | |
| `Plex ends my sign-in` | When | `Plex ends my sign-in` | |
| `I make the playlist {string}, with:` | When | song | |
| `my library has {int} songs` | Then | `my library has 220 songs` | |
| `the folder {string} is on a drive I unplug` / `is renamed` / `comes back` | When | `the folder "D:\Music" is on a drive I unplug` | |
| `nothing in Activity has {string}` | Then | `nothing in Activity has "Fix"`: first show that it was there, with `button` under `Activity has:` | that line has no "Fix" any more |
| `I press {string} on the line about {string}` | When | `I press "Fix" on the line about "Attic"` | |

## Rules

`I have these rules:` has the headings name, plays, when and `runs when somebody redeems`.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `the step of the rule {string} says {string}` | Then | Before it runs: `the step of the rule "Cosy" says "That playlist no longer exists. Choose another one."` | |
| `the rule {string} has lowered the music to {int}%` / `raises the music back` | Given, When | `the rule "Quiet" raises the music back` | |

## My library, its folders and files

Songs, albums, artists, folders, playlists and sites are a `{thing}` of the shared sentences: `I open the album "Evening"`, `the song "Low Sun" has:`, `there is no site "Moss Radio"`. `I have these songs:` can also say folder, file, excluded, and `also in` (playlists, `my favourites`, `the queue`). A story that counts or lists the whole library says that the starter music is off, often in its Background. With no times given, the files of a folder with 100 songs are `Song 1` to `Song 100`.

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `{string} is/isn't excluded` / `a favourite` | Given, Then | `"Low Tide" is excluded` | "Low Tide" can play again · is in my Favourites |
| `{string} can/can't be played` | Then | `"Tidewater" can be played`. The reason is the row `why` of `the song "Tidewater" has:` | its songs can't be played, as … |
| `I add {string} to the playlist {string}` / `I take {string} out of` | When | `I add "Amber" to the playlist "Cosy building"` | |
| `I put the file {string} in the folder {string}` | When | `I put the file "Low Sun.mp3" in the folder "Stream music"`: with the PC's own file manager, as in the next four | I copy a new song into my folder |
| `I move the file/folder {string} into the folder {string}` | When | `I move the file "Low Tide.mp3" into the folder "Other music"` | |
| `I rename the file/folder {string} to {string}` | When | `I rename the folder "Lofi" to "Chill"` | |
| `I delete the file/folder {string}` | When | `I delete the folder "Evening"` | the files of 3 songs have gone |
| `half/all of the file {string} has been copied into the folder {string}` | When | | is still being copied |
| `every file in the folder {string} is as it was` | Then | `every file in the folder "Stream music" is as it was` | its file is untouched |
| `these files in {string} can't be played:` | Given, Then | `these files in "Mixed bag" can't be played:` file, beside it | |
| `these songs are missing:` / `no songs are missing` | Then | `these songs are missing:` song, folder, is in. Exactly these, on any page | is listed under Missing files |
| `{int} song(s) are left out` | Then | `2 songs are left out`: of a playlist file, in or out | are counted as left out |
| `I search my music for {string}` | When | `I search my music for "tide"`, then `I find:` what, name (exactly these) or `I find nothing` | |

## Lists and rows

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I press {string} on {string}` | When | `I press "…" on "Low Tide"`: a row's button or its menu. On a site, what is on its own page | |
| `I press the key {string}` | When | `I press the key "Down, Down, Right"`: several, one after another | Down three times, then Right |
| `I press {string} {int} times, quickly` | When | `I press "Exclude" 2 times, quickly` | twice, quickly |
| `I tick the songs {int} to {int}` | When | `I tick the songs 2 to 5`: the first with a press, the last with Shift held. `5 to 5` is one | I hold Shift and tick the fifth |
| `{string} is/isn't dimmed` | Then | `"Low Tide" is dimmed` | |
| `{string} has no {string}` | Then | `"Bus Stop" has no "Play"`: a row or a card without that button or word | |
| `I point at {string} in the player` | When | `I point at "Low Tide" in the player`: the player along the bottom, when the page has the song too | |
| `I press the arrow in front of {string}` | When | `I press the arrow in front of "Stream music"`: in the tree of the Folders page. On the Sources page it is the button "Folders inside it" | |
| `I see the whole of {string}` | Then | `I see the whole of "Everything we heard on the longest night of summer"` | I see its whole name |
| `each row is {int} pixels tall` | Then | `each row is 28 pixels tall` | |

## Sites in the web player

| Sentence | After | For example | Instead of |
|---|---|---|---|
| `I have the site {string} open` | Given | `I have the site "Moonlit Music" open`: it is showing, and silent | a site is open in the web player |
| `the site {string} is showing` | Then | `the site "Moonlit Music" is showing` | the site shows · opens in it |
| `{string} was playing until I played {string} in the web player` | Given | `"Tidewater" was playing until I played "Moonlit Music" in the web player` | my own music is waiting |
| `the site {string} plays {string} by {string}` | When | `the site "Moonlit Music" plays "Golden Hour" by "Ana Lune"`: the song it shares | |
| `the site {string} is told {string}` | Then | `the site "Moonlit Music" is told "next song"`: `"previous song"`, `"pause"`, `"play"` | goes to its next song |
| `I am/am not signed in to the site {string}` | Given, Then | `I am signed in to the site "Moonlit Music"` | it wants me to sign in again |
| `the site {string} tries to open {int} tabs and a window` | When | Then `nothing has opened`, or `1 tab has opened in my browser`: counted since the story began | |
| `the site {string} gets nothing` | Then | After it asked for something | it is refused |
