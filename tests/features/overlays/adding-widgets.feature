Feature: Adding and removing widgets

  Background:
    Given I have the layout "Main", with:
      | widget |
      | Alerts |
      | Chat   |
    And the layout "Main" is on stream
    And I have the layout "Main" open

  @screen @32c/add-and-remove-widgets
  Scenario: Adding a goal bar, taking it off and bringing it back
    When I add the widget "Goal bar"
    Then I am told "Goal bar added to the centre of the canvas"
    And the settings of "Goal bar" are open
    And "Goal bar" is in the middle of the preview
    When I set "Target" to "75"
    And I press "Undo"
    Then the preview doesn't show "Goal bar"
    And no widget is chosen
    When I press "Redo"
    And I choose "Goal bar" in the preview
    Then "Target" is set to "75"
    When I press "Remove"
    Then I am told "Goal bar removed from Main. Undo brings it back."
    And "Goal bar" isn't in the list
    When I undo "Goal bar removed from Main"
    And I choose "Goal bar" in the preview
    Then "Target" is set to "75"
    And "Goal bar" is in the middle of the preview

  @screen @overlays/where-each-widget-goes @38/add-now-playing
  Scenario Outline: What each new widget says about where it is
    When I add the widget "<widget>"
    Then I am told "<told>"

    Examples:
      | widget            | told                                                                                   |
      | Text label        | Text label added to the centre of the canvas                                           |
      | Image             | Image added to the centre of the canvas                                                |
      | Countdown timer   | Countdown added to the centre of the canvas                                            |
      | Latest follower   | Latest follower added to the centre of the canvas                                      |
      | Latest donation   | Latest donation added to the centre of the canvas                                      |
      | Event list        | Event list added to the centre of the canvas                                           |
      | Top of the stream | Top of the stream added to the centre of the canvas                                    |
      | Next stream       | Next stream added to the centre of the canvas                                          |
      | Leaderboard       | Leaderboard added at the top right                                                     |
      | Chat highlight    | Chat highlight spot added above Chat                                                   |
      | Emote wall        | Emote wall added across the whole canvas                                               |
      | Poll              | Poll added at the top right. It shows only while a poll runs.                          |
      | Prediction        | Prediction added at the top right. It shows only while a prediction runs.              |
      | Hype train bar    | Hype train bar added at the top. It shows only while a hype train runs.                |
      | Sounds            | Sounds added at the bottom right. It shows a sound's video while it plays.             |
      | Giveaway          | Giveaway card added at the top right. It shows only while a giveaway runs.             |
      | End credits       | End credits added across the whole canvas. They roll when this layout comes on stream. |
      | Wheel             | Wheel added across the whole canvas. It shows only while a wheel spins.                |
      | Heist card        | Heist card added at the top right. It shows only while a heist runs.                   |
      | Now playing       | Now playing added at the bottom right. It shows only while music plays on stream.      |
      | Another chat box  | A second chat box added                                                                |

  @screen @overlays/only-one-per-layout
  Scenario: A layout has one of some widgets, and they keep clear of each other
    When I add the widget "Poll"
    And I press "Add widget"
    Then I can't press "Poll", as "already in this layout"
    And I can press "Goal bar"
    And "Now playing" says "shows while music plays"
    When I choose "Prediction"
    Then I am told "Prediction added beside the poll. It shows only while a prediction runs."
    And "Poll" and "Prediction" don't overlap in the preview
    When I add the widget "Now playing"
    And I press "Add widget"
    Then I can't press "Now playing", as "already in this layout"

  @screen @32c/remove-alerts-and-reset
  Scenario: Taking Alerts off says what that means
    Given the Studio is 2560 by 1440
    When I choose "Alerts"
    And I press "Remove"
    Then I am told "Alerts removed from Main. Undo brings it back."
    And the page says "It has no Alerts element, so no alerts play while it's on."
    When I undo "Alerts removed from Main"
    Then "Alerts" is in the list
    And the page doesn't say "It has no Alerts element, so no alerts play while it's on."
    When I choose "Alerts"
    And I press "Remove"
    And I add the widget "Alerts"
    Then I am told "Alerts added to Main. They play while it's on."
    And "Alerts" is in the list

  @screen @overlays/new-counter-in-a-layout
  Scenario: Adding a counter to a layout
    Given I have these counters:
      | name   | layout |
      | Deaths |        |
      | Wins   | Main   |
    When I press "Add widget"
    And I choose "Counter…"
    Then I am asked "Which counter?"
    And I can choose these for "Which counter?":
      | choice        |
      | Deaths        |
      | A new counter |
    When I press "Cancel"
    Then "Which counter?" closes
    And the layout "Main" has:
      | widget        |
      | Counter: Wins |
      | Alerts        |
      | Chat          |
    When I add the widget "Counter…"
    And I choose "A new counter"
    Then I can't press "Add"
    When I type "Falls" in "Name"
    And I press "Add"
    Then I am told "Falls added to Main"
    And the settings of "Counter: Falls" are open
    When I press "Undo"
    Then "Counter: Falls" isn't in the list
    And the counter "Falls" is at 0

  @screen @overlays/poll-beside-prediction
  Scenario: A prediction goes beside the poll that is there
    When I add the widget "Poll"
    And I add the widget "Prediction"
    Then I am told "Prediction added beside the poll. It shows only while a prediction runs."
    And "Prediction" and "Poll" don't overlap in the preview

  @screen @32c/quick-presses-counted
  Scenario: Quick key presses are all counted, and undone as one
    When I add the widget "Goal bar"
    And I choose "Goal bar" in the preview
    Then "Across" says "740"
    When I press the key "Right" 8 times
    Then "Across" says "748"
    When I press the key "Delete"
    And I press the key "Ctrl + Z"
    And I choose "Goal bar" in the preview
    Then "Across" says "748"
    When I press the key "Ctrl + Z"
    Then "Across" says "740"

  @screen @overlays/impossible-target-refused
  Scenario: A target of 0 isn't kept
    When I add the widget "Goal bar"
    And I set "Target" to "75"
    And I set "Target" to "0"
    Then the page says "Type a number from 0.01 to 1,000,000,000."
    When I choose "Alerts"
    Then I am told:
      | words                   |
      | "Target" wasn't changed |
    When I choose "Goal bar"
    Then "Target" is set to "75"
