Feature: Remove what ShowSteward made in OBS

  Background:
    Given OBS has the scenes:
      | scene      |
      | Live Scene |
    And the scene on air is "Live Scene"
    And my assistant made these in OBS:
      | scene    | sources                                       | transition          |
      | Starting | overlay, text, picture                        | Swipe, after "Fade" |
      | Live     | overlay, Microphone 2, Webcam 2, game capture |                     |
      | Ending   | overlay, text, picture                        |                     |

  @core @overlays/remove-one-made-scene
  Scenario: Remove the scenes one at a time, and keep what is mine in them
    Given I added the source "My notes" to the scene "Starting"
    And I added the source "Webcam 2" to the scene "Live Scene"
    When I remove what ShowSteward made in "Ending"
    Then I am told 'Removed "Ending" from OBS.'
    And OBS has none of these:
      | what                    |
      | Ending                  |
      | the sources made for it |
    And the list "Made by ShowSteward" has:
      | scene    |
      | Starting |
      | Live     |
    When I remove what ShowSteward made in "Starting"
    And I answer "Keep it"
    Then the scene "Starting" has:
      | source   |
      | My notes |
      | overlay  |
      | text     |
      | picture  |
    When I remove what ShowSteward made in "Starting"
    And I answer "Remove anyway"
    Then the scene "Starting" has:
      | source   |
      | My notes |
    When I remove what ShowSteward made in "Live"
    And I answer "Remove anyway"
    Then there is no scene "Live"
    And the scene "Live Scene" has:
      | source   |
      | Webcam 2 |

  @core @overlays/removing-names-what-changed
  Scenario Outline: What I changed is named before anything goes
    Given <changed>
    When I remove what ShowSteward made in "<scene>"
    Then I am told '<named>'
    And nothing changes in OBS

    Examples:
      | changed                                                 | scene   | named                                                   |
      | I renamed the scene "Live" to "Playing" in OBS          | Playing | The scene "Live" was renamed "Playing".                 |
      | I deleted the source "Webcam 2" from the scene "Live"   | Live    | "Webcam 2" was taken out of "Live".                     |
      | I renamed the source "Webcam 2" to "Face" in OBS        | Live    | "Webcam 2" was renamed "Face".                          |
      | I added the source "Webcam 2" to the scene "Live Scene" | Live    | "Webcam 2" is also in "Live Scene" now; it stays there. |

  @core @72/undo-after-restart
  Scenario: Undo the whole build after a restart, once I have seen what is mine in it
    Given I added the source "My notes" to the scene "Live"
    And ShowSteward restarted
    When I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    Then I am asked:
      | why                             |
      | "My notes" was added to "Live". |
    When I answer "Keep it"
    Then nothing changes in OBS
    When OBS's transition is "Cut"
    And I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    Then I am asked:
      | why                                                                   |
      | The transition is "Cut" now, not "Swipe"; it would go back to "Fade". |
    And nothing changes in OBS
    When I answer "Undo anyway"
    Then there is no scene "Starting"
    And there is no scene "Ending"
    And the scene "Live" has:
      | source   |
      | My notes |
    And OBS's transition is "Fade"
    And the list "Made by ShowSteward" is empty

  @core @overlays/scene-on-air-is-not-removed
  Scenario: A scene viewers are watching is never removed
    When I switch to the scene "Live"
    And I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    Then I am told '"Live" is on air in OBS. Switch OBS to another scene first, then try again.'
    And nothing changes in OBS
    When I add the source "My notes" to the scene "Live"
    And I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    And I answer "Undo anyway"
    Then I am told '"Live" is on air in OBS. Switch OBS to another scene first, then try again.'
    And nothing changes in OBS

  @core @overlays/undo-in-another-scene-collection
  Scenario: OBS has another scene collection open
    Given the scenes were made in the scene collection "Streaming"
    When I switch to the scene collection "Recording"
    And I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    Then I am told 'This was made in the scene collection "Streaming". Open it in OBS first.'
    And nothing changes in OBS
