Feature: Changing how a theme looks

  @screen @9e/change-undo-redo
  Scenario: Change a border, take it back and put it back
    Given I have the theme "Creeper Cosy", with:
      | what                | is   |
      | Alert card's border | 2 px |
    And I have the theme "Creeper Cosy" open
    When I set "Border" to "6 px"
    Then the preview draws:
      | part       | what   | is   |
      | Alert card | Border | 6 px |
    And "Creeper Cosy" says "Saved as you go"
    When I press "Undo"
    Then the preview draws:
      | part       | what   | is   |
      | Alert card | Border | 2 px |
    When I press "Redo"
    Then the preview draws:
      | part       | what   | is   |
      | Alert card | Border | 6 px |
    When I press the key "Ctrl + Z"
    Then the preview draws:
      | part       | what   | is   |
      | Alert card | Border | 2 px |
    When I press the key "Ctrl + Y"
    Then the preview draws:
      | part       | what   | is   |
      | Alert card | Border | 6 px |

  @screen @looks/swatch-from-theme
  Scenario: Use a colour the theme already has, see it on dark and light, and leave
    Given I have the theme "Creeper Cosy", with:
      | what                | is      |
      | Alert card's text   | white   |
      | Alert card's accent | #ff8800 |
    And I have the theme "Creeper Cosy" open
    When I press "Text"
    And I choose "#ff8800" for "In this theme"
    Then the preview draws:
      | part       | what | is      |
      | Alert card | Text | #ff8800 |
    When I choose "Dark" for "Behind it"
    Then the preview draws:
      | part      | what   | is   |
      | Behind it | Colour | dark |
    When I choose "Light" for "Behind it"
    Then the preview draws:
      | part      | what   | is    |
      | Behind it | Colour | light |
    When I go to another page and come back
    Then I am not asked anything
    And "Text" is set to "#ff8800"

  @screen @9e/all-parts-together
  Scenario: Find a part of the theme in the preview
    When I open the theme "Creeper Cosy"
    Then the preview draws:
      | part        | what    | is     |
      | Alert card  | Outline | dashed |
      | Chat        | Outline | none   |
      | Now playing | Outline | none   |
      | Widgets     | Outline | none   |
    When I choose "Name tags"
    Then the preview draws:
      | part       | what    | is     |
      | Name tags  | Outline | dashed |
      | Alert card | Outline | none   |
    When I press "Chat" in the preview
    Then "Chat" is chosen
    When I press "This part"
    Then the preview shows only "Chat"

  @screen @9e/copy-settings-between-parts
  Scenario: Give Chat the style of Alert card, and put it back
    Given I have the theme "Creeper Cosy", with:
      | what                | is        |
      | Copy of             | Cosy      |
      | Alert card's border | 6 px, red |
      | Chat's border       | 2 px, red |
    When I open the theme "Creeper Cosy"
    And I choose "Chat"
    And I choose "Alert card" in the menu of "Chat"
    Then the preview draws:
      | part | what   | is        |
      | Chat | Border | 6 px, red |
    And I am told "Copied the style of Alert card. Undo puts it back."
    When I choose "Back to how it was when you opened it" in the menu of "Chat"
    Then the preview draws:
      | part | what   | is        |
      | Chat | Border | 2 px, red |
    When I choose "Back to Cosy's style" in the menu of "Chat"
    Then the preview draws:
      | part | what   | is     |
      | Chat | Border | Cosy's |

  @screen @9e/settings-of-one-look
  Scenario: Only a goal bar like Cosy's has a colour for its empty part
    Given I have these themes:
      | name     | copy of |
      | My Cosy  | Cosy    |
      | My Clean | Clean   |
    When I open the theme "My Cosy"
    And I choose "Widgets"
    And I choose "Goal bar" for "Which widget"
    And I set "Empty part of a bar" to "blue"
    Then the preview draws:
      | part     | what                | is   |
      | Goal bar | Empty part of a bar | blue |
    When I press "Undo"
    Then the preview draws:
      | part     | what                | is     |
      | Goal bar | Empty part of a bar | Cosy's |
    When I choose "Chat"
    Then the page has no "Empty part of a bar"
    When I open the theme "My Clean"
    And I choose "Widgets"
    And I choose "Goal bar" for "Which widget"
    Then the page has no "Empty part of a bar"

  @screen @9e/export-after-save
  Scenario: Give my theme another name, and export it straight away
    Given I have these themes:
      | name         |
      | Marquee copy |
      | Night shift  |
    And I have the theme "Marquee copy" open
    When I choose "Rename…" in the menu of "Marquee copy"
    And I type "night shift" in "Name"
    And I press "Rename"
    Then I am told "You already have a theme called night shift"
    And the page says "Marquee copy"
    When I type "Spooky Season 2026: Halloween Week" in "Name"
    And I press "Rename"
    Then the page says "Spooky Season 2026: Halloween Week"
    When I open the Themes page
    And I choose "Export…" in the menu of "Spooky Season 2026: Halloween Week"
    And I choose "Theme file"
    And I press "Export"
    Then the only thing I am told is "Spooky Season 2026: Halloween Week is exported"
    And a long file name breaks only after a hyphen or before its dot
