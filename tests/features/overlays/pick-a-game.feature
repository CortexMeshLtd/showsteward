Feature: Pick a game, and its layouts and theme go on stream

  Background:
    Given I have these workspaces:
      | name      | layout | widgets                  |
      | Default   | Main   | Alerts                   |
      | Minecraft | Main   | Alerts, Text, Event list |
    And I have the game "Minecraft", with:
      | what    | is        |
      | Layouts | Minecraft |
      | Theme   | Neon      |
    And the theme "Marquee" is on stream

  @screen @88/add-game
  Scenario: Add a game, by a name that isn't taken
    Given I am on the Game layouts page
    When I press "Add a game"
    And I press "Add game"
    Then the page says "Give the game a name."
    When I type "Minecraft" in "Game"
    And I press "Add game"
    Then the page says "Minecraft is in the list already."
    When I type "MINECRAFT" in "Game"
    And I press "Add game"
    Then the page says "Minecraft is in the list already."
    When I type "Terraria" in "Game"
    And I choose "Minecraft" for "Layouts"
    And I choose "Neon" for "Theme"
    And I press "Add game"
    Then I am told "Terraria added. Pick it on the Dashboard to use it."
    And the list has:
      | Game      | Layouts   | Theme   | On stream |
      | Default   | Default   | Marquee | yes       |
      | Minecraft | Minecraft | Neon    |           |
      | Terraria  | Minecraft | Neon    |           |

  @screen @overlays/games-on-the-dashboard
  Scenario: Pick a game on the dashboard
    When I open the dashboard
    And I open "Game layout: Default"
    Then "Default" is chosen
    And "Minecraft" says "Minecraft layouts · Neon"
    When I choose "Minecraft"
    Then I am told "Minecraft is on stream"
    And the dashboard says "Minecraft"

  @screen @overlays/pages-say-which-game
  Scenario: The Studio says which game is on stream, and when a change to it is
    Given the game "Minecraft" is on stream
    When I open the Game layouts page
    Then "Minecraft" says "On stream"
    When I choose "Clean" for "Theme for Minecraft"
    Then I am told "Changed on stream"
    When I open the workspace "Minecraft"
    Then the page says "Showing in OBS now"

  @screen @overlays/game-seen-in-its-theme
  Scenario: See a game's layouts in another theme while they are off stream
    Given the scene "Gameplay" has the overlay sources of 4 workspaces
    When I open the workspace "Minecraft"
    Then the page says "Gameplay holds 4 overlay sources. OBS keeps a page loaded for each."
    When I choose "Clean" for "Seen in"
    Then the preview is drawn in the theme "Clean"
    And the page says "Only here. On stream these layouts have Neon."
    When I choose "Neon (its own)" for "Seen in"
    Then the preview is drawn in the theme "Neon"
    And the page doesn't say "Only here."

  @core @88/pick-on-dashboard
  Scenario: Pick a game during an alert, and go back to my usual layouts
    Given OBS is connected
    And Kettle_Kat's follow alert is playing
    When I choose the game "Minecraft"
    Then the game "Minecraft" is on stream
    And the theme "Neon" is on stream
    And on stream, "Text" is showing
    And on stream, "Event list" is showing
    And OBS draws the overlay sources of "Minecraft" only
    And Kettle_Kat's follow alert is playing
    When Kettle_Kat's follow alert finishes
    Then no alert plays
    When ShowSteward restarts
    Then the game "Minecraft" is on stream
    And the theme "Neon" is on stream
    When I choose the game "Default"
    Then the theme "Marquee" is on stream
    And on stream, "Text" isn't showing
    And OBS draws the overlay sources of "Default" only

  @core @overlays/hidden-by-me-stays-hidden
  Scenario: An overlay source I hid in OBS stays hidden when I go back to its game
    Given OBS is connected
    And the game "Default" is on stream
    And the workspaces' layouts are on these scenes:
      | workspace | layout | scenes        |
      | Default   | Main   | Gameplay, BRB |
      | Minecraft | Main   | Gameplay      |
    When I hide "ShowSteward Overlay: Main" in the scene "BRB" in OBS
    And I choose the game "Minecraft"
    Then OBS draws the overlay sources of "Minecraft" only
    When I choose the game "Default"
    Then OBS shows "ShowSteward Overlay: Main" in the scene "Gameplay"
    And OBS doesn't show "ShowSteward Overlay: Main" in the scene "BRB"

  @core @overlays/game-picked-while-obs-closed
  Scenario: A game picked while OBS is closed is the only one OBS draws when it opens
    Given the game "Default" is on stream
    And the workspaces' layouts are on these scenes:
      | workspace | layout | scenes        |
      | Default   | Main   | Gameplay, BRB |
      | Minecraft | Main   | Gameplay      |
    And OBS is closed
    When I choose the game "Minecraft"
    And OBS opens
    Then OBS draws the overlay sources of "Minecraft" only

  @core @overlays/game-theme-cant-be-used
  Scenario: The game's theme can't be put on stream
    Given the game "Default" is on stream
    And "the theme on stream" can't be saved, as "The disk is full."
    When I choose the game "Minecraft"
    Then I am told "Nothing was changed on stream, because the theme could not be: The disk is full."
    And the game "Default" is on stream
    And the theme "Marquee" is on stream

  @core @88/change-while-on-stream
  Scenario: Change the layouts and the theme of a game that is on stream
    Given the game "Minecraft" is on stream
    When I change the game "Minecraft" to have:
      | what    | is      |
      | Layouts | Default |
    Then on stream, "Text" isn't showing
    And the theme "Neon" is on stream
    When I change the game "Minecraft" to have:
      | what    | is        |
      | Layouts | Minecraft |
    Then on stream, "Text" is showing
    And the theme "Neon" is on stream
    When I change the game "Minecraft" to have:
      | what  | is    |
      | Theme | Clean |
    Then the theme "Clean" is on stream
    And on stream, "Text" is showing
    When I choose the theme "Cosy"
    And I change the game "Minecraft" to have:
      | what    | is      |
      | Layouts | Default |
    Then the theme "Cosy" is on stream
    And on stream, "Text" isn't showing
    When I choose the game "Default"
    Then the theme "Marquee" is on stream

  @core @overlays/hotkey-picks-a-game
  Scenario: Only I pick the game, also with a hotkey or a deck button
    Given I am live
    And the game "Default" is on stream
    And I set the hotkey "Game layout: Default" to "Ctrl + Alt + G"
    And my phone's deck has the buttons:
      | button                 | label     |
      | Game layout: Minecraft | Minecraft |
    When I change my category to "Minecraft"
    Then my category is "Minecraft"
    And the game "Default" is on stream
    When I change the game "Minecraft" to have:
      | what  | is    |
      | Theme | Clean |
    Then the theme "Marquee" is on stream
    And the game "Default" is on stream
    When I press "Minecraft" on my phone
    Then the game "Minecraft" is on stream
    And the theme "Clean" is on stream
    When I use the hotkey "Ctrl + Alt + G"
    Then the game "Default" is on stream
    And the theme "Marquee" is on stream

  @screen @88/hotkey-and-deck
  Scenario: Choose a game for a hotkey and for a deck button
    Given I am on the Hotkeys page
    When I press "Add a hotkey"
    And I choose "Game layout: Default"
    Then the page says "Game layout: Default"
    When I choose "Game layout: Minecraft"
    Then the page says "Game layout: Minecraft"
    When I open the Deck layout page
    And I put "Game layout" on an empty place
    And I choose "Minecraft"
    Then the page says 'Put the game layout "Minecraft" on stream'

  @by-hand @to-build @88/alert-carries-on @overlays/imported-game-looks-right
  Scenario: Pick a friend's game during an alert, in my real OBS
    Given I added the game "Minecraft 2" from a friend's file
    And an alert with a sound is playing in OBS
    When I choose the game "Minecraft 2"
    Then I see and hear the alert once, to its end
    And what moves, comes or goes does so with a short fade
    And the layouts, the picture and the theme look as they do for my friend
    And the counter "Deaths" is at 0
