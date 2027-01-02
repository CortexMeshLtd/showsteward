Feature: Give a game's layouts to a friend

  Background:
    Given I have the workspace "Blocks", with:
      | layout   | widgets                                           |
      | Main     | a picture, Counter: Deaths, Goal bar: Nether fund |
      | Building | Alerts                                            |
    And my theme "Creeper Cosy" has my own HTML for "Goal bar"
    And I have the game "Minecraft", with:
      | what    | is           |
      | Layouts | Blocks       |
      | Theme   | Creeper Cosy |

  @screen @89/export-a-game
  Scenario: See what goes in the file, and export the game
    Given the theme "Neon" is on stream
    And I am on the Game layouts page
    When I choose "Export…" in the menu of "Minecraft"
    Then the preview shows:
      | words    |
      | Main     |
      | Building |
    And the preview is drawn in the theme "Creeper Cosy"
    And "Put its theme in, Creeper Cosy" is on
    And the page says:
      | words                                                                                        |
      | Its colours and widget HTML. Without it, your friend picks a theme of their own.             |
      | In it: 2 layouts with their widgets, places and settings, and the picture or sound they use. |
      | A counter and a goal go by name and target only. They start again from nothing.              |
      | Not in it: your viewers, donations, sign-ins or anything else you have set up.               |
    When I press "Export"
    Then the page says "Minecraft is exported"
    And the page says "Videos\ShowSteward\Exports"
    When I press "Show in folder"
    Then the Exports folder opens with "minecraft.showsteward-game" chosen

  @screen @overlays/games-with-other-themes
  Scenario: Exporting Default, and games with one of ShowSteward's own themes
    Given I have the game "Terraria", with:
      | what  | is    |
      | Theme | Clean |
    And I have the game "Racing", with:
      | what  | is   |
      | Theme | Neon |
    And I changed the theme "Neon" to have:
      | what   | is   |
      | Colour | pink |
    When I open the Game layouts page
    Then the page has no "More for Default"
    When I choose "Export…" in the menu of "Terraria"
    Then the page doesn't say "Put its theme in"
    When I press "Cancel"
    And I choose "Export…" in the menu of "Racing"
    Then the page says "Neon goes by name, without the colour and font you changed on it."

  @core @overlays/nothing-private-in-a-game-file
  Scenario: Export it with its theme and without, and nothing private in either
    Given the counter "Deaths" is at 27
    And the goal "Nether fund" has:
      | what   | is      |
      | Raised | £40.00  |
      | Target | £100.00 |
    And Kettle_Kat donated £40.00 on Ko-fi
    When I export the game "Minecraft"
    Then ShowSteward saves the file "minecraft.showsteward-game"
    And the file "minecraft.showsteward-game" has:
      | what                     |
      | Deaths                   |
      | Nether fund              |
      | £100.00                  |
      | the theme "Creeper Cosy" |
    And the file "minecraft.showsteward-game" has none of these:
      | words            |
      | 27               |
      | £40.00           |
      | Kettle_Kat       |
      | any other viewer |
      | a sign-in        |
    When I export the game "Minecraft" without its theme
    Then ShowSteward saves the file "minecraft-2.showsteward-game"
    And the file "minecraft-2.showsteward-game" has none of these:
      | words                    |
      | the theme "Creeper Cosy" |
    And the file "minecraft.showsteward-game" is as I left it

  @core @overlays/game-that-cant-be-exported
  Scenario Outline: The file can't be made
    Given <what is wrong>
    When I export the game "Minecraft"
    Then I am told "<title>"
    And I am told what to do about it
    And no file is made

    Examples:
      | what is wrong                                  | title                          |
      | the file "Castle.png" can't be found           | One of its pictures is missing |
      | the picture "Castle.png" is more than 100 MB   | Its pictures are too big       |
      | the theme "Creeper Cosy" is too big for a file | Its theme is too big           |

  @core @overlays/exported-without-a-picture
  Scenario: A picture that is no longer in my media library
    Given I deleted the picture "Castle.png"
    When I export the game "Minecraft"
    Then ShowSteward saves the file "minecraft.showsteward-game"
    And the file "minecraft.showsteward-game" has none of these:
      | words      |
      | Castle.png |
    And I am told "One of its pictures isn't in your media library any more, so it can't go in the file."

  @screen @overlays/no-room-for-the-game-file
  Scenario: The file can't be saved where it goes
    Given there is no room where ShowSteward puts its exports
    And I am on the Game layouts page
    When I choose "Export…" in the menu of "Minecraft"
    And I press "Export"
    Then I can press "Try again"
    When I press "Save somewhere else…"
    And I save it in the folder "Games" as "minecraft.showsteward-game"
    Then the page says "Minecraft is exported"
    And the page says "minecraft.showsteward-game"
    And the page says "Games"

  @core @overlays/assistants-dont-share-games
  Scenario: AI assistants can't export or import a game
    Given my assistant is connected, and may:
      | permission |
      | everything |
    When my assistant asks what it can do
    Then my assistant can "Add a game"
    And my assistant can't "Export a game"
    And my assistant can't "Import a game"
