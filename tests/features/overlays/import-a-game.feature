Feature: Add a game from a friend's file

  Background:
    Given I have the file "minecraft.showsteward-game", with:
      | what           | is                                        |
      | Game           | Minecraft                                 |
      | Layouts        | Main for Live Scene, and Building for BRB |
      | Theme          | Creeper Cosy, with HTML for "Goal bar"    |
      | In the layouts | a picture, Counter: Deaths                |
    And I have the game "Minecraft", with:
      | what  | is           |
      | Theme | Creeper Cosy |
    And OBS has the scenes:
      | scene         |
      | Starting Soon |
      | Live Scene    |
      | Pause         |

  @screen @89/import-facts-and-scenes
  Scenario: See what is in the file, look at its HTML, add the game and take it back
    Given I am on the Game layouts page
    When I press "Import a game…"
    And I choose the file "minecraft.showsteward-game"
    Then the page says:
      | words                                                         |
      | 2 layouts · the Creeper Cosy (2) theme · 1 picture or sound   |
      | You have a Minecraft already, so this one is added beside it. |
      | Its scene was BRB, which you don't have                       |
      | Adds a counter: Deaths. It starts from nothing.               |
      | Its theme has HTML for 1 widget                               |
      | Its scene was called Live Scene too                           |
      | Nothing changes on stream until you pick it on the Dashboard. |
    And "Game" has the words "Minecraft 2"
    And these say:
      | what               | says         |
      | Scene for Main     | Live Scene   |
      | Scene for Building | Choose later |
    And I can't choose "Live Scene (Main has it)" for "Scene for Building"
    And I can't press "Add game"
    And I can press "Add without the HTML"
    When I press "Look at it"
    And 3 seconds pass
    And I press "Keep it"
    Then the page says "You kept it."
    When I press "Add game"
    And 1 second passes
    And I press "Undo"
    Then I am told "Minecraft 2 taken out"
    And I am told "Everything is as it was before the file."

  @screen @overlays/game-name-taken
  Scenario: Give the game from a file a name of its own
    Given I am on the Game layouts page
    When I press "Import a game…"
    And I choose the file "minecraft.showsteward-game"
    And I type "minecraft" in "Game"
    And I press "Add without the HTML"
    Then the page says "Minecraft is in the list already."
    When I type "Skyblock" in "Game"
    And I press "Add without the HTML"
    And 1 second passes
    Then I am told "Skyblock added"

  @core @89/look-at-its-html @89/undo-import
  Scenario: Look at the file and leave it, add the game, and take it all back
    Given the game "Default" is on stream
    When I choose the file "minecraft.showsteward-game"
    Then nothing is saved
    When I add the game from the file, with:
      | what               | is    |
      | Its HTML           | kept  |
      | Scene for Building | Pause |
    Then the game "Minecraft 2" has:
      | what    | is               |
      | Layouts | Minecraft 2      |
      | Theme   | Creeper Cosy (2) |
    And the workspace "Minecraft 2" has:
      | layout   | scenes     |
      | Main     | Live Scene |
      | Building | Pause      |
    And my theme "Creeper Cosy (2)" has my own HTML for "Goal bar"
    And the game "Minecraft" is as I left it
    And the game "Default" is on stream
    When I undo "Minecraft 2 added. Pick it on the Dashboard to use it."
    Then I have none of these:
      | what                         |
      | the game "Minecraft 2"       |
      | the workspace "Minecraft 2"  |
      | the theme "Creeper Cosy (2)" |
      | the counter "Deaths"         |
      | the picture from the file    |
    And the game "Minecraft" is as I left it
    And the theme "Creeper Cosy" is as I left it

  @core @overlays/game-added-without-its-html
  Scenario: Add it without the HTML
    When I choose the file "minecraft.showsteward-game"
    And I add the game from the file, with:
      | what     | is       |
      | Its HTML | left out |
    Then the game "Minecraft 2" has:
      | what  | is               |
      | Theme | Creeper Cosy (2) |
    And the theme "Creeper Cosy (2)" has:
      | what                 | is                                 |
      | Colours              | those in the file                  |
      | The HTML of Goal bar | that of the theme it was made from |

  @core @overlays/counter-of-the-same-name-used
  Scenario: I have a counter and a goal of the same name already
    Given I have the counter "Deaths", with:
      | what    | is      |
      | At      | 12      |
      | Command | !deaths |
    And I have the goal "New subs", with:
      | what   | is |
      | At     | 12 |
      | Target | 50 |
    And I have the file "with-a-goal.showsteward-game", with:
      | what           | is                                                                 |
      | Game           | Minecraft                                                          |
      | In the layouts | Counter: Deaths, Goal bar: New subs, which counts the same as mine |
    When I choose the file "with-a-goal.showsteward-game"
    And I add the game from the file
    Then the workspace "Minecraft 2" has:
      | widget             | says     |
      | Counter: Deaths    | 12       |
      | Goal bar: New subs | 12 of 50 |
    And my counters are:
      | name   | at | command |
      | Deaths | 12 | !deaths |
    And my goals are:
      | name     | at | target |
      | New subs | 12 | 50     |

  @core @overlays/game-fitted-to-my-canvas
  Scenario: My canvas is another size
    Given I have the file "wide.showsteward-game", with:
      | what   | is           |
      | Game   | Minecraft    |
      | Canvas | 1920 by 1080 |
    And my canvas is 1080 by 1920
    When I choose the file "wide.showsteward-game"
    And I add the game from the file
    Then every widget of the workspace "Minecraft 2" is inside my canvas
    And every widget of the workspace "Minecraft 2" is in the corner it was in

  @screen @overlays/import-with-obs-closed
  Scenario: ShowSteward doesn't know my scenes yet
    Given ShowSteward has never seen my scenes in OBS
    And I am on the Game layouts page
    When I press "Import a game…"
    And I choose the file "minecraft.showsteward-game"
    Then these say:
      | what               | says         |
      | Scene for Main     | Choose later |
      | Scene for Building | Choose later |
    And the page says "Your scenes aren't known yet. Connect to OBS and import it again, or choose them later in Overlay layouts."

  @core @overlays/undo-import-keeps-what-i-use
  Scenario Outline: Undo keeps what I have used since
    Given I added the game "Minecraft 2" from a friend's file
    When I <use it>
    And I undo "Minecraft 2 added. Pick it on the Dashboard to use it."
    Then there is no game "Minecraft 2"
    And I am told "<what stays>"
    And nothing else from the file is left

    Examples:
      | use it                                                  | what stays                                                                                                                                                                                      |
      | change the layouts of "Minecraft 2"                     | Its layouts stay, because you have changed them. The counter Deaths stays, because something else uses it. One of its pictures or fonts stays in your media library, because something uses it. |
      | add the game "Racing" with the theme "Creeper Cosy (2)" | Creeper Cosy (2) stays, because Racing uses it.                                                                                                                                                 |
      | add 1 to the counter "Deaths"                           | The counter Deaths stays, because it has been used or changed.                                                                                                                                  |
      | add the game "Racing" with the layouts of "Minecraft 2" | Its layouts stay, because Racing uses them. Creeper Cosy (2) stays, because Racing uses it. The counter Deaths stays, because something else uses it. One of its pictures or fonts stays in your media library, because something uses it.      |

  @core @overlays/undo-import-refused
  Scenario: It can't be taken back while it is on stream
    Given I added the game "Minecraft 2" from a friend's file
    When I choose the game "Minecraft 2"
    And I undo "Minecraft 2 added. Pick it on the Dashboard to use it."
    Then I am told "Minecraft 2 is on your stream now. Pick another game first."
    And the game "Minecraft 2" is on stream

  @core @overlays/game-file-changed-since
  Scenario: The file changes while I look at it
    When I choose the file "minecraft.showsteward-game"
    And another program writes something else in the file "minecraft.showsteward-game"
    And I add the game from the file, with:
      | what     | is       |
      | Its HTML | left out |
    Then I am told "The file has changed since you looked at it, so nothing was added. Import it again."
    And nothing is saved

  @core @overlays/import-cut-short
  Scenario: ShowSteward closes half way through adding it
    When I choose the file "minecraft.showsteward-game"
    And ShowSteward crashes while it adds the game from the file
    And I start ShowSteward
    Then I have none of these:
      | what                         |
      | the game "Minecraft 2"       |
      | the workspace "Minecraft 2"  |
      | the theme "Creeper Cosy (2)" |
      | the picture from the file    |
    And the game "Minecraft" is as I left it
