Feature: Muting my microphone while the mixer is on

  Background:
    Given the mixer is on
    And the mixer stands in for these in OBS:
      | source        |
      | Mic/Aux       |
      | Desktop Audio |
    And viewers can hear "Microphone" at 80

  @core @90/mute-and-panic @mixer/louder-keeps-the-mute
  Scenario Outline: Every mute I have mutes the mixer, and turning me up doesn't undo it
    Given panic has these steps of my own:
      | step               | for     |
      | Mute an OBS source | Mic/Aux |
    When <I mute>
    Then viewers can't hear "Microphone"
    And "Microphone" is muted in the mixer
    And the source "Mic/Aux" is muted in OBS
    When I press "Louder" for "Microphone" on my deck
    Then viewers can't hear "Microphone"
    When <I unmute>
    Then viewers can hear "Microphone" at 85
    And the source "Mic/Aux" is muted in OBS

    Examples:
      | I mute                            | I unmute                          |
      | I press the hotkey for "Mute mic" | I press the hotkey for "Mute mic" |
      | I press "Mute mic" on my deck     | I press "Mute mic" on my deck     |
      | I set off panic                   | I undo panic                      |

  @core @mixer/computer-sound-muted-at-once
  Scenario: Muting my computer's sound mutes my programs, and gives back only what it muted
    Given "Game" is muted in the mixer
    And I add "Discord" to the mixer
    And I have the rule "Quiet", with:
      | what | is                   |
      | Step | Mute "Desktop Audio" |
    And I have the rule "Loud again", with:
      | what | is                     |
      | Step | Unmute "Desktop Audio" |
    When the rule "Quiet" runs
    Then "Discord" is muted in the mixer
    And "Music" isn't muted in the mixer
    When the rule "Loud again" runs
    Then "Discord" isn't muted in the mixer
    And "Game" is muted in the mixer

  @core @mixer/muted-stays-muted-when-off
  Scenario: Muted stays muted when the mixer goes off and on
    When I mute "Microphone" in the mixer
    And I turn off the mixer
    Then the source "Mic/Aux" is muted in OBS
    And I am told "The mixer is off. Your microphone stays muted in OBS, as you had muted it."
    When the source "Mic/Aux" isn't muted in OBS
    And I turn on the mixer
    Then viewers can hear "Microphone"
    When I turn off the mixer
    And the source "Mic/Aux" is muted in OBS
    And I turn on the mixer
    Then viewers can't hear "Microphone"
    And I am told "Your microphone was muted in OBS, so it's muted in the mixer too. Unmute it when you want to be heard."

  @core @mixer/muted-stays-muted-when-stopped
  Scenario: The mixer stops while I am muted
    When I mute "Microphone" in the mixer
    And the mixer's own program ends and can't start again
    And 2 seconds pass
    Then the source "Desktop Audio" isn't muted in OBS
    And the source "Mic/Aux" is muted in OBS

  @core @mixer/muted-stays-muted-after-a-crash
  Scenario: ShowSteward and the mixer crash while I am muted
    When I mute "Microphone" in the mixer
    And ShowSteward crashes
    And the mixer's own program ends
    And I start ShowSteward
    And 2 seconds pass
    Then the source "Desktop Audio" isn't muted in OBS
    And the source "Mic/Aux" is muted in OBS
    And "Microphone" is muted in the mixer
