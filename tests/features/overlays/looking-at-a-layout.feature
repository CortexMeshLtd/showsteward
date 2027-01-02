Feature: Looking at a layout

  @screen @32c/opens-from-sidebar
  Scenario: Overlay layouts draws my overlay as viewers see it
    Given I have the layout "Main", with:
      | widget | Across | Down | Width | Height |
      | Alerts | 0      | 0    | 1920  | 1080   |
      | Chat   | 48     | 486  | 900   | 540    |
    And the Studio is open
    When I press "Overlay layouts" on "the menu"
    Then the preview shows Chat with made-up lines and an alert, as large as on stream, over a drawn game
    And only "Chat" has an outline and its name in the preview
    And the settings of "Chat" are open
    When I choose "the drawn game" in the preview
    Then no widget is chosen
    And the list "In this layout" has:
      | widget |
      | Chat   |
    And the list "Fills the whole canvas" has:
      | widget  |
      | Alerts  |
      | Effects |
    When I point at "Chat" in the preview
    Then only "Chat" has an outline and its name in the preview
    When I choose "Chat" in the preview
    Then "Chat" has a corner to size it by
    And "Show in this layout" is on
    And "Place and size" is closed
    When I open "Place and size"
    Then these say:
      | what   | says |
      | Across | 48   |
      | Down   | 486  |
      | Width  | 900  |
      | Height | 540  |

  @screen @32c/every-widget-drawn
  Scenario: Every widget shows a made-up something while I arrange it
    Given I have the layout "Main" open
    And the theme "Marquee" is on stream
    When I add the widget "Poll"
    And I add the widget "Prediction"
    And I add the widget "Hype train bar"
    And I add the widget "Goal bar"
    And I add the widget "Giveaway"
    And 2 seconds pass
    Then the preview shows these, in their places and at their sizes:
      | widget         | shows                          |
      | Poll           | a poll with votes              |
      | Prediction     | a prediction with points in it |
      | Hype train bar | a hype train part way          |
      | Goal bar       | a goal part way                |
      | Giveaway card  | a giveaway with names in it    |
    And the preview is drawn in the theme "Marquee"
    When 10 seconds pass
    Then nothing in the preview has moved

  @screen @32c/full-main-list-names
  Scenario: Finding a widget in a full layout
    Given I have the layout "Main", with 12 widgets, these among them:
      | widget |
      | Image  |
    And the Studio is 2560 by 1440
    When I open the layout "Main"
    Then the page has no "Find among 12 elements"
    When I add the widget "Image"
    And I type "image" in "Find among 13 elements"
    Then the list has:
      | widget    |
      | Image (2) |
      | Image     |
    When I choose "Image (2)"
    Then the settings of "Image (2)" are open
    When I type "poll" in "Find among 13 elements"
    Then the page says "No element here has “poll” in its name."

  @screen @overlays/widgets-that-fill-the-picture
  Scenario Outline: A widget that fills the picture is out of the way
    Given I have the layout "Main", with 13 widgets, these among them:
      | widget      |
      | Alerts      |
      | Emote wall  |
      | End credits |
      | Wheel       |
      | Goal bar    |
    And the Studio is 2560 by 1440
    When I open the layout "Main"
    Then "<widget>" is in the list "Fills the whole canvas"
    And "Goal bar" isn't in the list "Fills the whole canvas"
    When I choose "<widget>"
    Then only "<widget>" has an outline and its name in the preview
    When I choose "Goal bar" in the preview
    Then only "Goal bar" has an outline and its name in the preview
    When I drag "Goal bar" across the picture
    Then "Goal bar" is under the mouse all the way

    Examples:
      | widget      |
      | Alerts      |
      | Emote wall  |
      | End credits |
      | Wheel       |

  @screen @32c/small-and-portrait-canvas
  Scenario Outline: The page uses the room my window has
    Given I have the layout "Main", with:
      | widget |
      | Chat   |
    And I have the layout "Main" open
    When the Studio is <wide> by <high>
    Then the page is laid out like this:
      | what                 | is                             |
      | The preview          | at least <preview> pixels wide |
      | The settings of Chat | <settings>                     |
      | The list of widgets  | <list>                         |
      | The sidebar          | still there                    |

    Examples:
      | wide | high | preview | settings          | list                 |
      | 1366 | 768  | 600     | on the right      | behind "All widgets" |
      | 1920 | 1080 | 1100    | on the right      | behind "All widgets" |
      | 2560 | 1440 | 1300    | on the right      | beside the settings  |
      | 1080 | 1920 | 800     | under the preview | beside the settings  |

  @screen @overlays/remove-in-a-small-window
  Scenario: Everything can be reached in a small window
    Given I have the layout "Main", with:
      | widget |
      | Chat   |
    And I have the layout "Main" open
    When the Studio is 1366 by 768
    And I scroll to the end of the settings
    Then "Remove" is in view
    When I press "All widgets"
    Then "Chat" is in the list
    When the Studio is 1080 by 1920
    Then "Undo" and "Redo" show only their icons
    When I point at "Undo"
    Then the page says "Undo (Ctrl+Z)"
    When I point at "Redo"
    Then the page says "Redo (Ctrl+Y)"

  @screen @32c/play-and-stop
  Scenario: Playing my alerts in the picture
    Given these alerts are on:
      | alert  |
      | follow |
      | cheer  |
      | raid   |
    And "Demo in OBS" is off
    And I have the layout "Main" open
    When I press "Play"
    Then these alerts play in the preview, in their places, one after the other:
      | alert  |
      | follow |
      | cheer  |
      | raid   |
    And I hear nothing
    And nothing shows on stream
    When I press "Stop"
    Then one alert stands still in the preview
    And I can press "Play"

  @screen @overlays/nothing-to-play
  Scenario Outline: A layout with no alerts to play
    Given I have the layout "Breaks" open
    When <what is so>
    Then I can't press "Play", as "<why>"

    Examples:
      | what is so                                            | why                                                                                        |
      | I remove the widget "Alerts" from the layout "Breaks" | This layout has no Alerts element that shows, so there is nothing to play                  |
      | "Alerts" is hidden in the layout "Breaks"             | This layout has no Alerts element that shows, so there is nothing to play                  |
      | I turn off all my alerts                              | None of your alerts is switched on, so there is nothing to play. Switch one on in Alerts. |

  @screen @32c/seen-in-another-theme
  Scenario: Looking at a layout in another theme
    Given the theme "Marquee" is on stream
    And I have the theme "Cosy Corner"
    And I have the game "Minecraft", with layouts of its own and the theme "Neon"
    When I open the Overlay layouts page
    Then "Seen in" is set to "Marquee (on stream)"
    When I open "Seen in"
    Then "Cosy Corner" is first, under "Your themes", with the built-in themes below it by kind of game
    When I choose "Neon"
    Then the preview is drawn in the theme "Neon"
    And the page says "Only here. Your stream stays on Marquee."
    And the theme "Marquee" is on stream
    When ShowSteward restarts
    And I open the Overlay layouts page
    Then "Seen in" is set to "Marquee (on stream)"
    When I open the layouts of the game "Minecraft"
    Then "Seen in" is set to "Neon (its own)"
    And the preview is drawn in the theme "Neon"
