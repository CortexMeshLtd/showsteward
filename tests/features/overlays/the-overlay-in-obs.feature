Feature: Getting the overlay into OBS, and keeping it there

  Background:
    Given OBS has the scenes:
      | scene      | layout |
      | Live Scene | Main   |
      | Interview  |        |
    And the scene on air is "Live Scene"

  @screen @3/add-overlay-to-scene @overlays/gift-test-plays-in-obs
  Scenario: From a scene with no overlay to a test alert in OBS
    Given "Demo in OBS" is off
    When I switch to the scene "Interview"
    And I press "Details" on "OBS"
    And I press "Give it a layout" on "OBS"
    And I choose "Main"
    Then the scene "Interview" has:
      | source                    | Across | Down | Width | Height |
      | ShowSteward Overlay: Main | 0      | 0    | 1920  | 1080   |
    And Diagnostics says:
      | check          | how it is |
      | overlay in OBS | passes    |
    When I open the layout "Main"
    And I press "Test"
    And I choose "Gift ×5"
    And I answer "Send test"
    Then viewers see "alexplays"
    And viewers can hear "the gift alert"
    And nothing is sent to Twitch

  @core @3/no-second-copy @3/renamed-source-stays-connected
  Scenario: ShowSteward knows its own overlay again
    When I give the scene "Live Scene" the layout "Main"
    Then the scene "Live Scene" has:
      | source                    |
      | ShowSteward Overlay: Main |
    And OBS has 1 source "ShowSteward Overlay: Main"
    When I rename the source "ShowSteward Overlay: Main" to "My alerts" in OBS
    And ShowSteward restarts
    Then the source "My alerts" shows the layout "Main"
    And the scene "Live Scene" has:
      | source    |
      | My alerts |
    When ShowSteward restarts on another port
    Then the address of "My alerts" has the new port
    And the source "My alerts" shows the layout "Main"

  @screen @real-overlay @3/overlay-updates-itself
  Scenario: A new ShowSteward updates the overlay by itself
    Given the overlay in OBS is from the ShowSteward before this one
    When the overlay hears of the new ShowSteward
    Then the overlay has loaded 1 more time
    When 10 seconds pass
    Then the overlay has loaded 0 more times

  @screen @real-overlay @overlays/update-waits-for-an-alert
  Scenario: The update waits until an alert is over
    Given the overlay in OBS is from the ShowSteward before this one
    And on stream, "a follow alert with 5 seconds to go" is showing
    When the overlay hears of the new ShowSteward
    And 4 seconds pass
    Then on stream, "a follow alert with 5 seconds to go" is showing
    And the overlay has loaded 0 more times
    When 1 second passes
    Then the overlay has loaded 1 more time

  @screen @real-overlay @overlays/update-keeps-what-stays
  Scenario: What stays on screen is still there after the update
    Given the overlay in OBS is from the ShowSteward before this one
    And on stream, "an animation that stays until I hide it" is showing
    When the overlay hears of the new ShowSteward
    Then the overlay has loaded 1 more time
    And on stream, "an animation that stays until I hide it" is showing

  @core @overlays/obs-opened-first
  Scenario: I open OBS before ShowSteward
    Given the overlay in OBS couldn't load, as ShowSteward was closed
    When I start ShowSteward
    And 20 seconds pass
    Then OBS was asked to load the overlay again 1 time
    When I send a test follow
    Then viewers see "SampleViewer"

  @core @overlays/obs-asked-once-to-load
  Scenario: OBS is asked to load the overlay only once each time it opens
    Given the overlay in OBS couldn't load, as ShowSteward was closed
    And the overlay in OBS never gets ready
    When I start ShowSteward
    And 20 seconds pass
    Then OBS was asked to load the overlay again 1 time
    When 2 minutes pass
    Then OBS was asked to load the overlay again 1 time
    And Diagnostics says:
      | check          | how it is | why                                                                                                                                                                                                        |
      | overlay in OBS | warns     | The ShowSteward Overlay is in "Live Scene", the scene on air, but its page has not loaded, so viewers will not see alerts. In OBS, select "ShowSteward Overlay: Main" and press Refresh under the preview. |
    When OBS closes
    And OBS opens
    And 2 minutes pass
    Then OBS was asked to load the overlay again 2 times

  @core @overlays/what-diagnostics-says-of-the-overlay
  Scenario Outline: What Diagnostics says about the overlay on air
    Given the scene "Nested" has:
      | source     |
      | Live Scene |
    When <what is so>
    Then Diagnostics says:
      | check   | how it is | why   | offers   |
      | <check> | <it is>   | <why> | <offers> |

    Examples:
      | what is so                                                                 | check          | it is  | why                                                                                                                                                                                                                | offers                        |
      | I switch to the scene "Live Scene"                                         | overlay in OBS | passes | The ShowSteward Overlay is in "Live Scene", the scene on air.                                                                                                                                                      |                               |
      | I switch to the scene "Nested"                                             | overlay in OBS | passes | The ShowSteward Overlay is in "Nested", the scene on air.                                                                                                                                                          |                               |
      | I switch to the scene "Interview"                                          | overlay in OBS | warns  | The ShowSteward Overlay is not in "Interview", the scene on air, so viewers will not see alerts there.                                                                                                             | Add the overlay to this scene |
      | the source "ShowSteward Overlay: Main" is hidden in the scene "Live Scene" | overlay in OBS | warns  | The ShowSteward Overlay is in "Live Scene", the scene on air, but it is hidden there, so viewers will not see alerts. Click the eye beside "ShowSteward Overlay: Main" in OBS to show it.                          |                               |
      | OBS stops loading web pages                                                | overlay in OBS | warns  | The ShowSteward Overlay is in "Live Scene", the scene on air, but OBS has stopped loading web pages, so viewers will not see alerts. Refresh in OBS doesn't help with this: OBS has to be closed and opened again. | Restart OBS                   |
      | OBS closes                                                                 | overlay in OBS | is off | Not connected to OBS, so ShowSteward cannot check the scene on air.                                                                                                                                                |                               |
      | the overlay in OBS gives its address as "none"                             | Overlay        | warns  | OBS's overlay page can't connect: it gave its address as none, not ShowSteward's own. Updating OBS may help                                                                                                        |                               |

  @screen @real-overlay @3/animation-effects-off
  Scenario: Windows' Animation effects being off changes nothing for viewers
    Given I have the widget "Chat"
    And "Animation effects" is off in Windows
    When I refresh the overlay in OBS
    And Kettle_Kat follows me
    Then on stream, "Kettle_Kat's follow alert" moves
    When Kettle_Kat says "hello" in chat
    Then on stream, "Chat" moves
