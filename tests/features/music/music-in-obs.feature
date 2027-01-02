Feature: The music in OBS

  @core @36a/music-source-and-folders @36c/source-in-every-scene @music/never-added-by-itself @music/added-twice @music/removed-on-purpose
  Scenario: Adding the music to OBS, and taking it out again
    Given I have a playlist "Cosy building" with 3 songs
    And OBS has the scenes:
      | scene         | sources              |
      | Gameplay      | Webcam, Game capture |
      | Starting soon |                      |
      | Ending        | Webcam               |
    And OBS is closed
    When OBS opens
    Then I am warned '"ShowSteward Music" is missing from OBS'
    And nothing changes in OBS
    When I add "ShowSteward Music" to OBS
    Then OBS has the scenes:
      | scene         | sources                                 |
      | Gameplay      | Webcam, Game capture, ShowSteward Music |
      | Starting soon | ShowSteward Music                       |
      | Ending        | Webcam, ShowSteward Music               |
    And "ShowSteward Music" is small, at the bottom and locked in each, with a slider in OBS's mixer
    And nothing else in my scenes has changed
    And I am warned of nothing
    When I add "ShowSteward Music" to OBS
    Then I am told '"ShowSteward Music" is in all 3 of your scenes.'
    And nothing changes in OBS
    When I remove "ShowSteward Music" from OBS with ShowSteward
    Then I am told '"ShowSteward Music" was removed from OBS.'
    And I am warned of nothing

  @core @music/new-scene-asked-about @music/new-scene-answer
  Scenario: New scenes in OBS are asked about, once each
    Given I have a playlist "Cosy building" with 3 songs
    And my music is in every scene in OBS
    When I make the scene "Just chatting" in OBS
    Then I am asked 'New scene "Just chatting": add your music to it?'
    And the scene "Just chatting" has no "ShowSteward Music"
    When I answer "Add"
    Then the scene "Just chatting" has "ShowSteward Music"
    And I am not asked anything
    When I make the scene "Quiet corner" in OBS
    Then I am asked 'New scene "Quiet corner": add your music to it?'
    When I answer "Not in this scene"
    Then the scene "Quiet corner" has no "ShowSteward Music"
    And I am not asked anything

  @core @36c/source-renamed-in-obs @music/taken-out-of-scene @music/repair-puts-music-right
  Scenario: What I do to the music in OBS, and what Repair puts right
    Given OBS has the scenes:
      | scene  | sources           |
      | Gaming | ShowSteward Music |
      | Ending | ShowSteward Music |
    And the scene on air is "Ending"
    And OBS has not loaded "ShowSteward Music"
    When I press "Repair"
    And I play "First Light"
    Then viewers can hear "First Light"
    When the source "ShowSteward Music" is hidden in the scene "Gaming"
    And I press "Repair"
    Then the source "ShowSteward Music" isn't hidden in the scene "Gaming"
    When I take "ShowSteward Music" out of the scene "Gaming" in OBS
    Then I am warned '"ShowSteward Music" is missing from the scene "Gaming"'
    And the scene "Gaming" has no "ShowSteward Music"
    When I rename "ShowSteward Music" to "Tunes" in OBS
    Then viewers can hear "First Light"
    When I press "Play a test tone"
    Then I am told 'The "Tunes" meter moved in OBS, so viewers would hear it.'

  @core @40/music-source-deleted
  Scenario: Putting the music back after deleting it in OBS
    Given OBS has the scenes:
      | scene         | sources           |
      | Gaming        | ShowSteward Music |
      | Starting soon | ShowSteward Music |
      | Ending        |                   |
    And I said "Not in this scene" for "Ending"
    And the slider of "ShowSteward Music" is at "-12 dB" in OBS
    And Track 2 is off for "ShowSteward Music" in OBS
    When I delete "ShowSteward Music" in OBS
    And I press "Put it back"
    Then OBS has the scenes:
      | scene         | sources           |
      | Gaming        | ShowSteward Music |
      | Starting soon | ShowSteward Music |
      | Ending        |                   |
    And the slider of "ShowSteward Music" is at "-12 dB" in OBS
    And Track 2 is off for "ShowSteward Music" in OBS

  @core @music/name-already-taken
  Scenario: A source of my own with the same name is left alone
    Given OBS has a source of my own called "ShowSteward Music"
    When I add "ShowSteward Music" to OBS
    Then I am told:
      | words                                                                                                                                                                                     |
      | OBS already has a source or scene called "ShowSteward Music" that is not ShowSteward's music, and ShowSteward never changes what it did not make. Rename that one in OBS, then try again. |
    And nothing changes in OBS
