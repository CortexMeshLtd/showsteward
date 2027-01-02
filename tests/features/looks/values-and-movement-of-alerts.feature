Feature: What an alert's HTML can use, and how it moves

  @screen @87/what-alerts-give
  Scenario: See and search what every alert gives
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I press "See what every alert gives"
    Then every alert is in the list, with its:
      | what   |
      | class  |
      | values |
    And the page says "24 alerts"
    When I type "raid" in "Find an alert or a value"
    Then "Raid" is among the alerts
    And the page says "1 of 24 alerts"
    When I type "{months}" in "Find an alert or a value"
    Then "Resub" is among the alerts
    And the page says "2 of 24 alerts"
    When I type "pizza" in "Find an alert or a value"
    Then the page says "No alert has that."

  @screen @real-overlay @87/own-movement
  Scenario: Let my own CSS move the card
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I open "Movement"
    Then "With the animation" is chosen
    When I choose "By its own CSS"
    Then the preview draws:
      | part       | what  | is  |
      | Alert card | Moves | not |

  @screen @looks/own-movement-times
  Scenario: My CSS knows how long my alert comes in and goes out
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    And the theme "My Marquee" is on stream
    And "By its own CSS" is chosen
    When I type "1" in "Seconds to come in"
    And I type "2" in "Seconds to go out"
    And I choose "CSS" for "Show"
    And I type ".coming-in { animation: land var(--alert-in) }" in "CSS"
    Then these say:
      | what       | says                  |
      | .coming-in | The first 1.0 seconds |
      | .going-out | The last 2.0 seconds  |
    When I press "Save"
    Then I am told "Saved. My Marquee is updated in OBS."

  @screen @real-overlay @looks/moves-by-own-css
  Scenario: On stream my own CSS moves the card, and nothing else changes
    Given the theme "My Marquee" is on stream
    And the theme "My Marquee" has:
      | what                         | is             |
      | Alert card's movement        | by its own CSS |
      | Alert card's time to come in | 1 second       |
      | Alert card's time to go out  | 2 seconds      |
    When Kettle_Kat cheers 100 bits
    Then the alerts play with:
      | who        | alert | moves         | confetti        | sound           |
      | Kettle_Kat | cheer | by my own CSS | the cheer's own | the cheer's own |

  @screen @looks/shortest-and-longest-times
  Scenario Outline: The times go from 0.1 to 3 seconds
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    And "By its own CSS" is chosen
    And "Seconds to come in" has the words "0.6"
    When I type "<typed>" in "Seconds to come in"
    And I press the key "Enter"
    Then "Seconds to come in" has the words "<kept>"

    Examples:
      | typed | kept |
      | 1.2   | 1.2  |
      | 1,5   | 1.5  |
      | 5     | 3    |
      | 0     | 0.1  |
      | soon  | 0.6  |

  @screen @looks/times-in-a-short-alert
  Scenario: An alert too short for both times
    Given the theme "My Marquee" is on stream
    And the theme "My Marquee" has:
      | what                         | is        |
      | Alert card's time to come in | 3 seconds |
      | Alert card's time to go out  | 1 second  |
    And the cheer alert has:
      | what              | is        |
      | How long it stays | 2 seconds |
    When Kettle_Kat cheers 100 bits
    Then the alerts play with:
      | who        | alert | comes in over | goes out over |
      | Kettle_Kat | cheer | 1.5 seconds   | 0.5 seconds   |

  @screen @looks/alert-versions-together
  Scenario: Compare an earlier version with the one on stream
    Given the theme "My Marquee" is on stream
    And the theme "My Marquee" has:
      | what                             | is |
      | HTML for Alert card, times saved | 2  |
    And the HTML of "Alert card" is open in the theme "My Marquee"
    When I open "Versions"
    And I choose "Version 2"
    Then the preview shows "version 2 beside the one on stream"
    When I set "Time in the alert" to "3.0 of 6.0 seconds, on show"
    Then the preview draws:
      | part      | what   | is          |
      | Version 2 | Moment | 3.0 seconds |
      | Version 3 | Moment | 3.0 seconds |
