Feature: Using a widget in more than one layout

  @screen @overlays/copy-to-other-layouts
  Scenario: It says what copying will do in each layout
    Given I have the layout "Breaks"
    And I have the layout "Guests", with:
      | widget |
      | Chat   |
    And I have the layout "Main", with:
      | widget |
      | Chat   |
    And I have the layout "Main" open
    When I choose "Chat"
    And I press "Copy to other layouts…"
    Then these say:
      | what   | says                                 |
      | Breaks | Has no Chat: it will be added        |
      | Guests | Has Chat already: it will be changed |

  @screen @overlays/copy-over-one-of-two
  Scenario: I say which one to change where a layout has two
    Given I have the layout "Guests", with:
      | widget | Across | Down | Text size |
      | Chat   | 48     | 100  | 20        |
      | Chat   | 1200   | 100  | 24        |
    And I have the layout "Main", with:
      | widget | Text size |
      | Chat   | 36        |
    And I have the layout "Main" open
    When I choose "Chat"
    And I press "Copy to other layouts…"
    And I turn on "Guests"
    And I choose "Chat (2), 48, 100" for "Which one to change in Guests"
    And I press "Copy to 1 layout"
    Then the layout "Guests" has:
      | widget | Across | Down | Text size |
      | Chat   | 48     | 100  | 36        |
      | Chat   | 1200   | 100  | 24        |
    When I open the layout "Guests"
    And I press "Undo"
    Then the layout "Guests" has:
      | widget | Across | Down | Text size |
      | Chat   | 48     | 100  | 20        |
      | Chat   | 1200   | 100  | 24        |

  @core @overlays/copied-into-a-layout
  Scenario: A copied widget has its own place, and a goal counts everywhere
    Given I have the layout "Main", with:
      | widget   | Across | Down | Text size | Goal   | So far | Target |
      | Chat     | 48     | 486  | 36        |        |        |        |
      | Goal bar | 1450   | 54   |           | New PC | £350   | £500   |
    And I have the layout "Breaks"
    And I have the layout "Guests"
    When I copy "Chat" from the layout "Main" to the layout "Breaks"
    And I copy "Goal bar" from the layout "Main" to the layout "Breaks"
    Then the layout "Breaks" has:
      | widget   | Across | Down | Text size | Goal   | So far | Target |
      | Chat     | 48     | 486  | 36        |        |        |        |
      | Goal bar | 1450   | 54   |           | New PC | £350   | £500   |
    And there is no "Chat" in the layout "Guests"
    When I change the layout "Breaks" to have:
      | widget   | Across | Down | So far |
      | Chat     | 972    | 54   |        |
      | Goal bar | 1450   | 54   | £400   |
    Then the layout "Main" has:
      | widget   | Across | Down | So far |
      | Chat     | 48     | 486  |        |
      | Goal bar | 1450   | 54   | £400   |
    When I remove the widget "Chat" from the layout "Main"
    Then the layout "Breaks" has:
      | widget   | Across | Down |
      | Chat     | 972    | 54   |
      | Goal bar | 1450   | 54   |

  @screen @32d/goal-count-shared
  Scenario: A goal bar in other money is a goal of its own
    Given I have the layout "Main", with:
      | widget   | So far | Target |
      | Goal bar | £350   | £500   |
    And I have the layout "Breaks"
    And I copied "Goal bar" from the layout "Main" to the layout "Breaks"
    When I open the layout "Breaks"
    And I choose "Goal bar"
    Then "So far" is set to "350"
    And the page says "The goal bar in Main shares this number."
    When I set "Money" to "USD"
    And I set "So far" to "20"
    Then the goal bars say:
      | layout | says |
      | Main   | £350 |
      | Breaks | $20  |
    And the page doesn't say "shares this number"
    When I set "Money" to "GBP"
    Then the goal bars say:
      | layout | says |
      | Main   | £350 |
      | Breaks | £350 |
