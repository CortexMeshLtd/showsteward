Feature: What the dashboard says about panic

  @screen @6d/details-width-and-reading @panic/bar-says-all-done
  Scenario Outline: The panic bar, from red to green
    Given OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
    And it is "21:04"
    And the dashboard is 1920 by 1080
    And <steps> of panic's steps are switched on
    And the music is at 45
    When I set off panic
    Then the panic bar is red
    And the panic bar says:
      | words                       |
      | Panic on since 21:04        |
      | all <steps> steps done      |
      | viewers see "Be right back" |
    When I press "Details" on the panic bar
    Then the list has these rows, each on one line with "Put back":
      | what it did     | note                | what Undo does |
      | Hid the overlay |                     | Shows it again |
      | Muted the music | Was at 45 on stream | Back to 45     |
    And the list is at most 980 pixels wide
    When it is "21:10"
    And I press "Undo" on the panic bar
    Then the panic bar is green
    And the panic bar says:
      | words                                     |
      | Undone at 21:10. Back as it was at 21:04. |
    And the keyboard is on "Panic"

    Examples:
      | steps |
      | 6     |
      | 5     |

  @screen @panic/held-counted @panic/held-offered-after-undo
  Scenario Outline: The dashboard's panels say what panic did and what it holds
    Given the dashboard is open
    And it is "21:04"
    And music is playing
    And "The music" is set to "<choice>"
    When I set off panic
    Then the Music panel says "<chip>"
    And the Chat panel says "turned on by the panic button at 21:04"
    When Kettle_Kat follows me
    And SubSam subscribes at tier 1
    Then the panic bar says "2 held"
    When I point at "Held"
    Then the page says "Held by the panic button until Undo"
    When I press "Undo" on the panic bar
    Then the page says:
      | words                               |
      | 2 alerts arrived while panic was on |
      | They wait until you let them play.  |
    And I can press:
      | button               |
      | Catch up in one      |
      | Play them one by one |

    Examples:
      | choice   | chip                       |
      | Mute it  | Muted by the panic button  |
      | Pause it | Paused by the panic button |

  @screen @6d/panic-in-compact-mode
  Scenario: Panic is there in compact mode
    Given the compact strip is open
    And it is "21:04"
    When I hold "Panic" for 1 second
    Then "Panic" is at the end of the first row
    And under the first row a red card says:
      | words       |
      | Since 21:04 |
      | all 6 done  |
    And I can press:
      | button                                                         |
      | Undo                                                           |
      | Drop everything held: alerts, read aloud, effects and commands |

  @screen @panic/failed-steps-named
  Scenario: The bar names the steps that weren't done, and opens from the top bar too
    Given I am not signed in to Twitch
    And OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
    And the dashboard is open
    When I set off panic
    Then the panic bar says:
      | words                                         |
      | Panic on, but 2 steps weren't done            |
      | 4 of 6 done                                   |
      | Followers-only chat and shield mode: not done |
    And I can press "Open Twitch chat"
    When I press "Panic on"
    Then "Hid the overlay" is in the list
    When I press "Put back" on "Hid the overlay"
    Then "Hid the overlay" says "Overlay showing"
    And the keyboard is on "Panic on"

  @screen @panic/bar-undone-except
  Scenario: The bar stays while something isn't back
    Given OBS is connected
    And panic is on
    When OBS closes
    And I press "Undo" on the panic bar
    And 10 seconds pass
    Then the panic bar says "Undone, except 1 step"
    And I can press "Try again"
    When I press "Close" on the panic bar
    Then the panic bar closes

  @screen @panic/undone-one-by-one
  Scenario: The bar says what is back while the rest is still to come
    Given the dashboard is open
    And panic is on
    When Twitch takes a while to answer
    And I press "Undo" on the panic bar
    Then the panic bar says "Overlay showing"
    And the panic bar doesn't say "Hid the overlay"

  @screen @panic/next-panic-details-closed
  Scenario: The next panic starts with its details closed
    Given the dashboard is open
    And panic is on
    When I press "Details" on the panic bar
    Then "Hid the overlay" is in the list
    When I press "Undo" on the panic bar
    And I hold "Panic" for 1 second
    Then the page has no "Put back"

  @screen @panic/test-alert-says-why
  Scenario: A test alert says why it can't be seen
    Given "Stop alerts and effects" is off
    And panic is on
    And I am on the Alerts page
    When I press "Test" on "Follow"
    Then I am told that the panic button has hidden the overlay, and to press "Undo" on the panic bar

  @screen @panic/button-not-shown
  Scenario: The panic button can be taken off the top bar
    Given "Show the panic button" is off
    When I open the dashboard
    Then the page has no "Panic"

  @screen @panic/allow-on-twitch @panic/choose-a-scene-link
  Scenario: The bar takes me to what puts a step right
    Given Twitch has not let ShowSteward "Change chat modes"
    And "Switch scene" is set to "Break"
    And there is no scene "Break" in OBS
    And panic is on
    When I press "Allow it on Twitch" on the panic bar
    Then ShowSteward is asked to "Ask Twitch for a permission", with:
      | what       | is                |
      | Permission | Change chat modes |
    And I can press "Try again"
    When I press "Choose a scene" on the panic bar
    Then ShowSteward is asked to "Open the Studio", with:
      | what | is           |
      | Page | Panic button |
      | At   | Switch scene |
