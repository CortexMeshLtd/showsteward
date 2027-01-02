Feature: How my voice sounds

  Background:
    Given the mixer is on

  @core @90/voices-and-fine-tune
  Scenario Outline: Choosing a voice
    Given my voice is "<before>"
    When I choose the voice "<voice>"
    Then the mixer has my microphone at:
      | what     | is         |
      | Richness | <richness> |
      | Treble   | <treble>   |
    And only my voice has changed for "Microphone"

    Examples:
      | before  | voice     | richness | treble |
      | Clear   | Natural   | 0%       | 0 dB   |
      | Clear   | Radio     | 60%      | +2 dB  |
      | Clear   | No change | 0%       | 0 dB   |
      | Natural | Clear     | 20%      | +3 dB  |

  @core @mixer/noise-and-breaths @mixer/richness-moves
  Scenario: Making a voice my own
    Given my voice is "Clear"
    When I set "Richness" to "75%"
    Then the mixer has my microphone at:
      | what            | is      |
      | Low cut         | 90 Hz   |
      | Bass            | −1.5 dB |
      | Middle          | +1.5 dB |
      | Treble          | +3 dB   |
      | Silence under   | −55 dB  |
      | Richness        | 75%     |
      | Soften S sounds | 40%     |
      | Evenness        | 50%     |
    When I turn off "Remove background noise"
    Then my microphone goes without "Remove background noise"
    And "Take out breaths" is on
    When I turn on "Remove background noise"
    And I turn off "Take out breaths"
    Then my microphone goes without "Take out breaths"
    And "Remove background noise" is on
    And my voice is "Clear"

  @core @90/hear-it-first
  Scenario: Hearing myself, and all that viewers hear, in my headphones only
    Given viewers can hear "Minecraft"
    And viewers can hear "Tidewater"
    When I press "Record 5 seconds and listen"
    And I speak
    And 5 seconds pass
    Then my words play in my headphones only
    When 5 seconds pass
    And I press "Play again"
    And I set "Richness" to "75%"
    Then the rest of the same words play with Richness at 75%
    When 5 seconds pass
    And I press "Preview mix"
    And 10 seconds pass
    Then 10 seconds of all that viewers heard play in my headphones only

  @core @mixer/stop-the-recording
  Scenario Outline: Stop ends it straight away
    Given I have listened to a recording of myself
    When I press "<button>"
    And I press "Stop"
    Then nothing is being recorded
    And nothing is played back

    Examples:
      | button                      |
      | Record 5 seconds and listen |
      | Play again                  |
      | Preview mix                 |

  @core @mixer/try-it-before-switching-on
  Scenario: Trying my microphone with the mixer off
    When I turn off the mixer
    Then the mixer is off
    When I press "Record 5 seconds and listen"
    And I speak
    And 5 seconds pass
    Then my words play in my headphones only
    And nothing changes in OBS
