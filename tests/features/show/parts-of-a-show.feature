Feature: The parts of a show, in the order I want

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         | says   | planned    |
      | Starting soon | Starting soon |        |            |
      | Chat          | Chat          | Hello! | 20 minutes |
      | Gameplay      | Gameplay      |        |            |
      | Ending        | Ending        |        |            |
    And I have the show "Friday" open

  @screen @52/move-parts @show/keyboard-stays-on-moved-part
  Scenario: A part moves the way I like best, and the keyboard stays on it
    When I drag "Gameplay" above "Chat"
    Then the list "Parts, in order" has:
      | part          |
      | Starting soon |
      | Gameplay      |
      | Chat          |
      | Ending        |
    When I go to "the handle of Gameplay" with the keyboard
    And I press the key "Down"
    Then the list "Parts, in order" has:
      | part          |
      | Starting soon |
      | Chat          |
      | Gameplay      |
      | Ending        |
    When I press the key "Up"
    And I press the key "Up"
    Then the list "Parts, in order" has:
      | part          |
      | Gameplay      |
      | Starting soon |
      | Chat          |
      | Ending        |
    And the keyboard is on "the handle of Gameplay"
    When I go to "Ending" with the keyboard
    And I press the key "Alt + Up"
    Then the list "Parts, in order" has:
      | part          |
      | Gameplay      |
      | Starting soon |
      | Ending        |
      | Chat          |
    When I choose "Move up" in the menu of "Chat"
    Then the list "Parts, in order" has:
      | part          |
      | Gameplay      |
      | Starting soon |
      | Chat          |
      | Ending        |

  @screen @52/copy-and-delete @show/copy-a-part @show/part-can-only-move-inside-the-list
  Scenario: A copy of a part does the same, and Undo puts a deleted part back with everything in it
    When I choose "Duplicate" in the menu of "Chat"
    Then my show "Friday" has the parts:
      | part          | scene         | says   | planned    |
      | Starting soon | Starting soon |        |            |
      | Chat          | Chat          | Hello! | 20 minutes |
      | Chat 2        | Chat          | Hello! | 20 minutes |
      | Gameplay      | Gameplay      |        |            |
      | Ending        | Ending        |        |            |
    When I choose "Delete" in the menu of "Chat"
    Then I am told "Chat deleted"
    And the list "Parts, in order" has:
      | part          |
      | Starting soon |
      | Chat 2        |
      | Gameplay      |
      | Ending        |
    When I press "Undo"
    Then my show "Friday" has the parts:
      | part          | scene         | says   | planned    |
      | Starting soon | Starting soon |        |            |
      | Chat          | Chat          | Hello! | 20 minutes |
      | Chat 2        | Chat          | Hello! | 20 minutes |
      | Gameplay      | Gameplay      |        |            |
      | Ending        | Ending        |        |            |
    And I can't choose "Move up" in the menu of "Starting soon", as "It is the first"
    And I can't choose "Move down" in the menu of "Ending", as "It is the last"

  @screen @show/undo-several-deleted-parts
  Scenario: Undo for two deleted parts puts each back in its place
    When I choose "Delete" in the menu of "Chat"
    And I choose "Delete" in the menu of "Gameplay"
    And I press "Undo" on "Chat deleted"
    And I press "Undo" on "Gameplay deleted"
    Then the list "Parts, in order" has:
      | part          |
      | Starting soon |
      | Chat          |
      | Gameplay      |
      | Ending        |
