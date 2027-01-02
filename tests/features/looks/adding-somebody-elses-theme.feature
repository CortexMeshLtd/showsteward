Feature: Adding a theme somebody sent me

  @screen @9e/import-theme-page @9e/drop-theme-page @9e/import-preview-uses-font
  Scenario: Look at a theme before adding it, whichever way I open it
    Given I have the file "midnight-arcade.showsteward.html", with:
      | what              | is          |
      | Alert card's font | BlockyCraft |
    And I have the file "creeper-cosy.showsteward-theme"
    And I am on the Themes page
    When I drop the file "midnight-arcade.showsteward.html"
    Then "Import a theme" opens
    And the preview draws:
      | part       | what | is          |
      | Alert card | Font | BlockyCraft |
    And the page says:
      | words                                         |
      | Midnight Arcade                               |
      | How all five parts look                       |
      | A font: BlockyCraft                           |
      | Your overlay doesn't change until you use it. |
    When I drop the file "creeper-cosy.showsteward-theme"
    Then the page says "Creeper Cosy"
    When I press the key "Escape"
    And I open "New theme"
    And I drop the file "midnight-arcade.showsteward.html"
    Then the page says "Midnight Arcade"
    When I press the key "Escape"
    And I open "New theme"
    And I press "Open a file"
    And I choose the file "midnight-arcade.showsteward.html"
    Then the page says "Midnight Arcade"

  @screen @looks/keep-both-is-picked
  Scenario: I already have a theme with that name, and it is on stream
    Given I have the theme "Creeper Cosy"
    And the theme "Creeper Cosy" is on stream
    And I have the file "creeper-cosy.showsteward-theme"
    And I am on the Themes page
    When I drop the file "creeper-cosy.showsteward-theme"
    Then the page says 'You already have a theme called "Creeper Cosy"'
    And "Keep both" is chosen
    When I choose "Replace mine with this one"
    Then the page says "This theme is on your overlay now, so your stream changes as soon as you add it."
    When I press "Add theme"
    Then I am told "Creeper Cosy replaced with the one from the file. It is live in OBS."

  @core @9e/import-keeps-both
  Scenario Outline: Cancel, keep both, undo, then replace mine
    Given I have the theme "Creeper Cosy", with:
      | what            | is    |
      | Widgets' accent | green |
    And the theme "Creeper Cosy" is on stream
    And I have the file "<file>", with:
      | what            | is            |
      | Name            | Creeper Cosy  |
      | Widgets' accent | red           |
      | Picture         | Pink card.png |
      | Font            | BlockyCraft   |
    When I choose the file "<file>"
    And I answer "Cancel"
    Then "BlockyCraft" isn't in "Your files"
    And there is no theme "Creeper Cosy (2)"
    When I add the theme in "<file>", and answer "Keep both"
    Then the theme "Creeper Cosy (2)" has:
      | what            | is            |
      | Widgets' accent | red           |
      | Picture         | Pink card.png |
      | Font            | BlockyCraft   |
    And the theme "Creeper Cosy" is as I left it
    And the theme "Creeper Cosy" is on stream
    When I press "Undo"
    Then there is no theme "Creeper Cosy (2)"
    When I add the theme in "<file>", and answer "Replace mine with this one"
    Then on stream, the theme draws:
      | part    | what   | is  |
      | Widgets | Accent | red |

    Examples:
      | file                           |
      | creeper-cosy.showsteward.html  |
      | creeper-cosy.showsteward-theme |

  @core @looks/undo-too-late
  Scenario Outline: Too late to undo a theme I added
    Given I added the theme in "midnight-arcade.showsteward.html"
    When <happens>
    And I press "Undo"
    Then I am told "<answer>"
    And my themes are:
      | name            |
      | Midnight Arcade |

    Examples:
      | happens                                                  | answer                                                  |
      | the theme "Midnight Arcade" is changed in another window | The theme has been changed since, so it stays.          |
      | I put the theme "Midnight Arcade" on stream              | The theme is on your stream now. Use another one first. |

  @core @looks/import-all-or-nothing
  Scenario: A theme is added whole or not at all
    Given I have the file "midnight-arcade.showsteward.html", with:
      | what    | is            |
      | Picture | Pink card.png |
      | Font    | BlockyCraft   |
    And the font "BlockyCraft" can't be saved on my PC
    When I add the theme in "midnight-arcade.showsteward.html"
    Then I am told "Nothing was added."
    And there is no theme "Midnight Arcade"
    And "Pink card.png" isn't in "Your files"

  @core @looks/web-page-never-runs
  Scenario: A script somebody put in a theme page never runs
    Given I have the file "midnight-arcade.showsteward.html", with:
      | what    | is                |
      | Picture | Pink card.png     |
      | Font    | BlockyCraft       |
      | Script  | one of somebody's |
    When I add the theme in "midnight-arcade.showsteward.html"
    Then the script in it never runs
    And the theme "Midnight Arcade" has:
      | what     | is                |
      | Settings | those in the page |
      | Picture  | Pink card.png     |
      | Font     | BlockyCraft       |
      | Script   | none              |
