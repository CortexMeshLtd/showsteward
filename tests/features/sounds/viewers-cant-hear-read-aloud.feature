Feature: I am told when viewers can't hear Read aloud

  Background:
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | Break  |        |
    And the scene on air is "Gaming"
    And I have the command "!tts", with:
      | what       | is              |
      | Read aloud | What they typed |

  @core @9k/overlay-closed-warning @sounds/overlay-open-again @sounds/overlay-closed-not-read
  Scenario: My overlay closes, a message is not read, and the warning goes once it is back
    When OBS closes
    Then Read aloud has the warning "My overlay isn't connected"
    When Kettle_Kat says "!tts hello" in chat
    Then viewers hear nothing
    And Activity says "Didn't read !tts from Kettle_Kat: the overlay isn't connected"
    When I press "Test in OBS"
    Then I am told "The overlay isn't connected, so OBS can't play the reading. Check the ShowSteward Overlay source in OBS."
    When OBS opens
    Then Read aloud has no warning

  @core @9k/overlay-muted-in-obs @sounds/unmute-overlay @sounds/leave-overlay-muted
  Scenario: I unmute my overlay from the page, or leave it muted until my next stream
    Given I am not live
    When the source "ShowSteward Overlay: Main" is muted in OBS
    Then Read aloud has the warning "My overlay is muted"
    When I press "Unmute it in OBS"
    Then the source "ShowSteward Overlay: Main" isn't muted in OBS
    And Read aloud has no warning
    When the source "ShowSteward Overlay: Main" is muted in OBS
    And I press "Leave it muted"
    Then Read aloud has no warning
    When my stream starts
    Then Read aloud has the warning "My overlay is muted"

  @core @sounds/overlay-muted-already
  Scenario: I am told of an overlay that was muted before ShowSteward started
    Given the source "ShowSteward Overlay: Main" is muted in OBS
    When ShowSteward restarts
    Then Read aloud has the warning "My overlay is muted"

  @core @9k/scene-without-overlay @sounds/add-overlay-to-scene
  Scenario: I give a scene without an overlay a layout from the page
    Given I have the layout "Gameplay"
    When I switch to the scene "Break"
    Then Read aloud has the warning "There is no overlay in Break"
    When I give the scene "Break" the layout "Gameplay"
    Then OBS has the scenes:
      | scene  | layout   |
      | Gaming | Main     |
      | Break  | Gameplay |
    And Read aloud has no warning

  @core @sounds/overlay-hidden-in-scene @sounds/scene-left-without-overlay
  Scenario: I am told when the overlay is hidden, and not about a scene I leave without one
    When the source "ShowSteward Overlay: Main" is hidden in the scene "Gaming"
    Then Read aloud has the warning "My overlay is hidden in Gaming"
    When the source "ShowSteward Overlay: Main" isn't hidden in the scene "Gaming"
    Then Read aloud has no warning
    When I switch to the scene "Break"
    And I press "Not for this scene"
    And I switch to the scene "Gaming"
    And I switch to the scene "Break"
    Then Read aloud has no warning
