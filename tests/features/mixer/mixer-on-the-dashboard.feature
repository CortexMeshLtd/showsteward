Feature: The Mixer panel on the dashboard

  @screen @mixer/says-what-is-lower @mixer/you-on-the-dashboard @mixer/renamed-on-the-panel @mixer/panel-shows-this-scene
  Scenario: The panel shows what can be heard now
    Given the mixer is on
    And the Mixer panel is on my dashboard
    And "Lower it while I talk" is on for "Game" and "Music"
    And "Google Chrome" is called "Browser" in the mixer
    And "Game" is at 30 in my headphones
    And "Microphone" is silent in "BRB" in the mixer
    When I scroll down to the Mixer panel
    And I speak
    Then the Mixer panel says:
      | words                                    |
      | You're talking: game and music are lower |
      | Browser                                  |
      | Mic                                      |
    When I press "You" on "Mixer"
    Then the Mixer panel has "Game" at 30
    When I switch to the scene "BRB"
    Then the Mixer panel says "Browser"
    And the Mixer panel doesn't say "Mic"

  @screen @mixer/stopped-on-the-dashboard
  Scenario: The dashboard says when the mixer has stopped
    Given the mixer is on
    And the Mixer panel is on my dashboard
    And the dashboard is open
    When the mixer's own program ends and can't start again
    Then the Mixer panel says "Stopped. OBS is using your microphone directly."
    And the dashboard says "The mixer stopped, so OBS is using your microphone directly"
    And I can press "Start it again"
