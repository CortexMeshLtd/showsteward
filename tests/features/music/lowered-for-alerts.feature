Feature: The music makes room for alerts

  @core @9t/alerts-lower-music @music/alerts-leave-music-alone @music/hold-to-lower
  Scenario Outline: An alert and my own key, with "Lower music during alerts" <setting>
    Given my settings are:
      | setting                   | is        |
      | Lower music during alerts | <setting> |
      | Lower it by               | 30%       |
    And the follow alert has:
      | what  | is    |
      | Sound | Chime |
    And music is playing
    And the music is at 50
    When Kettle_Kat follows me
    Then viewers can hear "Chime"
    And the music is at <during the alert>
    When Kettle_Kat's follow alert finishes
    Then the music is at 50
    When I hold down "Hold to lower music"
    Then the music is at 35
    When I let go of "Hold to lower music"
    Then the music is at 50

    Examples:
      | setting | during the alert |
      | on      | 35               |
      | off     | 50               |

  @core @music/overlapping-alerts @music/track-starts-lowered
  Scenario: The music stays down until the last alert is over, a new track too
    Given my settings are:
      | setting                   | is  |
      | Lower music during alerts | on  |
      | Lower it by               | 30% |
    And alerts have a sound, and may play together
    And "First Light" is playing
    And the music is at 50
    And up next are:
      | song        |
      | Second Wind |
    When "First Light" has 5 seconds left
    And Kettle_Kat follows me
    And 2 seconds pass
    And SubSam subscribes at tier 1
    And "First Light" ends
    Then viewers can hear "Second Wind" at 35
    When Kettle_Kat's follow alert finishes
    Then the music is at 35
    When SubSam's sub alert finishes
    Then the music is at 50

  @core @music/older-lowering-choice-kept @music/old-radio-setting
  Scenario: What I chose in an older ShowSteward
    Given in an older ShowSteward I chose:
      | what                                | is    |
      | Lowering the music, in Taking turns | off   |
      | When the queue runs out             | radio |
    And I have played "Second Wind"
    And "First Light" is playing with nothing after it
    When I start ShowSteward
    Then "Lower music during alerts" is off
    When I press "Play"
    And "First Light" ends
    Then another song from my library is playing
