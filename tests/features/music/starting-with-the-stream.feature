Feature: What plays as my stream starts and ends

  @core @music/starts-only-once @music/opened-while-already-live
  Scenario: The music starts once with a stream, and not in the middle of one
    Given I chose the playlist "Friday" to start with my stream, in its own order:
      | song        |
      | Open Road   |
      | Second Wind |
    When OBS starts streaming
    Then viewers can hear "Open Road"
    When 20 seconds pass
    And Twitch says I am live
    Then "Open Road" is at 0:20
    When I close ShowSteward
    And I start ShowSteward
    Then I am live
    And the music stays paused

  @core @music/start-switched-off @music/start-where-i-left-off
  Scenario: Starting the music with my stream, off and on
    Given "Start playing when the stream starts" is off
    And "Default playlist" is set to "Carry on where I left off"
    And "Evening Light" is at 1:20
    And the music is paused
    When my stream starts
    Then I am live
    And the music stays paused
    When my stream ends
    And 11 minutes pass
    And I turn on "Start playing when the stream starts"
    And my stream starts
    Then viewers can hear "Evening Light"
    And "Evening Light" is at 1:20

  @core @music/private-music-gives-way @music/start-skips-do-not-stream
  Scenario: "Do not stream" music makes way as my stream starts
    Given I chose the playlist "Friday" to start with my stream, in its own order:
      | song        | label          |
      | Quiet Hours | Do not stream  |
      | Open Road   | Play on stream |
    And "Quiet Hours" is playing
    When my stream starts
    Then viewers can hear "Open Road"

  @core @music/start-in-random-order
  Scenario: The playlist starts in a random order
    Given I have a playlist "Cosy building" with 10 songs
    And my settings are:
      | setting                              | is            |
      | Start playing when the stream starts | on            |
      | Default playlist                     | Cosy building |
      | Start in a random order              | on            |
    When my stream starts
    Then the 10 songs play mixed up, each of them once

  @core @music/start-plex-playlist-gone
  Scenario: Music still starts when the stream's playlist has gone from Plex
    Given I chose a playlist on my Plex server to start with my stream
    And that playlist has been deleted on Plex
    And up next are:
      | song        |
      | Second Wind |
    When my stream starts
    Then viewers can hear "Second Wind"

  @core @music/plays-on-after-stream @music/full-level-after-fade
  Scenario: After my stream the music fades out, or plays on if I want it to
    Given I am live and music is playing
    And the music is at 50
    When my stream ends
    Then the music fades out over 3 seconds
    When I press "Play"
    Then the music is at 50
    When my stream starts
    And I turn off "Pause when the stream ends"
    And my stream ends
    And 5 seconds pass
    Then I am not live
    And the music is at 50
    And music is playing

  @core @music/new-stream-starts-again
  Scenario Outline: How long I was off air decides what plays when I am back
    Given I chose a playlist to start with my stream
    And my stream ended during its second song
    When <time> pass
    And my stream starts
    Then viewers can hear its <song>

    Examples:
      | time       | song        |
      | 2 minutes  | second song |
      | 10 minutes | second song |
      | 11 minutes | first song  |

  @core @music/obs-lost-while-live @music/obs-back-while-live
  Scenario: Losing touch with OBS while it streams
    Given OBS is streaming
    And viewers can hear "My own song"
    And Twitch hasn't said I am live
    When ShowSteward loses touch with OBS
    And 29 seconds pass
    Then music is playing
    When 1 second passes
    Then the music fades out over 3 seconds
    And the music is paused
    When ShowSteward finds OBS again, still streaming
    Then "My own song" carries on from the same place, with nothing missed or heard twice
    When Twitch says I am live
    And ShowSteward loses touch with OBS
    And 1 minute passes
    Then music is playing
