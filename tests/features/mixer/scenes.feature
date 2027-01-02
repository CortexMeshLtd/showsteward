Feature: Which sounds are heard in which scene

  Background:
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
      | BRB      |
    And the scene on air is "Gameplay"
    And the mixer is on

  @core @90/heard-in-scenes
  Scenario: My microphone is silent while I'm away, even when OBS can't be reached
    Given viewers can hear "Minecraft"
    When I turn off "Microphone" for "BRB" in the mixer
    And I switch to the scene "BRB"
    Then viewers can't hear "Microphone"
    And the meter of "Microphone" is empty
    And viewers can hear "Minecraft"
    When I switch to the scene "Gameplay"
    Then viewers can hear "Microphone"
    When I switch to the scene "BRB"
    And OBS can't be reached
    And 5 seconds pass
    Then viewers can't hear "Microphone"
    And viewers can hear "Minecraft"

  @core @mixer/on-air-without-obs
  Scenario: I stay on air when ShowSteward loses touch with OBS
    Given viewers can hear "Microphone"
    And "Microphone" is silent in "BRB" in the mixer
    When OBS can't be reached
    And 5 seconds pass
    Then viewers can hear "Microphone"

  @core @mixer/new-scene-has-the-mix @mixer/mix-taken-out-of-a-scene
  Scenario: A new scene is never silent, and one that lost the mix gets it back
    When I add the scene "Raid" in OBS
    Then these are in "Raid":
      | source            |
      | ShowSteward Mix   |
      | ShowSteward Music |
    And I am not asked anything
    And every sound is on for "Raid" in the mixer
    When I delete ShowSteward Mix from "BRB" in OBS
    And I press "Put it in"
    Then ShowSteward Mix is in "BRB"
    And nothing changes in the scene "Gameplay"

  @core @mixer/another-scene-collection
  Scenario: The mixer comes along to another scene collection
    Given the scene collection "Charity" has its own microphone "Desk mic"
    When I switch to the scene collection "Charity"
    Then ShowSteward Mix is in every scene
    And the source "Desk mic" is muted in OBS
    When I turn off the mixer
    Then the source "Desk mic" isn't muted in OBS
    When I switch to the scene collection "Main"
    Then the source "Mic/Aux" isn't muted in OBS
