Feature: A game file that can't be used

  @screen @89/file-that-cant-be-used
  Scenario: Choose files until one is right
    Given the file "minecraft.showsteward-game" is damaged
    And I have the file "newer.showsteward-game", with:
      | what    | is                  |
      | Made by | a newer ShowSteward |
    And I have the file "terraria.showsteward-game", with:
      | what    | is                      |
      | Layouts | 2, with a picture       |
      | Theme   | left out by who made it |
    And I am on the Game layouts page
    When I press "Import a game…"
    And I choose the file "minecraft.showsteward-game"
    Then the page says:
      | words                                                                                                         |
      | That game can't be added                                                                                      |
      | minecraft.showsteward-game is damaged                                                                         |
      | Part of it is missing, so nothing was added. Ask for the file again: chat apps sometimes cut big files short. |
    When I press "Choose another file…"
    And I choose the file "newer.showsteward-game"
    Then the page says "newer.showsteward-game was made by a newer ShowSteward"
    And I can press "Check for an update"
    When I press "Close"
    And I press "Import a game…"
    And I choose the file "terraria.showsteward-game"
    Then the page says "2 layouts · 1 picture or sound"
    And the page doesn't say "That game can't be added"
    And the page doesn't say "Its theme has HTML"

  @screen @overlays/game-file-dropped
  Scenario: Drop a file on Game layouts
    Given I have the file "terraria.showsteward-game", with:
      | what    | is                |
      | Layouts | 2, with a picture |
    And I am on the Game layouts page
    When I drop the file "Castle.png" on the page
    Then I am told "That isn't a game"
    And I am told "Games end in .showsteward-game."
    When I drop the file "terraria.showsteward-game" on the page
    Then the page says "2 layouts · 1 picture or sound"

  @core @overlays/why-a-game-file-is-refused
  Scenario Outline: Why a file is refused
    Given I have the file "friend.showsteward-game", with:
      | what       | is           |
      | What it is | <what it is> |
    When I choose the file "friend.showsteward-game"
    Then I am told "<why>"
    And nothing is saved

    Examples:
      | what it is                                       | why                                                                                                       |
      | a game with something ShowSteward doesn't put in | Something in it isn't what ShowSteward puts in a game file, so nothing was added. Ask for the file again. |
      | a theme                                          | It is a theme. Import it from Themes instead.                                                             |
      | an animation                                     | It is an animation. Import it from Animations instead.                                                    |
      | a command pack                                   | It is a command pack. Import it from Commands instead.                                                    |
      | a widget's HTML                                  | It is a widget's HTML. Import it from the widget's HTML editor instead.                                   |
      | a settings file                                  | It is a settings file. Open it from Backups and moving instead.                                           |

  @core @overlays/no-room-for-the-game
  Scenario Outline: No room for another game
    Given I have as many "<things>" as there can be
    And I have the file "minecraft.showsteward-game", with:
      | what           | is              |
      | Theme          | Creeper Cosy    |
      | In the layouts | Counter: Deaths |
    When I choose the file "minecraft.showsteward-game"
    Then I am told "<why>"
    And nothing is saved

    Examples:
      | things     | why                                   |
      | games      | There's no room for another game      |
      | workspaces | There's no room for another workspace |
      | themes     | There's no room for another theme     |
      | counters   | There's no room for its counter       |

  @screen @89/portrait-monitor
  Scenario: The questions about a game's file on a portrait monitor
    Given the Studio is on a portrait monitor
    And I have the game "Minecraft"
    And I have the file "minecraft.showsteward-game", with:
      | what  | is           |
      | Theme | Creeper Cosy |
    And I am on the Game layouts page
    When I choose "Export…" in the menu of "Minecraft"
    Then nothing is cut off
    And "Cancel" and "Export" are on one line
    When I press "Cancel"
    And I press "Import a game…"
    And I choose the file "minecraft.showsteward-game"
    Then nothing is cut off
    And "Cancel" and "Add game" are on one line
