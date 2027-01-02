Feature: The Audio routing page

  @screen @36/audio-routing @36c/sound-devices-by-name @music/choose-how-i-listen @music/chosen-device-unplugged
  Scenario: Choosing how I hear the music, and how loud
    Given my settings are:
      | setting | is |
      | Stream  | 45 |
      | Listen  | 70 |
    And "Listen through OBS monitoring" is chosen
    And my computer has the sound devices "Speakers" and "Headphones (Arctis Nova 7)"
    When I open the Audio routing page
    Then I can't press "Play to"
    When I choose "Listen in ShowSteward"
    Then I can choose these for "Play to":
      | choice                     |
      | Speakers                   |
      | Headphones (Arctis Nova 7) |
      | Windows default device     |
    When I choose "Headphones (Arctis Nova 7)" for "Play to"
    And I set "Stream" to "0"
    Then my settings are:
      | setting | is                         |
      | Stream  | 0                          |
      | Listen  | 70                         |
      | Play to | Headphones (Arctis Nova 7) |
    When I unplug "Headphones (Arctis Nova 7)"
    And I go to another page and come back
    Then "Play to" says "Headphones (Arctis Nova 7) (not plugged in)"

  @screen @music/where-the-music-is @music/repair-is-offered @music/add-it-there-too @music/put-back-from-routing
  Scenario: The page says where the music is in OBS, and puts it right
    Given OBS has the scenes:
      | scene         | sources           |
      | Gameplay      | ShowSteward Music |
      | Starting soon | ShowSteward Music |
      | Ending        |                   |
    And OBS has not loaded "ShowSteward Music"
    When I open the Audio routing page
    Then the page says:
      | words                                               |
      | "ShowSteward Music" is in OBS but not connected     |
      | OBS hasn't opened it yet, so viewers hear no music. |
    When I press "Repair"
    Then the page says:
      | words                                                    |
      | "ShowSteward Music" is in OBS and connected              |
      | In the scenes "Gameplay" and "Starting soon".            |
      | It isn't in "Ending", so the music can't be heard there. |
    When I press "Add it there too"
    Then the page says 'In the scene "Gameplay" and 2 others.'
    And the page doesn't say "so the music can't be heard there"
    When I delete "ShowSteward Music" in OBS
    Then the page says '"ShowSteward Music" is missing from OBS'
    When I press "Put it back"
    Then the page says 'In the scene "Gameplay" and 2 others.'

  @screen @music/tone-not-heard
  Scenario: I didn't hear the test tone
    Given my music is in every scene in OBS
    And music is playing
    And I am on the Audio routing page
    When I press "Play a test tone"
    And 3 seconds pass
    Then the page says:
      | words                                   |
      | It reached OBS                          |
      | Music was paused and has started again. |
      | Did you hear it?                        |
    When I press "I didn't hear it"
    Then I am told 'Check the "Play to" device and the Listen slider'
    When OBS closes
    Then the page says "OBS isn't connected"
