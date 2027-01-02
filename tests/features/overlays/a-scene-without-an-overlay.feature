Feature: A scene with no overlay on air

  Background:
    Given OBS has the scenes:
      | scene     | layout |
      | Gameplay  | Main   |
      | Interview |        |
    And the scene on air is "Gameplay"

  @screen @32d/scene-without-overlay
  Scenario: The dashboard warns me, and I give the scene a layout
    Given on stream, "Chat highlight" says "hello"
    And the dashboard is open
    When I switch to the scene "Interview"
    Then the dashboard says 'No overlay in "Interview", the scene on air'
    And the Chat panel says "Not on stream: this scene has no overlay"
    When I press "Details" on "OBS"
    Then the OBS panel says "No overlay in the scene on air"
    When I press "Give it a layout" on "OBS"
    And I choose "Main"
    Then I am told "Interview now shows Main"
    And the page doesn't say 'No overlay in "Interview", the scene on air'
    And the page doesn't say "Not on stream: this scene has no overlay"
    And the OBS panel says "Overlay (Main) connected"
    And the page has no "Give it a layout"

  @core @overlays/alert-in-a-scene-without-overlay @overlays/real-follow-without-alerts
  Scenario: Alerts are listed as not shown until the scene has a layout
    When I switch to the scene "Interview"
    And Kettle_Kat follows me
    Then Activity says 'Not shown: "Interview" has no overlay'
    And nothing shows on stream
    When I give the scene "Interview" the layout "Main"
    And Rookwood follows me
    Then Rookwood's follow alert plays

  @core @overlays/scene-left-without-one
  Scenario: Scenes that are meant to have no overlay
    When I switch to the scene "Interview"
    Then ShowSteward warns about the scene "Interview", as "no overlay"
    When I leave the scene "Interview" without an overlay
    Then ShowSteward doesn't warn about the scene "Interview"
    And nothing changes in OBS
    When I delete the source "ShowSteward Overlay: Main" from the scene "Gameplay"
    And I switch to the scene "Gameplay"
    Then ShowSteward warns about the scene "Gameplay", as "taken out"
    And OBS has the scenes:
      | scene     | layout |
      | Gameplay  |        |
      | Interview |        |
    When I leave the scene "Gameplay" without an overlay
    And I switch to the scene "Interview"
    And I switch to the scene "Gameplay"
    Then ShowSteward doesn't warn about the scene "Interview"
    And ShowSteward doesn't warn about the scene "Gameplay"
    And OBS has the scenes:
      | scene     | layout |
      | Gameplay  |        |
      | Interview |        |

  @screen @overlays/overlay-deleted-on-air
  Scenario: Putting back an overlay I deleted from the scene on air
    When I open the dashboard
    And I delete the source "ShowSteward Overlay: Main" from the scene "Gameplay"
    Then the dashboard says '"ShowSteward Overlay: Main" was taken out of it in OBS. Alerts are skipped until it is back.'
    When I press "Put it back"
    Then the page says '"ShowSteward Overlay: Main" isn't in Gameplay any more'
    When I press "Put it back"
    Then I am told "Main is back in Gameplay"
    And the page doesn't say '"ShowSteward Overlay: Main" was taken out of it in OBS. Alerts are skipped until it is back.'
