Feature: The player along the bottom of the Music pages

  @screen @36/player-bar-height @music/small-player-details
  Scenario Outline: The player keeps its height whatever the size of the window
    Given the Studio is <window>
    And I am on the Library page
    And my settings are:
      | setting | is |
      | Stream  | 45 |
      | Listen  | 70 |
    When a song with a very long title starts
    Then the player is as high as it was with nothing playing
    And nothing in the player sits on anything else
    And the player has:
      | what         | where      |
      | both volumes | <volumes>  |
      | the position | <position> |
    When I point at the title
    Then I see the whole title

    Examples:
      | window       | volumes                                | position          |
      | 1920 by 1080 | beside each other                      | under its buttons |
      | 1000 by 700  | behind "Volumes: Stream 45, Listen 70" | along its top     |
      | 720 by 512   | behind "Volumes: Stream 45, Listen 70" | along its top     |

  @screen @40/background-service-away @music/background-service-back @78a/queue-end-carries-on
  Scenario: ShowSteward's background service stops for a moment
    Given "First Light" is at 1:20
    And nothing is up next
    When I open the Queue page
    Then the page says:
      | words                                                        |
      | Playing on stream                                            |
      | When the queue runs out, music carries on from your library. |
    And no music page offers similar music or a radio
    When ShowSteward doesn't answer the page
    Then the page says "Not known"
    And "First Light" is at 1:20
    And I can't press the player's buttons or move its sliders
    And I can't press "Save as playlist"
    When ShowSteward answers the page again
    Then the page says "Playing on stream"
    And the position of "First Light" moves on

  @screen @music/web-player-service-away
  Scenario: The background service stops while a site plays
    Given "Moss Radio" is playing in the web player
    When I open the Web player page
    Then the page says "Sound is going to your stream"
    When ShowSteward doesn't answer the page
    Then the page doesn't say "Sound is going to your stream"
    And the page says "Not known"
    When ShowSteward answers the page again
    And I open the Audio routing page
    Then I can press "Send music to stream"
    When ShowSteward doesn't answer the page
    Then I can't press "Send music to stream"
