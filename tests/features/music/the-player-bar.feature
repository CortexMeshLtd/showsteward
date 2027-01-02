Feature: The player along the bottom

  @screen @35/player-bar
  Scenario: Playing, pausing, moving about and skipping
    Given "Tidewater" is at 1:20
    And up next are:
      | song  |
      | Amber |
    And I am on the Queue page
    When 10 seconds pass
    Then "Tidewater" is at 1:30
    When I press "Pause"
    Then the music is paused
    When I press "Play"
    Then viewers can hear "Tidewater"
    And "Tidewater" is at 1:30
    When I set "Place in the track" to "2:00"
    Then "Tidewater" is at 2:00
    When I press "Next"
    Then viewers can hear "Amber"

  @screen @music/repeat-button-goes-round
  Scenario: Repeat goes round its three choices, and the queue says what comes after
    Given the music stops when the queue runs out
    And "Tidewater" is playing
    And "Shuffle" is off
    When I open the Queue page
    Then I can press "Repeat: off"
    And the page says "When the queue runs out, the music stops."
    When I press "Repeat: off"
    Then I can press "Repeat: the whole list"
    When I press "Repeat: the whole list"
    Then I can press "Repeat: this track"
    And the page says "The track that's playing repeats until you turn repeat off."
    When I press "Repeat: this track"
    And I press "Shuffle"
    Then I can press "Repeat: off"
    And "Shuffle" is on
    When I press "Pause"
    Then the page says "Paused: Tidewater"

  @screen @35/queue-changes
  Scenario: The track ends while I am dragging something
    Given I have these songs:
      | song      | length |
      | Tidewater | 0:20   |
      | Amber     | 0:20   |
    And "Tidewater" is playing
    And up next are:
      | song       |
      | Amber      |
      | Low Sun    |
      | Glasshouse |
    And I am on the Queue page
    When I hold down "Glasshouse"
    And "Tidewater" ends
    And I let go of "Glasshouse" above "Low Sun"
    Then viewers can hear "Amber"
    And up next are:
      | song       |
      | Glasshouse |
      | Low Sun    |
    When I hold the position at 0:10
    And "Amber" ends
    And I let go of the position
    Then viewers can hear "Glasshouse"
    And "Glasshouse" is at 0:00

  @screen @music/library-says-only-me
  Scenario: The page says who hears the music
    Given viewers can hear "Tidewater"
    When I open the Audio routing page
    Then the page says "Playing on stream"
    When I turn off "Send music to stream"
    Then the page says "Only you hear it"
    When I open the Songs page
    Then the page says:
      | words                                                               |
      | Only you hear it                                                    |
      | Only you hear the music                                             |
      | "Send music to stream" is off, so nothing here reaches your stream. |

  @core @music/two-volumes-apart
  Scenario: The two volumes work on their own, for my music and for a site
    Given my settings are:
      | setting | is |
      | Stream  | 50 |
      | Listen  | 80 |
    And "Tidewater" is playing
    When I set "Stream" to "20"
    Then viewers can hear "Tidewater" at 20
    And I can hear "Tidewater" at 80
    When I set "Listen" to "30"
    Then viewers can hear "Tidewater" at 20
    And I can hear "Tidewater" at 30
    When I play "Moonlit Music" in the web player
    And I set "Stream" to "0"
    Then viewers can't hear "Moonlit Music"
    And I can hear "Moonlit Music" at 30
    When I set "Stream" to "20"
    And I set "Listen" to "0"
    Then viewers can hear "Moonlit Music" at 20
    And I can't hear "Moonlit Music"
