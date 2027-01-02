Feature: Exporting an animation to share

  Background:
    Given I have the animation "My text pop", with:
      | what                   | is                                  |
      | Files                  | Pink card.png (1 MB), Plumbo (2 MB) |
      | Fonts of this computer | Segoe UI                            |

  @screen @31/export-from-editor @31/name-and-made-by @31/licence-choices @31/file-name-and-no-code @animations/made-by-my-real-channel
  Scenario: Export it from the editor
    Given I signed in to Twitch as "CosyCorner"
    And I have the animation "My text pop" open
    When I open "More"
    And I choose "Export…"
    Then "Name they see" has the words "My text pop"
    And "Made by" has the words "CosyCorner"
    And the page says:
      | words                                                                    |
      | They will see: My text pop                                               |
      | my-text-pop.showsteward-anim                                             |
      | No scripts can go in, so nothing in it can run as a program.             |
      | Nothing about your channel, sign-ins or which alerts use it is included. |
      | It needs ShowSteward 0.1.0-beta.8 or newer to open.                      |
    And I can choose these for "Credit and licence":
      | choice                           |
      | Free to use, please credit me    |
      | Free to use, no credit needed    |
      | Only for the person I send it to |
      | Something else (write below)     |
    When I type "The night the whole village came to build a bridge over the river and nobody went to bed till dawn ok" in "Name they see"
    Then the page says "They will see: The night the whole village came to build a bridge over the river and nobody…"

  @screen @31/export-from-library @31/whats-included @31/show-exports-folder
  Scenario: Choose what goes in it, from its folder
    Given I am not signed in to Twitch
    And I have the folder "Base animations" open
    When I choose "Export…" in the menu of "My text pop"
    Then "Made by" is empty
    And the list "What is included" has:
      | What          | Goes in  | Size   |
      | The animation | on       | 1 KB   |
      | Pink card.png | on       | 1.0 MB |
      | Plumbo        | on       | 2.0 MB |
      | Segoe UI      | Left out |        |
    And "Segoe UI" says "people without it will see Nunito instead."
    And the page says "3.0 MB in total"
    And I can't press "The animation"
    When I turn off "Pink card.png"
    Then the page says "2.0 MB in total"
    When I press "Export file"
    And I close the save box
    Then no file is made
    And "Pink card.png" is off
    When I press "Show the exports folder"
    Then my exports folder opens

  @core @animations/made-by-me
  Scenario: Whose name is on it, and what is in the file
    Given I signed in to Twitch as "CosyCorner"
    And I have the animation "Party", with:
      | what    | is       |
      | Made by | Rookwood |
    When I export the animation "My text pop"
    Then the file "my-text-pop.showsteward-anim" has:
      | what    | is                    |
      | Made by | CosyCorner            |
      | Files   | Pink card.png, Plumbo |
    When I export the animation "Party"
    Then the file "party.showsteward-anim" has:
      | what    | is       |
      | Made by | Rookwood |
    When I copy the animation "Hype burst"
    And I export the animation "Hype burst (mine)"
    Then the file "hype-burst.showsteward-anim" has:
      | what | is         |
      | Name | Hype burst |
    When I disconnect Twitch
    And I export the animation "My text pop", with:
      | what     | is            |
      | Left out | Pink card.png |
    Then the file "my-text-pop.showsteward-anim" has:
      | what    | is     |
      | Made by |        |
      | Files   | Plumbo |

  @core @animations/nothing-of-mine-in-the-file
  Scenario: Nothing about me is in the file
    Given I signed in to Twitch as "CosyCorner"
    And "Follow" plays the animation "My text pop"
    When I export the animation "My text pop", with:
      | what    | is |
      | Made by |    |
    Then the file "my-text-pop.showsteward-anim" has none of these:
      | words                   |
      | my channel's name       |
      | my Twitch sign-in       |
      | a folder of my computer |
      | what plays it           |

  @screen @31/save-export-file
  Scenario: Save the file
    Given I have the folder "Base animations" open
    When I choose "Export…" in the menu of "My text pop"
    And I press "Export file"
    And I save it where it suggests
    Then ShowSteward saves the file "Videos\ShowSteward\Exports\my-text-pop.showsteward-anim"
    And I am told "Saved to Videos\ShowSteward\Exports"
    And I am told "my-text-pop.showsteward-anim, 3.0 MB"
