Feature: I am told when viewers can't hear my music

  Background:
    Given music is playing
    And OBS has the scenes:
      | scene         | sources           |
      | Gameplay      | ShowSteward Music |
      | Starting soon | ShowSteward Music |
      | Ending        |                   |
    And I said "Not in this scene" for "Ending"

  @screen @music/warned-when-deleted @music/put-back-says-what-it-does @music/back-in-place @music/put-back-failed
  Scenario: The dashboard warns me that the music has gone, and puts it back
    Given my overlay is open in OBS
    And the slider of "ShowSteward Music" is at "-12 dB" in OBS
    And the dashboard is open
    When I delete "ShowSteward Music" in OBS
    Then the dashboard says '"ShowSteward Music" is missing from OBS'
    And the dashboard says "Music can't reach your stream until it's back."
    And the dashboard says "1 to look at"
    When I press "Put it back"
    Then the page says:
      | words                                                                 |
      | Add a browser source called ShowSteward Music to the scenes it was in |
      | Set its mixer volume to where it was (−12 dB)                         |
    And ShowSteward isn't asked to do anything
    When OBS closes
    And I press "Put it back" in the question
    Then I am told "OBS is not open. Open OBS. ShowSteward connects by itself when it starts."
    When OBS opens
    And I press "Put it back" in the question
    Then the page says "Back in place"
    And the dashboard doesn't say '"ShowSteward Music" is missing from OBS'

  @screen @music/library-warns-too @music/library-names-silent-scenes @music/library-put-back-keeps-my-choice @music/library-quiet-once-removed
  Scenario: The music library names the scenes that are silent
    Given I took "ShowSteward Music" out of the scene "Gameplay" in OBS
    When I open the Library page
    Then the page says:
      | words                                                      |
      | "ShowSteward Music" isn't in every scene                   |
      | It isn't in "Gameplay", so the music can't be heard there. |
    When I press "Put it back"
    Then the scene "Gameplay" has "ShowSteward Music"
    And the scene "Ending" has no "ShowSteward Music"
    And the page doesn't say "isn't in every scene"
    When I delete "ShowSteward Music" in OBS
    Then the page says:
      | words                                                                                                                                           |
      | Music can't reach your stream                                                                                                                   |
      | The "ShowSteward Music" source isn't in any of your scenes ("Gameplay", "Starting soon", "Ending"), so viewers hear nothing. You still hear it. |
    And I can press:
      | button             |
      | Put it back        |
      | Open Audio routing |
    And the page doesn't say "Playing on stream"
    When I press "Put it back"
    And I remove "ShowSteward Music" from OBS with ShowSteward
    Then the page doesn't say "Music can't reach your stream"
    And the page doesn't say "Playing on stream"

  @screen @music/no-warning-when-not-sent
  Scenario: No warning when I don't miss the music in OBS
    Given "Send music to stream" is off
    And the dashboard is open
    When I delete "ShowSteward Music" in OBS
    Then the dashboard doesn't say '"ShowSteward Music" is missing from OBS'
    When I open the Audio routing page
    And I turn on "Send music to stream"
    Then the dashboard says '"ShowSteward Music" is missing from OBS'
    When I open the dashboard
    And I press "Put it back"
    And I press "Put it back" in the question
    And I remove "ShowSteward Music" from OBS with ShowSteward
    Then the dashboard doesn't say '"ShowSteward Music" is missing from OBS'
