Feature: Putting right what was changed in OBS

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
      | Webcam   |        |
    And the scene on air is "Gameplay"
    And "Demo in OBS" is off

  @screen @32d/address-and-source @32d/text-label-in-breaks
  Scenario: Where a layout is in OBS
    Given there is no "Alerts" in the layout "Breaks"
    When I open the layout "Breaks"
    And I add the widget "Text label"
    Then the preview shows "Text: Your words here"
    And the page says "Not showing at the moment. It has no Alerts element, so no alerts play while it's on."
    And the list "Shows on" has:
      | scene |
      | BRB   |
    When I press "Scenes and address…"
    Then the page says "ShowSteward Overlay: Breaks"
    And "BRB" says "In place"
    When I press "Copy"
    Then I am told "Breaks' address copied"
    And I have copied the address of the layout "Breaks"
    When my own browser source "My overlay" shows the layout "Breaks" in the scene "Webcam"
    Then "Webcam" says "Added by you"
    And ShowSteward isn't asked to change OBS
    When OBS closes
    Then the page says:
      | words                                         |
      | OBS isn't open                                |
      | Its source is checked when OBS next connects. |
    And I can press "Copy"

  @screen @overlays/what-is-wrong-with-the-source
  Scenario Outline: What was changed in OBS shows at once, and is put right
    Given I have the layout "Breaks" open
    When I open "Scenes and address…"
    And <what is so>
    And 1 second passes
    Then the page says "<words>"
    When I press "<press>"
    Then I am told "<told>"

    Examples:
      | what is so                                                             | words                               | press        | told                   |
      | the source "ShowSteward Overlay: Breaks" is hidden in the scene "BRB"  | Hidden                              | Show it      | Shown again in BRB     |
      | I delete the source "ShowSteward Overlay: Breaks" from the scene "BRB" | Taken out of the scene in OBS today | Put it back  | Put back in BRB        |
      | I delete the source "ShowSteward Overlay: Breaks" from the scene "BRB" | Taken out of the scene in OBS today | Leave it out | BRB now has no overlay |
      | the source "ShowSteward Overlay: Breaks" is muted in OBS               | Muted in the OBS mixer              | Unmute it    | Unmuted in OBS         |
      | the overlay in OBS stops answering                                     | Not answering                       | Reload it    | Reloaded in OBS        |

  @core @overlays/source-put-right
  Scenario: Putting a layout's source right from ShowSteward
    Given the scene "BRB" has:
      | source                      |
      | My camera                   |
      | ShowSteward Overlay: Breaks |
    When the source "ShowSteward Overlay: Breaks" is hidden in the scene "BRB"
    And I choose "Show it" for "Breaks"
    Then the source "ShowSteward Overlay: Breaks" isn't hidden in the scene "BRB"
    When I delete the source "ShowSteward Overlay: Breaks" from the scene "BRB"
    And I choose "Put it back" for "Breaks"
    Then the scene "BRB" has:
      | source                      |
      | ShowSteward Overlay: Breaks |
      | My camera                   |
    When the source "ShowSteward Overlay: Breaks" is muted in OBS
    And I choose "Unmute it" for "Breaks"
    Then the source "ShowSteward Overlay: Breaks" isn't muted in OBS
    When the overlay in OBS stops answering
    And I choose "Reload it" for "Breaks"
    Then OBS was asked to load the overlay again 1 time

  @screen @32d/main-source-put-back
  Scenario: Overlay layouts says how a layout is doing in OBS
    Given I have the layout "Main" open
    When I delete the source "ShowSteward Overlay: Main" from the scene "Gameplay"
    Then the page says:
      | words                                                                                     |
      | Not showing at the moment: its source was taken out of Gameplay. Press Put it back above. |
      | Taken out of Gameplay                                                                     |
    When I press "Put it back"
    Then the page doesn't say "Taken out of Gameplay"
    And the page says "Showing in OBS now, so changes appear straight away."
    When the overlay in OBS stops answering
    Then the page says "Not answering"
    And I can press "Reload it"
    When I open the layout "Breaks"
    Then the green dot is on "Main"
    When I switch to the scene "BRB"
    Then the green dot is on "Breaks"
    And the page says "Showing in OBS now, so changes appear straight away."

  @screen @32d/two-layouts-in-one-scene
  Scenario Outline: A scene has two layouts in it
    When I open the OBS page
    And I add the source "ShowSteward Overlay: Breaks" to the scene "Gameplay"
    Then the page says:
      | words                                          |
      | "Gameplay" has two layouts' sources            |
      | Both draw on stream; alerts play only on Main. |
    When I press "<press>"
    Then I am told "<told>"

    Examples:
      | press            | told                                     |
      | Keep both        | Both kept. Not asked again for Gameplay. |
      | Take Breaks' out | Breaks' source taken out of Gameplay     |

  @core @overlays/alerts-on-the-scenes-own-layout @overlays/both-layouts-kept
  Scenario: With two layouts in a scene, alerts play on its own
    Given I have the layout "Breaks", with:
      | widget |
      | Alerts |
    When I add the source "ShowSteward Overlay: Breaks" to the scene "Gameplay"
    Then ShowSteward warns about the scene "Gameplay", as "two layouts"
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays in the layout "Main" only
    When I choose "Keep both" for "Gameplay"
    And I add the source "ShowSteward Overlay: Main" to the scene "BRB"
    Then ShowSteward doesn't warn about the scene "Gameplay"
    And ShowSteward warns about the scene "BRB", as "two layouts"
    When I choose "Take Main's out" for "BRB"
    Then OBS has the scenes:
      | scene    | sources                                                |
      | Gameplay | ShowSteward Overlay: Breaks, ShowSteward Overlay: Main |
      | BRB      | ShowSteward Overlay: Breaks                            |
      | Webcam   |                                                        |
