Feature: Renaming, removing and using a file of mine

  @screen @16/rename-picture @16/used-picture-not-removed
  Scenario: Rename a picture, and try to remove it while something uses it
    Given I added the file "my-picture.png"
    And I have the animation "Party", with:
      | what  | is             |
      | Files | my-picture.png |
    And I am on the Your files page
    When I choose "my-picture.png"
    And I choose "Rename…" in the menu of "my-picture.png"
    And I type "" in "Name"
    Then I can't press "Rename"
    And "my-picture.png" is in the list
    When I type "Pink card" in "Name"
    And I press "Rename"
    Then I am told "Renamed to Pink card"
    And "Used in" says "Party"
    When I choose "Remove…" in the menu of "Pink card"
    And I answer "Remove"
    Then the page says "Pink card was not removed"
    And "Pink card" is in the list

  @screen @16/remove-unused-file
  Scenario: Remove one that nothing uses
    Given I added the file "Pink card.png"
    And I am on the Your files page
    When I choose "Remove…" in the menu of "Pink card.png"
    Then I am asked "Remove Pink card.png?"
    When I press the key "Esc"
    Then "Pink card.png" is in the list
    When I choose "Remove…" in the menu of "Pink card.png"
    And I answer "Remove"
    Then I am told "Removed Pink card.png"
    And "Pink card.png" isn't in the list

  @core @media/renamed-file-still-works
  Scenario: A picture that something uses goes on showing, whatever I do to it
    Given I added the file "my-picture.png"
    And I have the animation "Party", with:
      | what  | is             |
      | Files | my-picture.png |
    When I rename my file "my-picture.png" to "Pink card"
    And I test the animation "Party"
    Then viewers see "Pink card"
    When I delete the file "Pink card"
    Then I am told "This file is used in one place. Change it to use something else first, so nothing breaks on stream."
    When I test the animation "Party"
    Then viewers see "Pink card"

  @core @media/kept-whatever-uses-it
  Scenario Outline: Whatever uses it, it is kept
    Given I added the file "<file>"
    And the file "<file>" is used by "<what>"
    When I delete the file "<file>"
    Then I am told "This file is used in one place. Change it to use something else first, so nothing breaks on stream."
    And the file "<file>" is added

    Examples:
      | file            | what                                         |
      | Goat scream.ogg | an alert                                     |
      | Goat scream.ogg | a command                                    |
      | Goat scream.ogg | a channel point reward                       |
      | Pink card.png   | a theme                                      |
      | Pink card.png   | a widget on my overlay                       |
      | Pink card.png   | a profile that isn't in use                  |
      | Pink card.png   | what I typed in an animation and didn't save |
      | Pink card.png   | an earlier version of an animation           |

  @screen @16/video-into-animation
  Scenario: Make an animation of my video
    Given I added the file "My video.mp4"
    And I am on the Your files page
    When I choose "My video.mp4"
    And I press "Make an animation of it"
    Then the animation "My video" opens
    And the animation "My video" has:
      | what           | is              |
      | Folder         | Base animations |
      | Where it shows | Whole screen    |
      | Files          | My video.mp4    |
