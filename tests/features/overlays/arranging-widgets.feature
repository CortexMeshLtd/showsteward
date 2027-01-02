Feature: Arranging widgets in a layout

  Background:
    Given I have the layout "Main", with:
      | widget   | Across | Down | Width | Height |
      | Alerts   | 0      | 0    | 1920  | 1080   |
      | Chat     | 48     | 486  | 900   | 540    |
      | Goal bar | 1450   | 150  | 300   | 100    |
    And I have the layout "Main" open

  @screen @32c/drag-chat-snaps
  Scenario Outline: What a widget snaps to while I drag it
    When I drag "Chat" close to "<what>", and hold it there
    Then a dashed box moves with the mouse
    And a blue guide line is showing
    And the page says "<note>"
    When I let go of "Chat"
    Then "Chat" stays where I let go of it, with no jump

    Examples:
      | what                                               | note                                               |
      | the left safe edge, with its top at 300            | Snapped to the left safe edge                      |
      | the middle from side to side, with its top at 300  | Snapped to the middle                              |
      | the exact middle of the picture                    | Snapped to the middle                              |
      | the top of Goal bar, with its left side at 300     | Level with Goal bar                                |
      | the left safe edge, with its top by Goal bar's top | Snapped to the left safe edge, level with Goal bar |

  @screen @overlays/dragging-without-snapping
  Scenario: Placing and sizing a widget freely
    When I turn off "Snapping"
    And I drag the bottom right corner of "Chat" 100 to the right and 20 down
    Then these say:
      | what   | says |
      | Across | 48   |
      | Down   | 486  |
      | Width  | 1000 |
      | Height | 560  |
    When I drag "Chat" to 11 pixels from the left safe edge
    Then "Chat" is 11 pixels from the left safe edge
    And no guide line is showing
    When I turn on "Snapping"
    And I hold down the key "Alt"
    And I drag "Chat" to 3 pixels from the left safe edge
    Then "Chat" is 3 pixels from the left safe edge
    And no guide line is showing

  @screen @32c/undo-and-redo-moves
  Scenario: Taking back a move and doing it again
    When I drag "Chat" to Across 200, Down 400
    Then these say:
      | what   | says |
      | Across | 200  |
      | Down   | 400  |
    When I press "Undo"
    Then I am told "Undid: moved Chat"
    And "Across" says "48"
    When I press "Redo"
    Then I am told "Redid: moved Chat"
    And "Across" says "200"
    When I press the key "Ctrl + Z"
    Then I am told "Undid: moved Chat"
    And "Across" says "48"
    When I press the key "Ctrl + Y"
    Then I am told "Redid: moved Chat"
    And "Across" says "200"

  @screen @overlays/undo-in-its-own-layout
  Scenario: Undo takes back only what I did in the layout I have open
    Given I have the layout "Breaks"
    When I drag "Chat" to Across 200, Down 400
    And I open the layout "Breaks"
    Then I can't press "Undo"
    When I open the layout "Main"
    And I press "Undo"
    Then I am told "Undid: moved Chat"

  @screen @32c/move-by-keys-and-fields
  Scenario Outline: Moving and sizing a widget exactly
    When I choose "Chat" in the preview
    And I press the key "<key>"
    Then "<box>" says "<number>"
    When I press "Reset position"
    Then I am told "Chat is back in its default place"
    When I type "<typed>" in "Width"
    And I press the key "Enter"
    Then these say:
      | what   | says    |
      | Across | 48      |
      | Down   | 486     |
      | Width  | <width> |
      | Height | 540     |

    Examples:
      | key          | box    | number | typed | width |
      | Right        | Across | 49     | 700   | 700   |
      | Left         | Across | 47     | 15    | 900   |
      | Shift + Down | Down   | 496    |       | 900   |
      | Shift + Up   | Down   | 476    | 900   | 900   |

  @screen @32c/lock-in-place @32c/hide-with-eye
  Scenario: Locking and hiding a widget
    Given the Studio is 2560 by 1440
    When I turn on "Lock in place"
    And I drag "Chat" to Across 200, Down 400
    Then "Down" says "486"
    And "Chat" has a lock beside its name
    When I press the key "Right"
    Then I am told "Chat is locked in place"
    When I turn off "Lock in place"
    And I choose "Chat" in the preview
    And I press the key "Right"
    Then "Across" says "49"
    When I press the eye on "Chat"
    Then the preview doesn't show "Chat"
    And "Chat" is grey
    And "Chat" says "Hidden. Click to show"
    When I press the eye on "Chat"
    Then the preview shows "Chat"
    And "Across" says "49"

  @screen @32c/forward-and-back
  Scenario: Changing which widget is in front
    Given the Studio is 2560 by 1440
    When I choose "Chat" in the preview
    And I press "Back"
    Then the page says "Layer 3 of 3. Goal bar is in front of it."
    And the list "In this layout" has:
      | widget   |
      | Goal bar |
      | Chat     |
    And the page says "top is in front"
    When I press "Forward"
    Then the page says "Layer 2 of 3. Alerts are in front of it."
    And the list "In this layout" has:
      | widget   |
      | Chat     |
      | Goal bar |
    When I go to the row of "Chat" with the keyboard
    And I press the key "Alt + Down"
    Then the page says "Layer 3 of 3. Goal bar is in front of it."
    And the list "In this layout" has:
      | widget   |
      | Goal bar |
      | Chat     |

  @screen @overlays/front-widget-covers
  Scenario: The widget in front covers the one behind it on stream
    When I change the layout "Main" to have:
      | widget | Across | Down |
      | Chat   | 1450   | 150  |
    And I move "Goal bar" above "Chat"
    Then on stream, "Goal bar" covers "Chat"

  @core @overlays/a-change-shows-on-stream
  Scenario: What I change in the layout on air changes on stream
    Given the layout "Main" is on stream
    And "Demo in OBS" is off
    When I change the layout "Main" to have:
      | widget | Across | Down | Width |
      | Chat   | 200    | 400  | 700   |
    Then on stream, the layout "Main" has:
      | widget   | Across | Down | Width | Height |
      | Chat     | 200    | 400  | 700   | 540    |
      | Goal bar | 1450   | 150  | 300   | 100    |
    When "Chat" is hidden in the layout "Main"
    Then on stream, "Chat" isn't showing
    When "Chat" isn't hidden in the layout "Main"
    And I remove the widget "Goal bar" from the layout "Main"
    And I add the widget "Poll" to the layout "Main"
    Then on stream, the layout "Main" has:
      | widget | Across | Down | Width | Height |
      | Chat   | 200    | 400  | 700   | 540    |
    When I add the widget "Text label" to the layout "Main"
    And I change the layout "Main" to have:
      | widget     | says   |
      | Text label | Hi all |
    And I add the widget "Counter: Deaths" to the layout "Main"
    Then on stream, "Text label" says "Hi all"
    And on stream, "Text label" is at the "middle"
    When the counter "Deaths" goes up by 1
    Then on stream, "Counter: Deaths" says "1"
