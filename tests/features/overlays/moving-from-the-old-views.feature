Feature: Moving from the older view sources

  Background:
    Given OBS has the scenes:
      | scene    | sources                      |
      | Gameplay |                              |
      | BRB      | ShowSteward: Chat, My camera |

  @screen @32d/old-views-swapped
  Scenario: The older view sources
    When I open the Overlay layouts page
    Then I am asked "Give each layout its own source in OBS"
    And the page says "Your views became layouts, but some of your scenes still have their old view sources."
    And "BRB" says "The view source for Chat"
    When I press "Not now"
    Then the page says "Some of your scenes still have their old view sources. They keep working, as before."
    And ShowSteward isn't asked to change OBS
    When I press "Hide this"
    Then I am told "Hidden. Layout options still has it."
    When I open "Layout options"
    Then I can press "Give each layout its own source…"

  @core @overlays/old-views-become-sources
  Scenario: Swapping the old view sources
    Given the scene "BRB" has:
      | source            | Across | Down | Width | Height |
      | ShowSteward: Chat | 160    | 90   | 1600  | 900    |
      | My camera         | 1210   | 610  | 640   | 360    |
    When I swap my old sources
    Then the scene "BRB" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Chat | 160    | 90   | 1600  | 900    |
      | My camera                 | 1210   | 610  | 640   | 360    |
    And there is no source "ShowSteward: Chat" in OBS
