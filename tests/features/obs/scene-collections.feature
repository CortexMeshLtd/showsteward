Feature: The scene menu follows OBS

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Main   |
    And the scene on air is "Gameplay"
    And OBS also has the scene collection "Charity", with:
      | scene    | layout |
      | Gameplay | Main   |
      | Totals   |        |

  @core @obs/scene-list-follows @obs/scene-switched-here
  Scenario: Scenes I add, rename, remove and choose
    When I add the scene "Raid" in OBS
    Then the scene menu has:
      | scene    |
      | Gameplay |
      | BRB      |
      | Raid     |
    When I rename the scene "BRB" to "Break" in OBS
    Then the scene menu has:
      | scene    |
      | Gameplay |
      | Break    |
      | Raid     |
    When I delete the scene "Raid" in OBS
    Then the scene menu has:
      | scene    |
      | Gameplay |
      | Break    |
    When I choose "Break" in the scene menu
    Then the scene on air is "Break"

  @core @2a/scene-collection-switch @obs/collection-keeps-its-layout
  Scenario: Each scene collection has its own scenes and layouts
    Given I have the layout "Totals"
    When I switch to the scene collection "Charity"
    Then the scene menu has:
      | scene    |
      | Gameplay |
      | Totals   |
    And Overlay layouts says:
      | scene    | layout               |
      | Gameplay | Main                 |
      | Totals   |                      |
      | BRB      | Main, not in OBS now |
    When I give the scene "Gameplay" the layout "Totals"
    And I switch to the scene collection "Main"
    Then Overlay layouts says:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Main   |

  @core @obs/quiet-during-collection-switch @obs/closes-during-collection-switch
  Scenario: OBS is left alone while it changes, even when it closes half way
    When OBS begins to change its scene collection
    And I choose "BRB" in the scene menu
    Then I am told "OBS is changing its scene collection or still starting. Try again in a moment."
    And OBS is asked for nothing until it has finished
    When OBS closes
    And OBS opens
    Then OBS is connected
    And the scene menu has:
      | scene    |
      | Gameplay |
      | BRB      |

  @by-hand @to-build @obs/real-collection-switch
  Scenario: The real OBS doesn't mind
    Given I am not live and my own OBS has two scene collections, one of them large
    When I switch between them a few times
    Then OBS doesn't crash or hang
    And the scene menu lists the right scenes each time
