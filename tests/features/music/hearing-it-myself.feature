Feature: How I hear the music

  @core @music/ways-to-listen @music/monitoring-left-alone
  Scenario: Choosing how I hear the music
    Given my music is in every scene in OBS
    And "Play to" is set to "Headphones (Arctis Nova 7)"
    And OBS's monitoring of "ShowSteward Music" is off
    And viewers can hear "First Light"
    When I choose "Listen through OBS monitoring"
    Then I can hear "First Light" only from "OBS's monitoring device"
    And viewers can hear "First Light"
    When I choose "Listen in ShowSteward"
    Then I can hear "First Light" only from "Headphones (Arctis Nova 7)"
    And OBS's monitoring of "ShowSteward Music" is off
    And viewers can hear "First Light"
    When I choose "Don't play it to me"
    Then I hear nothing
    And viewers can hear "First Light"

  @core @music/monitoring-i-had-on
  Scenario: Monitoring that I had switched on in OBS stays on
    Given my music is in every scene in OBS
    And OBS's monitoring of "ShowSteward Music" is on
    When I choose "Listen through OBS monitoring"
    And I choose "Listen in ShowSteward"
    Then OBS's monitoring of "ShowSteward Music" is on

  @core @music/headphones-gone @music/headphones-back
  Scenario: Unplugging my headphones doesn't stop the music
    Given "Play to" is set to "Headphones (Arctis Nova 7)"
    And "First Light" is playing
    When I unplug "Headphones (Arctis Nova 7)"
    Then I can hear "First Light" only from "my computer's default device"
    And I am warned "Headphones (Arctis Nova 7) is not connected, so you hear the music on your computer's default device. It goes back when you plug it in."
    When I plug in "Headphones (Arctis Nova 7)"
    Then I can hear "First Light" only from "Headphones (Arctis Nova 7)"
    And I am warned of nothing

  @core @music/own-player-will-not-open
  Scenario: I am told when I can't hear the music
    Given "Listen in ShowSteward" is chosen
    And ShowSteward's own player can't open
    When I play "First Light"
    And 30 seconds pass
    Then I am warned "ShowSteward's own player did not open, so you don't hear the music. Open ShowSteward's window, or listen through OBS monitoring."
    And viewers can hear "First Light"

  @core @real-sound @music/own-player-plays-after-the-end
  Scenario: Playing something after the music has ended in ShowSteward's own player
    Given OBS is closed
    And I listen to ShowSteward's own player
    And I have these songs:
      | song        | length |
      | Amber       | 0:20   |
      | First Light | 0:20   |
    And the music stops when the queue runs out
    And "Amber" is playing with nothing after it
    When "Amber" ends
    And 1 second passes
    Then I hear nothing
    When I play "First Light"
    Then I can hear "First Light" from 0:00
    When I set "Repeat" to "this track"
    And "First Light" ends
    Then I can hear "First Light" from 0:00

  @journey @36c/hidden-player-windows-closed
  Scenario: The music plays on with every window closed
    Given "Listen in ShowSteward" is chosen
    And "First Light" is playing
    When I close every window of ShowSteward
    And 1 minute passes
    Then I can hear "First Light" once, not twice
    When I open the dashboard
    Then I can hear "First Light" once, not twice
