Feature: The overlay in my real OBS and my real chat

  @by-hand @to-build @overlays/scene-chosen-in-a-real-obs
  Scenario: Giving scenes a layout, and deleting one, in my real OBS
    Given two scenes in my real OBS show Main, with other sources round it, and a third has no overlay
    And one of them has a browser source I added myself
    When I give the first scene the layout Breaks
    Then Breaks' source is where Main's was
    And nothing else in the scene has moved
    When I move Main's slider in OBS's Audio Mixer
    Then Breaks' slider moves with it
    And the slider of the browser source I added myself doesn't
    When I close OBS, give the third scene to Breaks and open OBS
    Then Breaks' source is in that scene
    When I close OBS, delete Breaks and open OBS
    Then the first and the third scene have the default layout's source
    And Breaks' source is gone from OBS

  @by-hand @to-build @overlays/a-real-fade
  Scenario: Changing scene in my real OBS, with an alert in each
    Given my real OBS fades between "Gameplay", which shows Main, and "BRB", which shows Breaks
    And Main and Breaks both have Alerts
    When I switch to the scene "BRB"
    Then one side of the fade shows Main and the other shows Breaks
    And nothing blinks or jumps
    When I send a test follow
    Then I hear its sound once, and the alert shows only in "BRB"
    And the meter of "ShowSteward Overlay: Breaks" moves in the Audio Mixer while it plays
    When I switch to the scene "Gameplay"
    And I send a test follow
    Then I hear its sound once, and the alert shows only in "Gameplay"
    And the meter of "ShowSteward Overlay: Main" moves in the Audio Mixer while it plays

  @by-hand @to-build @overlays/demo-in-a-real-obs
  Scenario: The demo in my real OBS
    Given my real OBS is open and I am not live
    And a layout in another scene has a poll, a prediction, a hype train bar, a goal bar and a giveaway
    When I open that layout in Overlay layouts
    Then OBS goes to its scene and the layout plays there, without a sound
    And each widget is in the same place, at the same size and in the same look in both
    When I go to another page
    Then OBS goes back to the scene it was on

  @by-hand @to-build @overlays/real-twitch-badges
  Scenario: Twitch's own pictures, and Test mode, in my real chat
    Given I am signed in to Twitch
    And my overlay is open in OBS
    When I send "Chat burst" from "Test", and someone really cheers in chat
    Then tin_can_tom's Sub and alexplays's VIP are Twitch's own badge pictures
    And the cheer is Twitch's own picture with its number after it
    When I turn on "Test mode"
    And I type one of my commands in my Twitch chat
    Then it plays on the overlay
    And its reply never comes in chat

  @by-hand @to-build @overlays/old-overlay-swapped-in-a-real-obs
  Scenario Outline: Swapping an older ShowSteward's sources in my real OBS
    Given my real OBS has <old> from an older ShowSteward
    When I press "Swap them in OBS"
    Then every scene looks as it did before
    And each has its layout's own source where the old one was

    Examples:
      | old                           |
      | the one "ShowSteward Overlay" |
      | the view sources              |

  @by-hand @to-build @3/diagnostics-counts-page
  Scenario Outline: Diagnostics counts my real OBS's overlay
    Given my overlay is showing in <obs>
    When I open the Diagnostics page
    And I press "Show them"
    Then the Overlay line counts its page as connected
    And the page doesn't say "OBS's overlay page can't connect"

    Examples:
      | obs            |
      | OBS on Windows |
      | OBS on a Mac   |
      | an older OBS   |

  @by-hand @to-build @overlays/refresh-an-old-overlay-once
  Scenario: An overlay from before it could update itself
    Given my real OBS has the overlay from an old ShowSteward
    When I press "Refresh cache of current page" in the source's Properties
    Then the overlay is the new one
    When ShowSteward updates again
    Then the overlay is the new one without me doing it again
