Feature: Writing HTML for my alerts

  @screen @87/edit-from-alerts @12/html-makes-a-copy
  Scenario: From my alerts to their HTML, in a copy of the theme
    Given the theme "Marquee" is on stream
    And I am on the Alerts page
    When I press "How they look in Marquee"
    Then "Marquee" opens
    And "Alerts" is chosen
    When I choose "Raid"
    And I press "Edit the HTML"
    Then I am asked "Make Marquee your own"
    And "Name" has the words "My Marquee"
    When I answer "Cancel"
    Then there is no theme "My Marquee"
    And "Alerts" is chosen
    When I choose "Look"
    And I press "Edit the HTML"
    And I answer "Make the copy"
    Then the HTML of "Alert card" is open in the theme "My Marquee"
    And the preview shows "the built-in card of Marquee"

  @screen @looks/start-alerts-from
  Scenario: What my alerts can start from
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I choose "Start from something else…" in the menu of "More"
    Then I can start it from these:
      | choice                  |
      | Marquee's built-in card |
      | Clean's built-in card   |
      | Neon's built-in card    |
      | Cosy's built-in card    |
      | Almost empty            |
      | A file…                 |

  @screen @looks/start-from-a-card-of-a-style
  Scenario: Look through the cards by what they are made for, and use one
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I choose "Start from something else…" in the menu of "More"
    And I choose "Fantasy" for "Made for"
    Then the page says "Stained glass's built-in card"
    When I choose "Any game" for "Made for"
    And I choose "Neon's built-in card"
    And I press "Use this one"
    Then the editor has "Neon's built-in card"

  @screen @87/edit-on-time-line
  Scenario: Play the card, stop it half-way and change it there
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I press "Play"
    Then the preview shows the card coming in, on show and going out
    When I set "Time in the alert" to "3.0 of 6.0 seconds, on show"
    Then the preview shows the alert at 3.0 seconds
    When I type "<b>New</b>" in "HTML"
    Then the preview shows "New"
    And the preview shows the alert at 3.0 seconds
    When I open "Checks"
    Then the checks say "Quick to draw"
    And the page says:
      | words                            |
      | Something shows half-way through |
      | Ready in time                    |

  @screen @looks/time-line-keys
  Scenario Outline: Move along the time line with the keyboard
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I set "Time in the alert" to "3.0 of 6.0 seconds, on show"
    And I press the key "<key>"
    Then "Time in the alert" is set to "<moment> of 6.0 seconds, <card>"
    And the preview shows the alert at <moment> seconds

    Examples:
      | key       | moment | card      |
      | Home      | 0.0    | coming in |
      | End       | 6.0    | going out |
      | Right     | 3.1    | on show   |
      | Left      | 2.9    | on show   |
      | Page Up   | 4.0    | on show   |
      | Page Down | 2.0    | on show   |

  @screen @looks/try-as-another-alert
  Scenario: Try the card as other alerts, with the hard cases
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I choose "Raid" for "Try it as"
    Then the preview shows "a made-up raid in my HTML"
    When I choose "Donation" for "Try it as"
    And I press "Long name"
    And I press "Long message"
    And I press "Big amount"
    Then the preview draws:
      | part     | what    | is    |
      | Donation | Name    | long  |
      | Donation | Message | long  |
      | Donation | Amount  | large |
    When I choose "Follow" for "Try it as"
    Then the preview shows "a made-up follow in my HTML"
    And "Long name" is on
    And I can't press "Long message", as "This alert has no message"
    And I can't press "Big amount", as "This alert has no amount to make bigger"

  @screen @looks/try-big-animation
  Scenario: Try the card in a big animation and a small one
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I choose "a big one, full screen" for "Which animation to try it in"
    Then the preview shows "my card in a big animation"
    When I choose "a small one, in the corner" for "Which animation to try it in"
    Then the preview shows "my card in a small animation"

  @screen @real-overlay @looks/try-close-up
  Scenario: See the card close up, or on the whole screen
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    When I choose "Whole screen"
    Then the preview shows "my card on a whole stream"
    When I choose "Close up"
    Then the preview shows "my card, large"
