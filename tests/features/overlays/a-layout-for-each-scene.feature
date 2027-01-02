Feature: Choosing which scenes a layout shows on

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
      | Webcam   | Main   |
    And the layout "Main" is the default

  @screen @32d/choose-scenes-for-breaks
  Scenario: Giving a layout another scene
    Given I have the layout "Breaks" open
    When I press "Choose scenes…"
    Then "Webcam" says "Shows Main, the default"
    When I turn on "Webcam"
    Then "Webcam" says "Shows Main now. Main's source comes out and this one goes in its place."
    When I add the scene "Credits" in OBS
    Then "Webcam" is on
    When I press "Save and change 1 scene in OBS"
    Then I am told "Breaks now shows on 2 scenes"
    And the list "Shows on" has:
      | scene  |
      | BRB    |
      | Webcam |

  @screen @32d/choose-scenes-for-main
  Scenario: Choosing scenes for the default layout
    Given I have the layout "Main" open
    When I press "Choose scenes…"
    Then the page says "Main is the default layout. A scene gets it when it loses its own: when you untick it on another layout, or that layout is deleted."
    And "BRB" says "Shows Breaks"
    When I turn on "BRB"
    Then "BRB" says "Shows Breaks now. Breaks' source comes out and this one goes in its place. Breaks will then have no scenes."

  @core @overlays/nothing-else-in-the-scene
  Scenario: Only the layout's own source changes in a scene
    Given the scene "Webcam" has:
      | source                    | Across | Down | Width | Height |
      | Camera frame              | 1200   | 600  | 660   | 380    |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
      | My camera                 | 1210   | 610  | 640   | 360    |
    When I give the scene "Webcam" the layout "Breaks"
    Then the scene "Webcam" has:
      | source                      | Across | Down | Width | Height |
      | Camera frame                | 1200   | 600  | 660   | 380    |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |
      | My camera                   | 1210   | 610  | 640   | 360    |
    And OBS has 1 source "ShowSteward Overlay: Breaks"
    When I choose these scenes for the layout "Breaks":
      | scene |
      | BRB   |
    Then the scene "Webcam" has:
      | source                    | Across | Down | Width | Height |
      | Camera frame              | 1200   | 600  | 660   | 380    |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
      | My camera                 | 1210   | 610  | 640   | 360    |
    When I choose these scenes for the layout "Main":
      | scene    |
      | Gameplay |
      | BRB      |
    Then OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Main   |
      | Webcam   |        |
    And the scene "Webcam" has:
      | source       | Across | Down | Width | Height |
      | Camera frame | 1200   | 600  | 660   | 380    |
      | My camera    | 1210   | 610  | 640   | 360    |

  @core @32d/renamed-and-new-scenes
  Scenario: Scenes I rename and add in OBS
    When I rename the scene "BRB" to "Back soon" in OBS
    And I add the scene "Interview" in OBS
    And I add the source "My camera" to the scene "Interview"
    Then ShowSteward lists the scenes:
      | scene     | shows      |
      | Gameplay  | Main       |
      | Back soon | Breaks     |
      | Webcam    | Main       |
      | Interview | No overlay |
    And the scene "Interview" has:
      | source    |
      | My camera |
    When I give the scene "Interview" the layout "Breaks"
    Then the scene "Interview" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 0      | 0    | 1920  | 1080   |
      | My camera                   | 0      | 0    | 640   | 360    |
    When I add the scene "Starting Soon" in OBS
    And I add the source "Back soon" to the scene "Starting Soon"
    Then ShowSteward lists the scenes:
      | scene         | shows                     |
      | Starting Soon | Breaks, through Back soon |
    And the scene "Starting Soon" has:
      | source    |
      | Back soon |

  @core @overlays/layout-moved-to-another-scene
  Scenario: A layout moved to another scene keeps what I did to its source
    Given the source "ShowSteward Overlay: Breaks" is at 50 in OBS
    And the source "ShowSteward Overlay: Breaks" has the filter "Colour Correction"
    When I choose these scenes for the layout "Breaks":
      | scene  |
      | Webcam |
    Then OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Main   |
      | Webcam   | Breaks |
    And the source "ShowSteward Overlay: Breaks" is at 50 in OBS
    And the source "ShowSteward Overlay: Breaks" has the filter "Colour Correction"

  @core @32d/own-source-same-address
  Scenario: A browser source of my own is pointed at the scene's new layout
    Given my own browser source "My overlay" shows the layout "Breaks" in the scene "Stream room"
    When I give the scene "Stream room" the layout "Main"
    Then the source "My overlay" shows the layout "Main"
    And the address of "My overlay" ends in "/overlay/1"
    And the scene "Stream room" has:
      | source     |
      | My overlay |

  @screen @overlays/scenes-while-obs-closed
  Scenario: Choosing scenes while OBS is closed
    Given I have the layout "Breaks" open
    When OBS closes
    And I press "Choose scenes…"
    Then the page says "OBS isn't open"
    And the list has:
      | scene    |
      | BRB      |
      | Gameplay |
      | Webcam   |
    And I can press "Save"
    When I turn on "Webcam"
    And I press "Save for when OBS opens"
    Then I am told "Webcam changes when OBS opens."

  @core @32d/delete-with-obs-closed
  Scenario: What I change while OBS is closed is done when it opens
    Given the scene "Webcam" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
    When OBS closes
    And I give the scene "Webcam" the layout "Breaks"
    And I make the layout "Pauses", with:
      | what       | is              |
      | Start with | An empty layout |
      | Show it on | BRB             |
    And OBS opens
    Then OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Pauses |
      | Webcam   | Breaks |
    And the scene "Webcam" has:
      | source                      | Across | Down | Width | Height |
      | ShowSteward Overlay: Breaks | 160    | 90   | 1600  | 900    |
    When OBS closes
    And I delete the layout "Breaks"
    Then there is no layout "Breaks"
    And the address "/overlay/2" shows the layout "Main"
    When OBS opens
    Then the scene "Webcam" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 160    | 90   | 1600  | 900    |
    And there is no source "ShowSteward Overlay: Breaks" in OBS

  @core @overlays/obs-was-not-ready
  Scenario: OBS isn't ready for the change
    Given OBS refuses, as "OBS is not ready to perform the request"
    When I give the scene "Webcam" the layout "Breaks"
    Then ShowSteward doesn't warn about the scene "Webcam"
    When OBS answers again
    And 30 seconds pass
    Then the scene "Webcam" has:
      | source                      |
      | ShowSteward Overlay: Breaks |
    And ShowSteward doesn't warn about the scene "Webcam"

  @screen @32d/deleted-scene-forgotten
  Scenario: Forgetting a scene I deleted in OBS
    Given I have the layout "Breaks" open
    When the scene "BRB" is deleted in OBS
    And I press "Choose scenes…"
    Then "BRB" says "Not in this OBS scene collection."
    When I turn on "Webcam"
    And I press "Forget it" on "BRB"
    Then I am told "BRB removed from this layout"
    And "BRB" isn't in the list
    And "Webcam" is on
