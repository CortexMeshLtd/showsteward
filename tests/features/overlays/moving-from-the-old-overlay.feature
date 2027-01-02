Feature: Moving from the old overlay to a source for each layout

  Background:
    Given OBS has the scenes:
      | scene         | sources                        |
      | Gameplay      | ShowSteward Overlay            |
      | BRB           | ShowSteward Overlay, My camera |
      | Starting Soon | My alerts                      |
    And the source "My alerts" is my own, at the old overlay's address
    And I gave the scene "BRB" the layout "Breaks"

  @screen @32d/old-single-source-swapped
  Scenario: ShowSteward asks before it changes OBS, and only once
    When I open the Overlay layouts page
    Then I am asked "Give each layout its own source in OBS"
    And the list has:
      | Scene         | Has now                                                   | Will show |
      | Gameplay      | ShowSteward Overlay                                       | Main      |
      | BRB           | ShowSteward Overlay                                       | Breaks    |
      | Starting Soon | "My alerts", your own browser source with the old address | Main      |
    When I press "Not now"
    Then I am told "The old source keeps working"
    And ShowSteward isn't asked to change OBS
    When I go to another page and come back
    Then the page says 'Your scenes still share the one "ShowSteward Overlay" source. It keeps working and follows the scene, as before, so both sides of a fade show the same layout.'
    And I am not asked anything
    When I press "Scenes and address…"
    Then the page says 'Through the one "ShowSteward Overlay" source, for now'

  @screen @overlays/old-sources-swapped
  Scenario: Swapping the old source
    When I open the Overlay layouts page
    And I press "Swap them in OBS"
    Then the page says "Each layout has its own source"
    And the list has:
      | source                      | words                                               | mark     |
      | ShowSteward Overlay: Main   | Gameplay, and your own "My alerts" in Starting Soon | In place |
      | ShowSteward Overlay: Breaks | BRB                                                 | In place |
      | ShowSteward Overlay         | The old shared source, deleted from OBS             |          |

  @screen @overlays/old-sources-swap-waits
  Scenario: Choosing to swap while OBS is closed
    When I open the Overlay layouts page
    And OBS closes
    And I press "Swap when OBS opens"
    Then I am told "The sources are swapped when OBS opens"
    And the page says 'Each layout gets its own source when OBS opens. Until then the one "ShowSteward Overlay" source keeps working and follows the scene, as before.'

  @screen @overlays/scene-not-swapped
  Scenario: OBS refuses to swap one scene
    Given OBS refuses to change the scene "BRB"
    When I open the Overlay layouts page
    And I press "Swap them in OBS"
    Then "BRB" says 'ShowSteward could not swap the overlay in "BRB". OBS refused the request.'
    And "ShowSteward Overlay: Main" says "In place"
    And I can press "Try again"
    When I press "Close"
    Then the page says "BRB didn't get its layout's own source: ShowSteward could not swap the overlay in"

  @core @overlays/old-source-swapped
  Scenario: The old source follows my scenes until I swap it for each layout's own
    Given the source "ShowSteward Overlay" is at 50 in OBS
    And the scene "BRB" has:
      | source              | Across | Down | Width | Height |
      | ShowSteward Overlay | 160    | 90   | 1600  | 900    |
      | My camera           | 1210   | 610  | 640   | 360    |
    When I switch to the scene "BRB"
    Then the source "ShowSteward Overlay" shows the layout "Breaks"
    When I swap my old sources
    Then the scene "BRB" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |
      | My camera                   | 1210   | 610  | 640   | 360    |
    And OBS has the scenes:
      | scene         | layout | sources                                |
      | Gameplay      | Main   | ShowSteward Overlay: Main              |
      | BRB           | Breaks | ShowSteward Overlay: Breaks, My camera |
      | Starting Soon | Main   | My alerts                              |
    And the source "ShowSteward Overlay: Main" is at 50 in OBS
    And the source "ShowSteward Overlay: Breaks" is at 50 in OBS
    And there is no source "ShowSteward Overlay" in OBS
    And Diagnostics says:
      | check          | how it is |
      | overlay in OBS | passes    |

  @core @overlays/own-source-only-pointed
  Scenario: Swapping while OBS is closed only points my own browser source at its layout
    Given the scene "Starting Soon" has:
      | source    | Across | Down | Width | Height |
      | My alerts | 100    | 50   | 800   | 450    |
    And the scene "Gameplay" has:
      | source              | Across | Down | Width | Height |
      | ShowSteward Overlay | 160    | 90   | 1600  | 900    |
    When OBS closes
    And I swap my old sources
    And OBS opens
    Then OBS has the scenes:
      | scene         | layout | sources                                |
      | Gameplay      | Main   | ShowSteward Overlay: Main              |
      | BRB           | Breaks | ShowSteward Overlay: Breaks, My camera |
      | Starting Soon | Main   | My alerts                              |
    And the scene "Gameplay" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
    And the source "My alerts" shows the layout "Main"
    And the scene "Starting Soon" has:
      | source    | Across | Down | Width | Height |
      | My alerts | 100    | 50   | 800   | 450    |
