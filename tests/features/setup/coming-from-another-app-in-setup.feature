Feature: Coming from another app in setup

  @screen @9i/setup-from-another-app @9i/setup-from-firebot
  Scenario: Setup asks where I am coming from, and brings Firebot's settings in as one of its steps
    Given I have just installed ShowSteward
    And Firebot is open
    And Intermission V1 is on this PC
    When I press "Set up ShowSteward"
    Then the page says:
      | words                                                        |
      | Coming from another app or another PC?                       |
      | The only files copied are Intermission V1's command videos. |
    And these say:
      | what            | says             |
      | Firebot         | Open on this PC  |
      | Intermission V1 | Found on this PC |
    And "No, start fresh" is chosen
    When I choose "Firebot"
    And I press "Continue"
    Then the page says "From Firebot · 2 of 6 · What to read"
    And the dots at the foot are at 2 of 6
    And I can press "Don't bring settings"
    And I can't press "Read them", as "Choose your Setup file first, or untick it."

  @screen @setup/firebot-by-keyboard @setup/wrong-file-takes-the-focus
  Scenario: I go through Firebot's page with the keyboard, and choose the wrong file
    Given Firebot is open
    And I have the file "firebot-backup-2026-12-01.zip", with:
      | what   | is               |
      | Really | a Firebot backup |
    And I have come to "What to read" for Firebot in setup
    When I go through the page with the keyboard
    Then the keyboard has been on:
      | what                                                                    |
      | Commands, timed messages, counters, viewer point settings and alerts    |
      | Choose file…                                                            |
      | Quotes                                                                  |
      | From Firebot                                                            |
      | Viewer points                                                           |
      | Your viewer roles                                                       |
      | Back                                                                    |
      | Don't bring settings                                                    |
    When I press "Choose file…"
    And I choose the file "firebot-backup-2026-12-01.zip"
    And I press "Read them"
    Then the keyboard is on "Choose another file"
    When I press the key "Escape"
    Then the page has no "This isn't a Firebot Setup file"
    And I can press "Change"

  @screen @setup/dont-bring-asks-after-a-choice
  Scenario: I change my mind after choosing things
    Given I have come to the alerts for Intermission V1 in setup
    When I turn off "Follow"
    And I press "Don't bring settings"
    Then I am asked "Save your changes to the import from Intermission V1?"

  @screen @9i/setup-from-v1-obs-closed @setup/v1-done-in-setup
  Scenario: V1's set-up comes in, and leads back to setup
    Given V1's pages are in 4 scenes in OBS
    And the scene "Starting soon" has:
      | source    |
      | Countdown |
    And OBS is closed
    When I come to "Where V1's pages were" for Intermission V1 in setup
    Then the page says "Looking for OBS. This carries on as soon as it opens."
    When OBS opens
    Then the page shows the 4 scenes V1's pages were in
    And the page says "Same places, so one layout: Gameplay"
    And the page says "Starting soon had none of V1's pages, so nothing is added there."
    When I press "Do this later"
    Then the page says:
      | words                                                                                           |
      | Your Intermission V1 set-up is in                                                               |
      | You choose your look in the Theme step, next.                                                   |
      | Changed your mind? Studio › Backups and moving › See what came across can take it all out again |
    And the page has no "Switch to Intermission"
    When I press "Carry on with setup"
    Then setup is at "What would you like on your stream?"

  @screen @9i/setup-v1-placed-later @setup/v1-placed-in-the-obs-step
  Scenario: The OBS step picks up what I left for later
    Given V1's pages are in 4 scenes in OBS
    And I left where V1's pages were for later in setup
    When I come to "Add ShowSteward to your scenes" in setup
    Then "Where V1's pages were" and its 4 scenes are above setup's own list
    When I press "Place them"
    Then the page says "Layouts for 4 scenes"
    And I can press "Hide these 11 in OBS"

  @screen @setup/v1-obs-trouble-has-its-fix
  Scenario Outline: OBS needs something first
    Given OBS is like this: "<how it is>"
    When I come to "Where V1's pages were" for Intermission V1 in setup
    Then the page says "<says>"
    And I can press "<button>"

    Examples:
      | how it is                                           | says                                                  | button                             |
      | OBS isn't on this PC                                | OBS is not on this computer                           | Get OBS (free)                     |
      | OBS is on this PC but closed                        | Looking for OBS. This carries on as soon as it opens. | Open OBS for me                    |
      | OBS is open, but its remote control is switched off | OBS is open, but its remote control is switched off   | Close OBS and we will switch it on |

  @core @setup/no-backup-in-setup
  Scenario: No backup is taken in setup, as there is nothing to lose
    Given I have just installed ShowSteward
    When I bring everything across from Intermission V1 in setup
    Then everything from Intermission V1 is here
    And ShowSteward took no backup
