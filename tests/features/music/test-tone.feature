Feature: The music's test tone

  @core @36a/test-tone @music/tone-names-my-device @music/tone-leaves-paused-music
  Scenario: The tone shows that the music reaches my stream and me
    Given my music is in every scene in OBS
    And "Play to" is set to "Headphones (Arctis Nova 7)"
    And "First Light" is at 1:20
    When I press "Play a test tone"
    Then viewers can hear "a soft tone"
    And I can hear "a soft tone"
    And I am told 'The "ShowSteward Music" meter moved in OBS, so viewers would hear it.'
    And I am told "It was sent to Headphones (Arctis Nova 7). ShowSteward can't check your ears for you."
    When the tone has finished
    Then viewers can hear "First Light"
    And "First Light" is at 1:20
    When I press "Pause"
    And I choose "Listen through OBS monitoring"
    And I press "Play a test tone"
    Then viewers can hear "a soft tone"
    And I am told "It was sent to OBS's monitoring device. ShowSteward can't check your ears for you."
    And the music stays paused

  @core @music/why-tone-not-heard
  Scenario Outline: The tone says why viewers wouldn't hear the music
    Given the scene on air is "Gaming"
    And my music is in every scene in OBS
    But the music can't be heard on stream, as "<problem>"
    When I press "Play a test tone"
    Then I am told:
      | words |
      | <why> |

    Examples:
      | problem                                    | why                                                                                                                      |
      | OBS is closed                              | OBS is not connected. Open OBS, then try again.                                                                          |
      | it is not in OBS at all                    | "ShowSteward Music" is not in OBS yet. Press "Put it back" to add it.                                                    |
      | OBS has not loaded it                      | "ShowSteward Music" is in OBS, but OBS has not loaded it. Press Repair.                                                  |
      | it is in every scene except the one on air | "ShowSteward Music" is not in the scene on air ("Gaming"), so viewers don't hear it. Press "Add it there too" to add it. |
      | it is hidden in the scene on air           | "ShowSteward Music" is hidden in the scene on air ("Gaming"), so viewers don't hear it. Press Repair to show it.         |
      | it is muted in the OBS mixer               | "ShowSteward Music" is muted in the OBS mixer, so viewers don't hear it. Click its speaker in OBS.                       |
      | its slider is right down in OBS            | The "ShowSteward Music" meter did not move in OBS. Check that its slider in the OBS mixer is up.                         |
