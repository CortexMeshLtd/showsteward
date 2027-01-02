Feature: Deleting a theme

  @core @9e/delete-theme-in-use
  Scenario: Delete a theme I don't use, then one that is on stream
    Given "Pink card.png" is in "Your files"
    And I have these themes:
      | name             | picture       |
      | Creeper Cosy     |               |
      | Creeper Cosy (2) | Pink card.png |
      | Creeper Night    |               |
    And the theme "Creeper Cosy" is on stream
    When I delete the theme "Creeper Cosy (2)"
    Then there is no theme "Creeper Cosy (2)"
    And the theme "Creeper Cosy" is on stream
    And "Pink card.png" is in "Your files"
    When I delete the theme "Creeper Cosy" and use "Clean" instead
    Then there is no theme "Creeper Cosy"
    And the theme "Clean" is on stream
    When I put the theme "Creeper Night" on stream
    And I delete the theme "Creeper Night" and use "Neon" instead
    Then there is no theme "Creeper Night"
    And the theme "Neon" is on stream

  @core @looks/animation-of-deleted-theme
  Scenario: The animations I keep in a theme go to Base, or are deleted with it
    Given I have these themes:
      | name          |
      | Creeper Cosy  |
      | Creeper Night |
    And I have these animations:
      | name        | folder        |
      | Creeper pop | Creeper Cosy  |
      | Night pop   | Creeper Night |
    When I delete the theme "Creeper Cosy", and keep the animations in it
    Then the animation "Creeper pop" has:
      | what   | is              |
      | Folder | Base animations |
    When I delete the theme "Creeper Night", and the animations in it
    Then there is no animation "Night pop"

  @screen @9e/delete-theme-with-html
  Scenario: Asked before a theme goes that is on stream and has HTML of mine
    Given the theme "Creeper Cosy" is on stream
    And my theme "Creeper Cosy" has my own HTML for:
      | widget   |
      | Goal bar |
      | Chat     |
    And I am on the Themes page
    When I choose "Delete…" in the menu of "Creeper Cosy"
    Then I am asked "Delete Creeper Cosy?"
    And the page says:
      | words                                                           |
      | It's on your overlay right now.                                 |
      | The HTML it has for your widgets and alerts is deleted with it. |
    And "Use this theme instead" is set to "Clean"
    And I can press "Switch to Clean and delete"
    When I answer "Export first"
    Then "Export Creeper Cosy" opens
    When I press the key "Escape"
    And I choose "Delete…" in the menu of "Creeper Cosy"
    And I answer "Keep it"
    Then my themes are:
      | name         |
      | Creeper Cosy |
    When I choose "Delete…" in the menu of "Creeper Cosy"
    And I answer "Switch to Clean and delete"
    Then I am told "Clean is on your stream. Creeper Cosy deleted."
    And "Clean" says "On stream"
