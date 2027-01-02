Feature: An AI assistant changes the overlay

  Background:
    Given OBS has the scenes:
      | scene      | layout |
      | Live Scene | Main   |
      | BRB        | Main   |
    And I have the layout "Just Chatting"
    And my assistant is connected, and may:
      | permission   |
      | Look         |
      | Set up       |
      | Build in OBS |

  @core @72/layout-widget-and-theme
  Scenario: A new layout, a countdown in it and another theme, each taken back by itself
    Given the theme "Marquee" is on stream
    When my assistant asks to 'Create the overlay layout "Just Building"'
    And my assistant asks to 'Add a countdown to "Just Building"'
    And my assistant asks to 'Switch the overlay theme to "Neon"'
    Then the theme "Neon" is on stream
    And the AI assistants page lists:
      | line                                                  | buttons |
      | Switched the overlay theme to "Neon"                  | Undo    |
      | Added countdown to the overlay layout "Just Building" | Undo    |
      | Created the overlay layout "Just Building"            | Undo    |
    When I undo 'Added countdown to the overlay layout "Just Building"'
    And I undo 'Switched the overlay theme to "Neon"'
    Then the theme "Marquee" is on stream
    And the layout "Just Building" has:
      | widget | is      |
      | Alerts | showing |

  @core @72/overlay-in-one-scene
  Scenario: Another layout in one scene only, undone, and the overlay taken out only when I allow it
    When my assistant asks to 'Show "Just Chatting" in "BRB"'
    Then OBS has the scenes:
      | scene      | layout        |
      | Live Scene | Main          |
      | BRB        | Just Chatting |
    And the AI assistants page lists:
      | line                                                   | buttons |
      | Put the overlay layout "Just Chatting" in "BRB" in OBS | Undo    |
    When I undo 'Put the overlay layout "Just Chatting" in "BRB" in OBS'
    Then OBS has the scenes:
      | scene      | layout |
      | Live Scene | Main   |
      | BRB        | Main   |
    When my assistant asks to 'Take the ShowSteward overlay out of "BRB" in OBS'
    Then I am asked 'Take the ShowSteward overlay out of "BRB" in OBS'
    When I answer "Not now"
    Then nothing changes in OBS
    When my assistant asks to 'Take the ShowSteward overlay out of "BRB" in OBS'
    And I answer "Allow"
    Then OBS has the scenes:
      | scene      | layout |
      | Live Scene | Main   |
      | BRB        | none   |
    And the AI assistants page lists:
      | line                                 | buttons |
      | Took the overlay out of "BRB" in OBS | Undo    |

  @core @overlays/undo-leaves-my-later-change
  Scenario: Undo never loses what I changed after it
    Given I have the layout "Breaks"
    And I have the widget "Text"
    When my assistant asks to 'Show "Just Chatting" in "Live Scene" and "BRB"'
    And I give the scene "BRB" the layout "Breaks"
    And I undo 'Put the overlay layout "Just Chatting" in "Live Scene", "BRB" in OBS'
    Then OBS has the scenes:
      | scene      | layout |
      | Live Scene | Main   |
      | BRB        | Breaks |
    And I am told '"Live Scene" put back. "BRB" changed since, so left as it is.'
    When my assistant asks to 'Change the text in "Main" to "Welcome"'
    And I change the widget "Text" to have:
      | what | is   |
      | Text | Mine |
    And I undo 'Changed the text in the overlay layout "Main"'
    Then on stream, "Text" says "Mine"
    And I am told "That widget has been changed since then, so undoing this would lose that change."
