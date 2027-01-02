Feature: Never play this track again

  @core @55/exclude-and-undo
  Scenario: I exclude the track that is playing, change my mind, and exclude one while the music is paused
    Given I have these songs:
      | song              | folder       |
      | Paperweight Waltz | Stream music |
      | Greenhouse        | Stream music |
      | Amber             | Stream music |
    And "Paperweight Waltz" is playing
    And up next are:
      | song       |
      | Greenhouse |
      | Amber      |
    When I press "Exclude"
    Then viewers can hear "Greenhouse"
    And "Paperweight Waltz" is excluded
    And every file in the folder "Stream music" is as it was
    When I press "Undo"
    Then "Paperweight Waltz" isn't excluded
    And viewers can hear "Greenhouse"
    When I press "Pause"
    And I press "Exclude"
    Then "Greenhouse" is excluded
    And the music is paused
    And viewers hear nothing
    When I press "Play"
    Then viewers can hear "Amber"

  @core @55/renamed-file-and-restart
  Scenario: An excluded track stays excluded, and keeps its place in my playlists
    Given I have the playlist "Cosy building", with:
      | song       | folder       |
      | Amber      | Stream music |
      | Low Tide   | Stream music |
      | Greenhouse | Stream music |
    And "Low Tide" is excluded
    When I rename the file "Low Tide.mp3" to "Tide.mp3"
    And 5 seconds pass
    Then "Low Tide" is excluded
    When I move the file "Tide.mp3" into the folder "Other music"
    And 5 seconds pass
    Then "Low Tide" is excluded
    When ShowSteward restarts
    Then "Low Tide" is excluded
    When I choose "Put back" in the menu of "Low Tide"
    Then "Low Tide" isn't excluded
    And the playlist "Cosy building" has:
      | song       |
      | Amber      |
      | Low Tide   |
      | Greenhouse |

  @core @55/passed-over-and-play-now
  Scenario: Excluded tracks are passed over, live or not
    Given I have these songs:
      | song        | excluded |
      | After Hours | yes      |
      | Amber       |          |
      | Greenhouse  |          |
      | Low Sun     |          |
      | Low Tide    | yes      |
    And I have these playlists:
      | name          | songs                                    | starts with my stream |
      | Cosy building | After Hours, Amber, Low Tide, Greenhouse | yes                   |
    And my settings are:
      | setting                 | is  |
      | Starter music           | off |
      | Start in a random order | off |
      | Shuffle                 | off |
      | Repeat                  | all |
    When my stream starts
    Then viewers can hear "Amber"
    When "Amber" ends
    Then viewers can hear "Greenhouse"
    When "Greenhouse" ends
    Then viewers can hear "Amber"
    When my stream ends
    And I play the playlist "Cosy building"
    And "Amber" ends
    Then "Greenhouse" is playing
    When I set "Repeat" to "off"
    And "Greenhouse" ends
    Then "Amber" is playing

  @core @music/play-excluded-once
  Scenario: I play an excluded track myself, once
    Given "Amber" is playing
    And up next are:
      | song       |
      | Greenhouse |
    And "Low Tide" is excluded
    And "Repeat" is set to "this track"
    When I choose "Play now" in the menu of "Low Tide"
    Then viewers can hear "Low Tide"
    And "Low Tide" is excluded
    When "Low Tide" ends
    Then viewers can hear "Greenhouse"
    When I press "Previous"
    Then viewers can hear "Amber"

  @core @music/everything-excluded
  Scenario: Everything I have is excluded
    Given I have these songs:
      | song     | excluded | also in |
      | Amber    |          |         |
      | Low Tide | yes      | Old     |
    And "Starter music" is off
    And "Amber" is playing
    When I play the playlist "Old"
    Then I am told "You excluded everything in that. Put a track back to play it."
    And viewers can hear "Amber"
    When I press "Exclude"
    Then viewers hear nothing
    And I am warned "Everything left to play is excluded, so the music has stopped. Put a track back to hear it again."

  @core @music/excluded-or-kept-off-stream
  Scenario: What is left is excluded or not for my stream
    Given I am live
    And I have these songs:
      | song      | excluded | label          |
      | Amber     |          | Play on stream |
      | Low Tide  | yes      | Play on stream |
      | Night Bus |          | Do not stream  |
    And "Starter music" is off
    And "Amber" is playing
    When I press "Exclude"
    Then viewers hear nothing
    And I am warned 'Everything left to play is excluded or labelled "Do not stream", so the music has stopped while you're live.'

  @core @music/excluded-while-loading
  Scenario: I exclude a track before it is heard
    Given up next are:
      | song       |
      | Greenhouse |
    When I play "Low Tide"
    And I press "Exclude" before it is heard
    Then viewers can hear "Greenhouse"
    And viewers haven't heard "Low Tide"

  @core @music/viewer-asks-for-excluded
  Scenario: A viewer asks for a track I excluded
    Given I have these rules:
      | name        | plays    | runs when somebody redeems |
      | Pick a song | Low Tide | Pick a song                |
    And "Low Tide" is excluded
    And "Greenhouse" is playing
    When Kettle_Kat redeems "Pick a song"
    Then the rule's run says '"Low Tide" is excluded, so it can't be asked for.'
    And "Greenhouse" is playing
    And viewers haven't heard "Low Tide"

  @core @55/hotkey-rule-and-decks
  Scenario Outline: Excluding the track that is playing with <what>
    Given "Paperweight Waltz" is at 1:00
    And up next are:
      | song       |
      | Greenhouse |
    When I press "Exclude this track and skip" on "<what>"
    Then "Paperweight Waltz" is excluded
    And viewers can hear "Greenhouse"

    Examples:
      | what                                       |
      | my keyboard, with another program in front |
      | my phone's deck                            |
      | my Stream Deck                             |
      | my Loupedeck                               |

  @core @music/exclude-rule-tested
  Scenario: A rule that excludes the track, tested and then for real
    Given I have the rule "Not this one", with:
      | what | is                     |
      | step | Exclude track and skip |
    And "Paperweight Waltz" is at 1:00
    And up next are:
      | song       |
      | Greenhouse |
    When I test the rule "Not this one"
    Then I am told "Test run: would exclude the track playing and skip to the next."
    And "Paperweight Waltz" isn't excluded
    And viewers can hear "Paperweight Waltz"
    When the rule "Not this one" runs
    Then "Paperweight Waltz" is excluded
    And viewers can hear "Greenhouse"

  @core @music/exclude-by-key-refused
  Scenario: When the hotkey has nothing to exclude
    Given I have just installed ShowSteward
    And I have the song "Amber"
    And nothing is up next
    When I press "Exclude this track and skip" on "my keyboard"
    Then I am told "Nothing is playing, so there is nothing to exclude."
    When I play "Amber"
    And I press "Exclude this track and skip" on "my keyboard"
    Then I am told "The track has only just changed, so nothing was excluded. Press again to exclude the one playing now."
    And "Amber" isn't excluded
    When I play "Moonlit Music" in the web player
    And I press "Exclude this track and skip" on "my keyboard"
    Then I am told "The web player has the sound, so there is no track of yours to exclude."
    And "Amber" isn't excluded

  @screen @55/quick-presses
  Scenario: The wrong track is never excluded, however quickly I press
    Given "Paperweight Waltz" is at 1:00
    And up next are:
      | song       | length |
      | Greenhouse | 0:20   |
      | Amber      | 0:20   |
      | Low Sun    | 0:20   |
    And the dashboard is open
    When I press "Exclude" 2 times, quickly
    Then I am told "Paperweight Waltz is excluded"
    And I am told "It won't play again. Your file isn't touched."
    And I can press "Undo"
    When "Greenhouse" ends
    And I press "Exclude"
    Then I am told "Nothing was excluded"
    And I am told "The track had only just changed. Press again to exclude Amber."
    And "Amber" isn't excluded
    When 10 seconds pass
    And I hold down "Exclude"
    And "Amber" ends
    And I let go of "Exclude"
    Then my excluded songs are:
      | song              |
      | Amber             |
      | Paperweight Waltz |
    And "Low Sun" is playing

  @screen @55/music-panel-and-compact
  Scenario: Where the Exclude button is on the dashboard
    Given "Tidewater" is playing
    When I open the dashboard
    Then "Exclude" is beside "Tidewater"
    When I make the Music panel 260 pixels wide
    Then "Exclude" is beside "Next"
    When I open the compact strip
    And I make the compact strip taller
    Then "Exclude" is beside "Next"
    When the music stops
    Then the page has no "Exclude"
    When I open the dashboard
    Then the page has no "Exclude"

  @screen @55/web-player-has-sound
  Scenario: No Exclude button while the web player has the sound
    Given "Tidewater" is playing
    When I open the Web player page
    Then I can press "Exclude"
    When I play "Moonlit Music" in the web player
    Then the page has no "Exclude"
    When I play "Tidewater"
    Then I can press "Exclude"

  @screen @55/track-menu-and-rows
  Scenario: An excluded track is easy to see, until I put it back
    Given I have these songs:
      | song     | album   | also in       |
      | Low Tide | Evening | Cosy building |
    And I have the album "Evening" open
    When I choose "Exclude from playing" in the menu of "Low Tide"
    And I choose "Add to queue" in the menu of "Low Tide"
    Then I am told "Low Tide is excluded, so it is passed over until you put it back."
    And "Low Tide" is dimmed
    And "Low Tide" says "Excluded · passed over"
    When I open the playlist "Cosy building"
    Then "Low Tide" says "Excluded · passed over"
    When I open the Queue page
    Then "Low Tide" says "Excluded · passed over"
    When I open the dashboard
    And I press "Queue"
    Then "Low Tide" says "passed over · Excluded"
    When I open the playlist "Cosy building"
    And I choose "Put back" in the menu of "Low Tide"
    Then "Low Tide" isn't dimmed
    And the page doesn't say "Excluded"

  @screen @55/excluded-page
  Scenario: The Excluded page, down to putting back the last one
    Given my excluded songs are:
      | song     | since          |
      | Amber    | today at 20:46 |
      | Low Tide | yesterday      |
    When I open the Songs page
    Then the page says "2 excluded"
    When I press "2 excluded"
    Then the list has:
      | Title    | Excluded     |
      | Amber    | Today, 20:46 |
      | Low Tide | Yesterday    |
    When I press "Put back" on "Amber"
    And I press "Put back" on "Low Tide"
    Then the page says "Nothing is excluded"
    When I open the Songs page
    Then the page doesn't say "excluded"

  @by-hand @55/real-plex-by-ear @music/exclude-on-real-decks @to-build
  Scenario: Excluding a track from my real Plex server, on my own decks
    Given music from my Plex server is playing, with a crossfade set
    When I press "Exclude this track and skip" on my Stream Deck and listen
    Then the track fades out, the next one comes in, and the excluded one isn't heard again
    And nothing has changed on my Plex server
    When I press it on my Loupedeck
    Then the next track plays
    When I press "Next" and then "Pause", straight after each other
    Then it is silent at once
