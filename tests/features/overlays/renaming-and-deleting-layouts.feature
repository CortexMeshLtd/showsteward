Feature: Renaming, copying and deleting layouts

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
    And the layout "Main" is the default

  @core @32d/layout-options-menu
  Scenario: Copying, another default and renaming
    Given I have the layout "Breaks", with:
      | widget     | Across | Down |
      | Chat       | 972    | 54   |
      | Text label | 48     | 900  |
    When I make a copy of the layout "Breaks"
    Then the layout "Breaks copy" has:
      | widget     | Across | Down |
      | Chat       | 972    | 54   |
      | Text label | 48     | 900  |
    And the address of "Breaks copy" ends in "/overlay/3"
    And nothing changes in OBS
    When I make the layout "Breaks" the default
    Then the layout "Breaks" is the default
    And nothing changes in OBS
    When I rename the layout "Breaks" to "Pauses"
    Then OBS has 1 source "ShowSteward Overlay: Pauses"
    And there is no source "ShowSteward Overlay: Breaks" in OBS
    And the address of "Pauses" ends in "/overlay/2"
    When I rename the source "ShowSteward Overlay: Pauses" to "My break screen" in OBS
    And I rename the layout "Pauses" to "Breaks"
    Then there is no layout "Pauses"
    And OBS has 1 source "My break screen"

  @screen @overlays/layout-changes-said
  Scenario: Renaming a layout
    Given I have the layout "Breaks" open
    When I choose "Rename…" in the menu of "Layout options"
    Then the page says "Viewers don't see this name. Its source in OBS takes it too."
    When I type "Main" in "Name"
    And I press "Rename"
    Then the page says 'There is already a layout called "Main".'
    When I type "Pauses" in "Name"
    And I press "Cancel"
    Then the layout "Breaks" is open
    When I choose "Rename…" in the menu of "Layout options"
    And I type "Pauses" in "Name"
    And I press "Rename"
    Then I am told "Renamed, in ShowSteward and in OBS"
    When I rename the source "ShowSteward Overlay: Pauses" to "My break screen" in OBS
    And I choose "Rename…" in the menu of "Layout options"
    And I type "Breaks" in "Name"
    And I press "Rename"
    Then I am told "Layout renamed"

  @screen @32d/rename-length-and-hint
  Scenario Outline: How long a layout's name can be
    Given I have the layout "Breaks" open
    When I choose "Rename…" in the menu of "Layout options"
    And I type a name of <typed> letters in "Name"
    Then "Name" has <held> letters
    And the count under "Name" says "<count>"

    Examples:
      | typed | held | count    |
      | 29    | 29   |          |
      | 30    | 30   | 30 of 40 |
      | 38    | 38   | 38 of 40 |
      | 40    | 40   | 40 of 40 |
      | 42    | 40   | 40 of 40 |

  @screen @overlays/default-is-not-deleted
  Scenario: What Layout options does
    Given I have the layout "Main" open
    When I open "Layout options"
    Then I can't press "Delete…", as "it is the default"
    And I can't press "Make this the default", as "it is already"
    When I open the layout "Breaks"
    And I choose "Duplicate" in the menu of "Layout options"
    Then I am told "Copied, with an address of its own. Its source goes into OBS when you give it a scene."
    And the layout "Breaks copy" is open
    When I open the layout "Breaks"
    And I choose "Make this the default" in the menu of "Layout options"
    Then I am told "Breaks is now the default layout. Nothing changes in OBS until a scene loses its own layout."

  @screen @overlays/delete-asks-first
  Scenario: Deleting a layout asks first, and can be undone
    Given I have the layout "Breaks" open
    When I choose "Delete…" in the menu of "Layout options"
    Then I am asked 'Delete "Breaks"?'
    And these say:
      | what                        | says                                                                                               |
      | BRB                         | Breaks' source comes out, and the default layout's, "ShowSteward Overlay: Main", goes in its place |
      | ShowSteward Overlay: Breaks | Deleted from OBS. Its address stops working.                                                       |
    When I answer "Keep it"
    Then the layout "Breaks" is open
    And ShowSteward isn't asked to do anything
    When I choose "Delete…" in the menu of "Layout options"
    And I answer "Delete layout"
    Then I am told "Breaks deleted. BRB now shows Main"
    When I undo "Breaks deleted. BRB now shows Main"
    Then I am told "Breaks is back"

  @screen @overlays/delete-says-obs-is-closed
  Scenario: Deleting a layout while OBS is closed
    Given I have the layout "Breaks" open
    When OBS closes
    And I choose "Delete…" in the menu of "Layout options"
    Then the page says "OBS isn't open"
    And the page says "BRB gets the default layout's source, and Breaks' source is deleted, when OBS next connects."
    When I answer "Delete layout"
    Then I am told "Breaks deleted. BRB changes when OBS opens"

  @core @overlays/layout-deleted
  Scenario: Deleting a layout and bringing it back
    Given the scene "BRB" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |
    And I have the layout "Breaks", with:
      | widget     | Across | Down |
      | Chat       | 972    | 54   |
      | Text label | 48     | 900  |
    When I delete the layout "Breaks"
    Then the scene "BRB" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
    And there is no source "ShowSteward Overlay: Breaks" in OBS
    When I undo "Breaks deleted"
    Then the layout "Breaks" has:
      | widget     | Across | Down |
      | Chat       | 972    | 54   |
      | Text label | 48     | 900  |
    And the address of "Breaks" ends in "/overlay/2"
    And the scene "BRB" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |
