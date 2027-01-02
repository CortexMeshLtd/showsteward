Feature: Copy a widget to another layout

  @screen @9d/goal-in-two-layouts
  Scenario: I am told what a copy will do before I make it, and what it did
    Given I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
    And I have the layout "Breaks", with:
      | widget | name |
    When I open the settings of the widget "Goal bar"
    Then the page says "No other layout has Goal bar"
    When I press "Copy to other layouts…"
    Then "Breaks" says "Has no Goal bar: it will be added"
    When I turn on "Breaks"
    And I press "Copy to 1 layout"
    Then I am told "Goal: Nether fund added to Breaks"
    When I press "Copy to other layouts…"
    Then "Breaks" says "Has Goal bar already: it will be changed"

  @core @9d/goal-own-name-shared-count @9d/copy-settings-only
  Scenario: A copied goal counts the same, and I choose what is copied over it later
    Given the layout "Main" is on stream
    And I have the layout "Main", with:
      | widget   | name        | place    | size      | amount    |
      | Goal bar | Nether fund | top left | 600 by 80 | 40 of 100 |
    And I have the layout "Breaks"
    And I copied "Goal bar" from the layout "Main" to the layout "Breaks"
    And I changed the layout "Breaks" to have:
      | widget   | name        | place        | size      |
      | Goal bar | Nether fund | bottom right | 300 by 40 |
    When I set the name of "Goal bar" in the layout "Breaks" to "Break fund"
    Then on stream, "Goal bar" says "Nether fund, £40 of £100"
    When the goal "Nether fund" goes up to 55
    Then the layout "Main" has:
      | widget   | name        | place    | size      | amount    |
      | Goal bar | Nether fund | top left | 600 by 80 | 55 of 100 |
    And the layout "Breaks" has:
      | widget   | name       | place        | size      | amount    |
      | Goal bar | Break fund | bottom right | 300 by 40 | 55 of 100 |
    When I copy "Goal bar" from the layout "Main" to the layout "Breaks", with only "Settings"
    Then the layout "Breaks" has:
      | widget   | name        | place        | size      | amount    |
      | Goal bar | Nether fund | bottom right | 300 by 40 | 55 of 100 |
    When I set the name of "Goal bar" in the layout "Breaks" to "Break fund"
    And I copy "Goal bar" from the layout "Main" to the layout "Breaks", with only "Place, size and anchor"
    Then the layout "Breaks" has:
      | widget   | name       | place    | size      | amount    |
      | Goal bar | Break fund | top left | 600 by 80 | 55 of 100 |

  @screen @looks/layouts-by-keyboard-only
  Scenario: Change and copy a widget with the keyboard only
    Given I have the widget "Chat"
    And I have the layout "Main" open
    When I go to "Chat" with the keyboard
    And I press the key "Enter"
    Then "Lines shown" is in view
    When I go to "Show in this layout" with the keyboard
    And I press the key "Tab"
    Then the keyboard is on "One line fewer"
    When I press the key "Tab"
    Then the keyboard is on "One line more"
    When I go to "Show badges" with the keyboard
    And I press the key "Space"
    Then "Show badges" is off

  @screen @looks/copy-window-closed-by-keyboard
  Scenario: Escape closes the copy window and puts me back where I was
    Given I have the layout "Breaks"
    And I have the settings of the widget "Alerts" open
    When I go to "Copy to other layouts…" with the keyboard
    And I press the key "Enter"
    Then "Copy Alerts to other layouts" opens
    When I press the key "Escape"
    Then "Copy Alerts to other layouts" closes
    And the keyboard is on "Copy to other layouts…"
