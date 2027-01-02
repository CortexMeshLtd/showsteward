Feature: Making a layout

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Main   |
      | Webcam   | Main   |

  @screen @overlays/new-layout-starts-with-alerts
  Scenario: What a new layout starts with
    When I add the scene "Interview" in OBS
    And I open the Overlay layouts page
    And I press "New layout"
    Then "Just Alerts" is chosen
    And I can press:
      | button             |
      | A copy of a layout |
      | An empty layout    |
    And "Name" has the words "Interview"
    And "Interview" is on
    And "Interview" says "No overlay yet. This layout's source goes in on top."
    When I turn on "BRB"
    Then "BRB" says "Shows Main now. Main's source comes out and this one goes in its place."

  @screen @overlays/layout-name-refused
  Scenario: Names a layout can't have, and one it can
    Given I have the layout "Main" open
    When I press "New layout"
    And I type "" in "Name"
    And I press "Create layout"
    Then the page says "Give the layout a name."
    When I type "Main" in "Name"
    And I press "Create layout"
    Then the page says 'There is already a layout called "Main".'
    When I type "main" in "Name"
    And I press "Create layout"
    Then the page says 'There is already a layout called "Main".'
    And ShowSteward isn't asked to do anything
    When I type "Spare" in "Name"
    And I press "Create layout"
    Then I am told "Spare created"
    And I am told "It isn't on any scene yet."

  @screen @overlays/new-layout-said
  Scenario: Making a layout for a scene while OBS is closed
    Given I have the layout "Main" open
    When OBS closes
    And I press "New layout"
    And I type "Breaks" in "Name"
    And I turn on "BRB"
    And I press "Create layout"
    Then I am told "Breaks created"
    And I am told "Its source goes into BRB when OBS next connects."

  @screen @32d/new-layout-breaks
  Scenario: Making a layout for my break scene
    Given the scene "BRB" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
    When I open the Overlay layouts page
    And I press "New layout"
    And I choose "An empty layout"
    And I type "Breaks" in "Name"
    And I turn on "BRB"
    And I press "Create and add to 1 scene"
    Then I am told "Breaks created"
    And I am told "Its source was added to the BRB scene in OBS."
    And the layout "Breaks" is open
    And the address of "Breaks" ends in "/overlay/2"
    And OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
      | Webcam   | Main   |
    And the scene "BRB" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |

  @core @overlays/what-a-new-layout-holds
  Scenario: What each kind of new layout has in it
    Given I have the layout "Main", with:
      | widget   |
      | Alerts   |
      | Chat     |
      | Goal bar |
      | Effects  |
    When I make the layout "Breaks", with:
      | what       | is          |
      | Start with | Just Alerts |
    Then the layout "Breaks" has:
      | widget  |
      | Alerts  |
      | Effects |
    When I make the layout "Pauses", with:
      | what       | is             |
      | Start with | A copy of Main |
    Then the layout "Pauses" has:
      | widget   |
      | Alerts   |
      | Chat     |
      | Goal bar |
      | Effects  |
    When I make the layout "Spare", with:
      | what       | is              |
      | Start with | An empty layout |
    Then the layout "Spare" has:
      | widget  |
      | Effects |
    And the address of "Spare" ends in "/overlay/4"
    And nothing changes in OBS

  @core @overlays/new-source-is-as-loud @overlays/added-to-one-layout-only
  Scenario: Every layout is as loud as the others, and has its own widgets
    Given the source "ShowSteward Overlay: Main" is at 50 in OBS
    And my own browser source "My overlay" shows the layout "Main" in the scene "Webcam"
    When I make the layout "Breaks", with:
      | what       | is              |
      | Start with | An empty layout |
      | Show it on | BRB             |
    Then the source "ShowSteward Overlay: Breaks" is at 50 in OBS
    When the source "ShowSteward Overlay: Main" is at 80 in OBS
    Then the source "ShowSteward Overlay: Breaks" is at 80 in OBS
    And the source "My overlay" is at 100 in OBS
    When I add the widget "Text label" to the layout "Breaks"
    Then on stream, the layout "Breaks" has:
      | widget     |
      | Text label |
    And there is no "Text label" in the layout "Main"

  @screen @overlays/most-layouts
  Scenario: There is room for 32 layouts
    Given I have as many "layouts" as there can be
    When I open the Overlay layouts page
    Then I can't press "New layout", as "You can have up to 32 layouts."
