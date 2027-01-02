Feature: Putting ShowSteward into my scenes

  @screen @46/sources-into-scenes
  Scenario: The overlay and the music go into the scenes I tick
    Given OBS has the scenes:
      | scene         |
      | Starting Soon |
      | Live Scene    |
      | BRB           |
    And I am on "Add ShowSteward to your scenes" in setup
    And these are ticked:
      | scene      |
      | Live Scene |
      | BRB        |
    When I press "Add to 2 scenes"
    Then OBS has the scenes:
      | scene         | sources                                      |
      | Starting Soon |                                              |
      | Live Scene    | ShowSteward Overlay: Main, ShowSteward Music |
      | BRB           | ShowSteward Overlay: Main, ShowSteward Music |
    And the page says "ShowSteward Overlay: Main and ShowSteward Music are connected and responding."

  @screen @obs/scenes-from-the-old-app
  Scenario: My scenes have the old app's overlay
    Given V1's pages are in 4 scenes in OBS
    And I brought everything across from Intermission V1
    When I open "Add ShowSteward to your scenes" in setup
    Then the page says:
      | words                                                          |
      | Your overlay is already in the 4 scenes where V1's pages were. |
      | ShowSteward Music, in 4 scenes                                 |
    And I can press "Add music to 4 scenes"

  @screen @obs/setup-names-what-is-missing @obs/setup-test-alert-said @obs/setup-add-widgets @obs/setup-step-finished
  Scenario: The last OBS page puts things right, tries them and finishes the step
    Given OBS has the scenes:
      | scene      | sources                   |
      | Live Scene | ShowSteward Overlay: Main |
    And my overlay is open in OBS
    When I open "the last OBS page" in setup
    Then the page says:
      | words                                   |
      | ShowSteward Music is not in Live Scene. |
      | Just alerts to start                    |
    When I press "Repair the sources"
    Then I am told "Sources repaired"
    And the page doesn't say "ShowSteward Music is not in Live Scene."
    When I press "Send a test alert"
    Then I am told "Test alert sent. Look at the OBS preview."
    When I press "Add widgets"
    Then the Overlay layouts page opens
    When I open "the last OBS page" in setup
    And I press "Continue"
    Then the OBS step of setup is finished

  @screen @obs/scenes-that-have-it-already
  Scenario: Going back doesn't add anything twice
    Given OBS has the scenes:
      | scene      | sources                                      |
      | Live Scene | ShowSteward Overlay: Main, ShowSteward Music |
      | BRB        | ShowSteward Overlay: Main, ShowSteward Music |
    When I open "Add ShowSteward to your scenes" in setup
    Then the list "Already have your overlay" has:
      | scene      | what it has              |
      | Live Scene | Layout Main · with music |
      | BRB        | Layout Main · with music |
    When I press "Continue"
    Then ShowSteward isn't asked to do anything

  @screen @46/nothing-in-obs-and-closing
  Scenario: Leaving OBS for later
    Given ShowSteward is in none of my scenes
    When I open "the last OBS page" in setup
    Then the page says "ShowSteward is not in any of your scenes yet"
    When I press "Choose scenes"
    Then "Add ShowSteward to your scenes" opens
    When I open "the last OBS page" in setup
    And I press "Continue"
    Then the OBS step of setup is not finished
