Feature: The Taking turns page

  @screen @9a/four-lanes-recommended @9a/studio-alerts-links
  Scenario: Four lanes, set as recommended, and the ways to get there
    Given I have just installed ShowSteward
    And I am on the Alerts page
    When I choose "Taking turns"
    Then the page says "Commands, animations, sounds and chat messages take turns here too, not only alerts."
    And my settings are:
      | setting                      | is                                                    |
      | How Alerts runs              | One at a time                                         |
      | How Full-screen effects runs | One at a time                                         |
      | How Sounds runs              | Together                                              |
      | Letting held alerts play     | Catch up in one when 3 or more are held (recommended) |
    And "Chat messages" says "Always in order"
    When I choose "Alerts"
    Then "Cheer" is in the list
    When I press my home shortcut to the old Queues page
    Then the Taking turns page opens
    And only one Studio is open

  @screen @9a/lane-shows-playing
  Scenario: Watching the alerts take their turns
    Given I am on the Taking turns page
    When I send a test follow
    And I send a test sub
    And I send a test cheer
    Then the lane "Alerts" has:
      | alert                                    | now     |
      | Follow alert · SampleViewer (test)       | playing |
      | Subscription alert · SampleViewer (test) | waiting |
      | +1 waiting                               |         |
    When all the alerts have played
    Then the lane "Alerts" says "Nothing waiting"

  @screen @9a/settings-kept
  Scenario: Changing every setting, and closing the Studio at once
    Given I am on the Taking turns page
    When I set these:
      | setting                                           | to                            |
      | How Alerts runs                                   | Together                      |
      | How Full-screen effects runs                      | Together                      |
      | How Sounds runs                                   | One at a time                 |
      | Sounds playing together                           | 5                             |
      | Approve each alert                                | on                            |
      | Alerts and full-screen effects share the screen   | on                            |
      | Longest an alert may wait                         | 10 minutes                    |
      | If one waits too long                             | Play a short version          |
      | Bundle a burst of follows                         | off                           |
      | Letting held alerts play                          | Play them one by one          |
      | When you go offline                               | Keep it for next time         |
      | Donations that arrive while ShowSteward is closed | Play them when I next go live |
      | Gap between alerts                                | 3.5 s                         |
    And I close the Studio
    And I open the Taking turns page
    Then my settings are:
      | setting                                           | is                            |
      | How Alerts runs                                   | Together                      |
      | How Full-screen effects runs                      | Together                      |
      | How Sounds runs                                   | One at a time                 |
      | Sounds playing together                           | 5                             |
      | Approve each alert                                | on                            |
      | Alerts and full-screen effects share the screen   | on                            |
      | Longest an alert may wait                         | 10 minutes                    |
      | If one waits too long                             | Play a short version          |
      | Bundle a burst of follows                         | off                           |
      | Letting held alerts play                          | Play them one by one          |
      | When you go offline                               | Keep it for next time         |
      | Donations that arrive while ShowSteward is closed | Play them when I next go live |
      | Gap between alerts                                | 3.5 s                         |

  @screen @9a/reset-to-recommended @9a/held-alerts-choice
  Scenario: Putting everything back
    Given my settings are:
      | setting                                           | is                            |
      | How Alerts runs                                   | Together                      |
      | How Full-screen effects runs                      | Together                      |
      | How Sounds runs                                   | One at a time                 |
      | Sounds playing together                           | 5                             |
      | Approve each alert                                | on                            |
      | Alerts and full-screen effects share the screen   | on                            |
      | Longest an alert may wait                         | 10 minutes                    |
      | If one waits too long                             | Play a short version          |
      | Bundle a burst of follows                         | off                           |
      | Letting held alerts play                          | Play them one by one          |
      | When you go offline                               | Keep it for next time         |
      | Donations that arrive while ShowSteward is closed | Play them when I next go live |
      | Gap between alerts                                | 3.5 s                         |
    And I am on the Taking turns page
    When I press "Reset to recommended"
    Then I am told "Taking turns is reset"
    And my settings are:
      | setting                                           | is                                                    |
      | How Alerts runs                                   | One at a time                                         |
      | How Full-screen effects runs                      | One at a time                                         |
      | How Sounds runs                                   | Together                                              |
      | Sounds playing together                           | 3                                                     |
      | Approve each alert                                | off                                                   |
      | Alerts and full-screen effects share the screen   | off                                                   |
      | Longest an alert may wait                         | 5 minutes                                             |
      | If one waits too long                             | Skip it and note it                                   |
      | Bundle a burst of follows                         | on                                                    |
      | Letting held alerts play                          | Catch up in one when 3 or more are held (recommended) |
      | When you go offline                               | Clear what's waiting                                  |
      | Donations that arrive while ShowSteward is closed | List them in Activity, no alert                       |
      | Gap between alerts                                | 2 s                                                   |
    And I can choose these for "Letting held alerts play":
      | choice                                                |
      | Catch up in one when 3 or more are held (recommended) |
      | Play them one by one                                  |

  @screen @9a/queues-by-keyboard
  Scenario: Taking turns with the keyboard only
    Given I have just installed ShowSteward
    And I am on the Taking turns page
    When I go to "How Alerts runs" with the keyboard
    And I press the key "Right"
    And I go to "Gap between alerts" with the keyboard
    And I press the key "Right"
    And I go to "Sounds playing together" with the keyboard
    And I press the key "Down"
    And I go to "Bundle a burst of follows" with the keyboard
    And I press the key "Space"
    And I go to "When you go offline" with the keyboard
    And I press the key "Down"
    Then my settings are:
      | setting                   | is                    |
      | How Alerts runs           | Together              |
      | Gap between alerts        | 2.5 s                 |
      | Sounds playing together   | 4                     |
      | Bundle a burst of follows | off                   |
      | When you go offline       | Keep it for next time |
    And the keyboard reaches everything on the page
    And "When you go offline" is one stop for the keyboard

  @screen @alerts/setting-not-saved
  Scenario: A setting that couldn't be saved
    Given my disk is full
    And I am on the Taking turns page
    When I set "Longest an alert may wait" to "10 minutes"
    Then I am told "Not saved: your disk is full"
    And I am told "It is kept until you close ShowSteward."
    And "Longest an alert may wait" is set to "10 minutes"
