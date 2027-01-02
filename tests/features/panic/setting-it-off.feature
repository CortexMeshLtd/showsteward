Feature: Setting off the panic button

  @screen @panic/hold-for-a-second @9w/hold-and-undo
  Scenario: Panic from the dashboard, Undo from my phone, and the other way round
    Given I am not signed in to Twitch
    And my phone is paired
    And OBS has the scenes:
      | scene         | layout |
      | Gameplay      | Main   |
      | Be right back | Main   |
    And the scene on air is "Gameplay"
    When I open the dashboard
    And I hold "Panic" for 1 second
    Then the scene on air is "Be right back"
    And nothing shows on stream
    And the panic bar is red
    When I open my web deck
    Then the page says "4 of 6 steps done."
    And the page says "Followers-only chat and shield mode weren't done"
    When I press "Undo"
    Then the scene on air is "Gameplay"
    When I hold "Hold for panic" for 1 second
    Then the scene on air is "Be right back"

  @screen @6d/panic-button-needs-holding
  Scenario Outline: Panic is last in the top bar, and a slip does nothing
    Given the dashboard is open
    When I point at "Panic"
    Then the page says "Panic button: hold for 1 second. Stops alerts, hides the overlay, mutes the music, switches to Be right back and calms chat. Undo puts it all back."
    And "Panic" is the last button in the top bar, after a thin divider
    When I press "Panic"
    Then I am told "Hold for a second to set it off"
    And panic is off
    When I start holding "Panic"
    Then "Panic" says "Keep holding"
    When the hold is broken off by "<slip>"
    Then "Panic" says "Panic"
    And panic is off

    Examples:
      | slip                               |
      | the mouse sliding off it           |
      | the key Esc                        |
      | another window coming to the front |

  @screen @6d/button-stays-put
  Scenario Outline: The button stays still while I hold it
    Given the dashboard is <wide> by <high>
    When I hold "Panic" for 1 second
    Then "Panic" never moved or changed width while it said "Keep holding"
    And panic is on
    And the page has no "Put back"

    Examples:
      | wide | high |
      | 1366 | 768  |
      | 720  | 512  |

  @screen @panic/finger-slides-off
  Scenario: A finger that slides off the button of a touch screen does nothing
    Given the dashboard is open
    When I start holding "Panic" with my finger
    Then "Panic" says "Keep holding"
    When the hold is broken off by "my finger sliding off it"
    Then "Panic" says "Panic"
    And panic is off

  @screen @panic/let-go-late
  Scenario: Letting go late does nothing more
    Given the dashboard is open
    When I start holding "Panic"
    And 3 seconds pass
    Then panic is on
    When I let go of "Panic"
    Then the page has no "Put back"

  @screen @panic/click-once @9w/click-once-and-switch
  Scenario Outline: One click or tap sets it off, if I choose that
    Given "To set it off" is set to "Click once"
    When I open <window>
    And I press "<button>"
    Then panic is on

    Examples:
      | window        | button        |
      | the dashboard | Panic         |
      | my web deck   | Tap for panic |

  @screen @6d/panic-by-keyboard @panic/press-again-shown
  Scenario: Panic without a mouse
    Given the dashboard is open
    When I press the hotkey for "Set off the panic button"
    Then the page says "Press again for panic"
    When 2 seconds pass
    Then the page doesn't say "Press again for panic"
    When I go to "Panic" with the keyboard
    And I hold the key "Space" for 1 second
    Then panic is on
    When I press the key "Tab"
    Then the keyboard is on "Details"
    When I press the key "Tab"
    Then the keyboard is on "Undo"
