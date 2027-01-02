Feature: Arranging my overlay without a mouse

  @screen @32c/layouts-by-keyboard
  Scenario: The keyboard reaches everything in Overlay layouts
    Given I have the layout "Main", with:
      | widget   |
      | Chat     |
      | Goal bar |
    And I have the layout "Main" open
    And the Studio is 2560 by 1440
    When I press Tab from the top of the page to its end
    Then the keyboard stops at these, in this order:
      | stop                       |
      | the toolbar                |
      | the layout tabs            |
      | Play                       |
      | Test                       |
      | Seen in                    |
      | the widgets in the preview |
      | the settings of Chat       |
      | the list, once             |
    When I go to "Goal bar" with the keyboard
    Then only "Goal bar" has an outline and its name in the preview
    When I press the key "Enter"
    Then the settings of "Goal bar" are open
    And the keyboard is in the settings of "Goal bar"
    When I choose "Bottom left" for "Anchor"
    And I press the key "Up"
    Then "Anchor" is set to "Left"

  @screen @32c/list-keys-and-tab-order
  Scenario: The keys in the list of widgets
    Given I have the layout "Main", with:
      | widget   |
      | Chat     |
      | Goal bar |
      | Image    |
    And I have the layout "Main" open
    And the Studio is 2560 by 1440
    When I open "Scenes and address…"
    And I press the key "Escape"
    And I press the key "Tab" 4 times
    Then the keyboard is on a widget in the preview
    When I choose "Goal bar"
    And I go to "In this layout" with the keyboard
    Then the keyboard is on "Goal bar"
    When I press the key "Down"
    And I press the key "Alt + Down"
    Then "Image" is chosen
    And the keyboard is on "Image"
    When I press the key "Up" 2 times
    And I press the key "Alt + Up"
    Then the keyboard is on "Chat"
    And the list "In this layout" has:
      | widget   |
      | Chat     |
      | Goal bar |
      | Image    |

  @screen @overlays/keys-in-the-list
  Scenario: Hiding, locking and opening a widget from its row
    Given I have the layout "Main", with:
      | widget   |
      | Chat     |
      | Goal bar |
    And I have the layout "Main" open
    And the Studio is 1366 by 768
    When I go to the row of "Goal bar" with the keyboard
    And I press the key "Space"
    Then the preview doesn't show "Goal bar"
    When I press the key "Space"
    And I press the key "L"
    Then the preview shows "Goal bar"
    And "Goal bar" has a lock beside its name
    When I press the key "L"
    And I press the key "Enter"
    Then the keyboard is in the settings of "Goal bar"
    When I press the key "Shift + Tab"
    And I press the key "Enter"
    Then the keyboard is on "Goal bar"
    When I press the key "Enter"
    Then "Lock in place" is off

  @screen @32d/layouts-by-keyboard
  Scenario: Moving between more layouts than fit
    Given I have these layouts:
      | name                      |
      | Main                      |
      | Breaks                    |
      | Guests                    |
      | Starting soon and waiting |
      | Just chatting by the fire |
      | Building in creative mode |
      | Survival with everybody   |
      | Cooking on a Sunday       |
      | Playing along with music  |
      | Ending and thank you      |
    And I have the layout "Main" open
    When I go to "Main" with the keyboard
    And I press the key "Right"
    Then the keyboard is on "Breaks"
    When I press the key "End"
    Then the keyboard is on "Ending and thank you"
    When I press the key "Tab"
    Then the keyboard is on "All layouts (10)"
    When I press the key "Enter"
    Then the list "All layouts (10)" has:
      | name                      |
      | Main                      |
      | Breaks                    |
      | Guests                    |
      | Starting soon and waiting |
      | Just chatting by the fire |
      | Building in creative mode |
      | Survival with everybody   |
      | Cooking on a Sunday       |
      | Playing along with music  |
      | Ending and thank you      |
    And "Ending and thank you" is chosen
    When I press the key "Up"
    And I press the key "Enter"
    Then the layout "Playing along with music" is open
    And the layout tabs are on one row

  @screen @overlays/new-layout-by-keyboard
  Scenario: Making a new layout with the keyboard
    Given OBS has the scenes:
      | scene | layout |
      | BRB   | Main   |
    And I have the layout "Main" open
    When I go to "New layout" with the keyboard
    And I press the key "Enter"
    Then "New layout" opens
    When I go to "Just Alerts" with the keyboard
    And I press the key "Down"
    Then "A copy of a layout" is chosen
    When I go to "BRB" with the keyboard
    And I press the key "Space"
    Then "BRB" is on
    When I press the key "Escape"
    Then "New layout" closes
    And the keyboard is on "New layout"
