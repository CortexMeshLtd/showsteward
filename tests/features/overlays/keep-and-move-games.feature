Feature: Keep my games, or move them with my profile

  Background:
    Given I have these workspaces:
      | name        |
      | Blocks      |
      | Blocks copy |
    And I have the game "Minecraft", with:
      | what    | is     |
      | Layouts | Blocks |
      | Theme   | Neon   |
    And the game "Minecraft" is on stream

  @core @88/profile-file
  Scenario: Take my games to another profile, and leave my own as it is
    Given I have the workspace "Terraria"
    And I have the game "Terraria"
    And I saved my profile in the file "Kettle.showsteward"
    When I choose the file "Kettle.showsteward"
    And I answer "As a new profile"
    Then the new profile holds:
      | what            |
      | 3 layout groups |
      | 2 games         |
    When I switch to the new profile
    Then the game "Minecraft" is on stream
    And my workspaces are:
      | name        |
      | Default     |
      | Blocks      |
      | Blocks copy |
      | Terraria    |
    When I choose the game "Default"
    And I switch back to my own profile
    Then the game "Minecraft" is on stream
    And the theme "Neon" is on stream
    And the game "Minecraft" is as I left it
    And the workspace "Blocks" is as I left it
    And the workspace "Blocks copy" is as I left it

  @screen @overlays/profile-counts-games
  Scenario: The profile says how many games it has
    Given I am on the Backups and moving page
    When I press "Export…"
    Then the page says "2 layout groups"
    And the page says "1 game"

  @core @overlays/a-games-pictures-go-too
  Scenario: The picture of a game that isn't on stream goes in my set-up file
    Given I have the workspace "Terraria", with:
      | layout | widgets   |
      | Main   | a picture |
    When I save my profile in the file "Kettle.showsteward"
    Then the picture is in the file "Kettle.showsteward"

  @core @overlays/backup-brings-back-the-game
  Scenario: Put back a backup from before I changed game
    Given I have the backup "Yesterday", with:
      | what      | is      |
      | On stream | Default |
      | Theme     | Marquee |
    When I put back "Overlay" from the backup "Yesterday"
    Then the game "Default" is on stream
    And the theme "Marquee" is on stream

  @core @overlays/assistant-sets-a-game-up
  Scenario: An AI assistant adds a game, and can't put one on stream without being allowed to
    Given my assistant is connected, and may:
      | permission |
      | Set up     |
    When my assistant asks to "Add a game", with:
      | what | is       |
      | Name | Terraria |
    Then the AI assistants page lists:
      | line                      | buttons |
      | Added the game "Terraria" | Undo    |
    And I have the game "Terraria"
    And the game "Minecraft" is on stream
    When my assistant asks to 'Put the game layout "Default" on stream'
    Then my assistant is told:
      | words                                                                        |
      | ShowSteward has not given this assistant the "Control the stream" permission |
    And the game "Minecraft" is on stream
    And the theme "Neon" is on stream

  @core @overlays/assistant-game-with-html-asks
  Scenario: An AI assistant puts a game on stream with my own HTML only when I say yes
    Given my theme "Creeper Cosy" has my own HTML for "Goal bar"
    And I have the game "Terraria", with:
      | what  | is           |
      | Theme | Creeper Cosy |
    And my assistant is connected, and may:
      | permission         |
      | Control the stream |
    And "Ask me first" is off
    When my assistant asks to 'Put the game layout "Terraria" on stream'
    Then I am asked:
      | question                                 | why                                                                                                        |
      | Put the game layout "Terraria" on stream | The theme "Creeper Cosy" has HTML of its own for 1 kind of widget, and your overlay would start showing it. |
    When I answer "Not now"
    Then the game "Minecraft" is on stream
    When my assistant asks to 'Put the game layout "Terraria" on stream'
    And I answer "Allow"
    Then the game "Terraria" is on stream
