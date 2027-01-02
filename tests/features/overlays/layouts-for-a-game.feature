Feature: A set of layouts for each game

  @screen @88/default-only
  Scenario: Before I have added a game
    Given I have the layout "Main"
    And I have no games
    When I open the Overlay layouts page
    And I press the key "Tab"
    And I press the key "Enter"
    And I press the key "Tab"
    Then the keyboard is on "Your layouts"
    And "Your layouts" says "Default"
    When I press the key "Tab"
    Then the keyboard is on "Add"
    When I open "Your layouts"
    Then these say:
      | what              | says                 |
      | Default           | On stream · 1 layout |
      | Duplicate Default |                      |
    And the page has no "Rename Default…"
    And the page has no "Delete Default…"
    When I open the Game layouts page
    Then the page says "No games yet"
    When I open the dashboard
    Then the page has no "Game layout"

  @screen @88/add-layouts
  Scenario: Add layouts for a game, by a name that isn't taken
    Given I have the workspace "Minecraft"
    And I am on the Overlay layouts page
    When I press "Add" on "Your layouts"
    And I press "Add"
    Then the page says "Give it a name."
    When I type "Default" in "Name"
    And I press "Add"
    Then the page says "You already have one called Default."
    When I type "minecraft" in "Name"
    And I press "Add"
    Then the page says "You already have one called Minecraft."
    When I type "Terraria" in "Name"
    And I press "Add"
    Then "Your layouts" says "Terraria"
    And the list "Layouts" has:
      | layout | scenes | green dot |
      | Main   | none   | no        |
    And the list "Widgets" has:
      | widget |
      | Alerts |
    And the page says "Not on stream. It shows when you pick a game that uses these layouts."

  @core @88/arrange-off-stream
  Scenario: Add and arrange a game's layouts without viewers seeing it
    Given OBS has the scenes:
      | scene         | layout |
      | Starting Soon | Main   |
      | Live Scene    | Main   |
      | BRB           | Main   |
    When I make the workspace "Minecraft"
    Then nothing changes in OBS
    And the workspace "Default" is on stream
    When I change the workspace "Minecraft" to have:
      | layout | widgets                  | scenes                         |
      | Main   | Alerts, Text, Event list | Starting Soon, Live Scene, BRB |
    Then the workspace "Default" is on stream
    And on stream, "Text" isn't showing
    And the workspace "Default" has:
      | layout | widgets | scenes                         |
      | Main   | Alerts  | Starting Soon, Live Scene, BRB |
    And the workspace "Minecraft" has:
      | layout | widgets                  | scenes                         |
      | Main   | Alerts, Text, Event list | Starting Soon, Live Scene, BRB |
    When I change the workspace "Minecraft" to have:
      | layout | widgets                  | scenes             |
      | Main   | Alerts, Text, Event list | Starting Soon, BRB |
    Then OBS has the scenes:
      | scene         | layout |
      | Starting Soon | Main   |
      | Live Scene    | Main   |
      | BRB           | Main   |
    And the workspace "Default" is on stream

  @screen @88/rename-and-duplicate
  Scenario: Rename and copy a game's layouts, and rename the game
    Given I have the workspace "Minecraft", with:
      | layout | widgets      | scenes     |
      | Main   | Alerts, Text | Live Scene |
    And I have the game "Minecraft", with:
      | what    | is        |
      | Layouts | Minecraft |
      | Theme   | Neon      |
    And I have the workspace "Minecraft" open
    When I choose "Rename Minecraft…" in the menu of "Your layouts"
    And I type "Blocks" in "Name"
    And I press "Rename"
    Then "Your layouts" says "Blocks"
    When I choose "Duplicate Blocks" in the menu of "Your layouts"
    Then I am told "Blocks copy is open"
    And the list "Layouts" has:
      | layout | scenes     |
      | Main   | Live Scene |
    And the settings of "Alerts" are open
    When I press "Remove"
    Then the workspace "Blocks" is as I left it
    When I open the Game layouts page
    And I choose "Rename…" in the menu of "Minecraft"
    And I type "Minecraft modded" in "Game"
    And I press "Rename"
    Then the list has:
      | Game             | Layouts | Theme   |
      | Default          | Default | Marquee |
      | Minecraft modded | Blocks  | Neon    |

  @screen @overlays/delete-names-the-layouts
  Scenario: Delete a game's layouts and the game, and see what other games miss
    Given I have the workspace "Blocks", with:
      | layout   |
      | Main     |
      | Building |
    And I have the game "Minecraft", with:
      | what    | is     |
      | Layouts | Blocks |
    And I have the game "Terraria", with:
      | what  | is                             |
      | Theme | a theme of mine, since deleted |
    And I have the workspace "Blocks" open
    When I choose "Delete Blocks…" in the menu of "Your layouts"
    Then I am asked "Delete Blocks?"
    And the page says "This deletes 2 layouts: Main, Building. You can undo it."
    And the page doesn't say "Minecraft"
    When I answer "Delete"
    And I open the Game layouts page
    Then "Minecraft" says "Its layouts were deleted, so it uses Default's. Choose others."
    And "Terraria" says "Its theme was deleted, so it uses Default's. Choose another."
    When I choose "Delete" in the menu of "Minecraft"
    Then I am told "Minecraft deleted"
    And I can press "Undo"
    And the keyboard is on "Add a game"

  @core @88/delete-in-use
  Scenario: Delete the layouts and the game that are on stream, and bring each back
    Given I have the workspace "Blocks", with:
      | layout | widgets      | scenes     |
      | Main   | Alerts, Text | Live Scene |
    And the theme "Marquee" is on stream
    And I have the game "Minecraft", with:
      | what    | is     |
      | Layouts | Blocks |
      | Theme   | Neon   |
    And the game "Minecraft" is on stream
    When I delete the workspace "Blocks"
    Then the workspace "Default" is on stream
    And on stream, "Text" isn't showing
    And the theme "Neon" is on stream
    When I undo "Blocks deleted"
    Then the workspace "Blocks" is as I left it
    And on stream, "Text" is showing
    When I delete the game "Minecraft"
    Then the game "Default" is on stream
    And the theme "Marquee" is on stream
    And the workspace "Blocks" is as I left it
    When I undo "Minecraft deleted"
    Then the game "Minecraft" is on stream
    And the game "Minecraft" is as I left it

  @screen @overlays/most-sets-of-layouts
  Scenario: As many games and sets of layouts as there can be
    Given I have as many "workspaces" as there can be
    And I have as many "games" as there can be
    When I open the Overlay layouts page
    Then I can't press "Add layouts", as "20 is the most"
    When I open the Game layouts page
    Then I can't press "Add a game", as "50 is the most"

  @screen @88/narrow-and-portrait
  Scenario: Little room for the drop-down of games and the row above a layout
    Given I have the game "Minecraft"
    And the game "Minecraft" is on stream
    And the dashboard is as small as it goes
    When I open the dashboard
    And I point at "Game layout"
    Then the page says "Game layout: Minecraft"
    And these are only icons, in a row one line high:
      | what        |
      | Game layout |
    When I open the Studio
    And the Studio is on a portrait monitor
    And I open the Overlay layouts page
    Then these are only icons, in a row one line high:
      | what        |
      | Snapping    |
      | Safe area   |
      | Demo in OBS |
