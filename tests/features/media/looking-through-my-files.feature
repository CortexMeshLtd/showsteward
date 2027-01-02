Feature: Looking through my files

  Background:
    Given I added these files:
      | name             | kind    | size |
      | Pink card.png    | Picture | 1 MB |
      | party-parrot.mp4 | Video   | 6 MB |
      | Goat scream.ogg  | Sound   | 3 MB |
      | Plumbo.ttf       | Font    | 2 MB |

  @screen @14/tabs-and-filters
  Scenario: Every kind has its own heading, and can be narrowed down
    When I open the Themes page
    Then I can press:
      | button     |
      | Themes     |
      | Animations |
      | Your files |
    When I choose "Your files"
    Then "All" is chosen
    And "Pink card.png" is in the list "Pictures"
    And "party-parrot.mp4" is in the list "Videos"
    And "Goat scream.ogg" is in the list "Sounds"
    And "Plumbo.ttf" is in the list "Fonts"
    And the page says "12 MB, stored locally on this PC"
    When I press "Pictures"
    Then the list has 1 file
    And "Pink card.png" is in the list
    When I press "All"
    And I press "Mine only"
    Then the list has 4 files
    When I press "Built-in only"
    Then "Mine only" isn't chosen
    And the list has 22 files

  @screen @15/files-under-mine @15/no-licence-reminders
  Scenario: What I added is mine, and nothing nags me about rights
    Given I am on the Your files page
    When I press "Mine only"
    Then the list has 4 files
    And "Plumbo.ttf" writes "mossy_owl just followed" in its own letters
    And the page doesn't say "ShowSteward doesn't check the rights"
    When I press "Mine only"
    Then the list has 26 files

  @screen @14/sound-details-and-uses @14/built-in-files-kept
  Scenario: What there is to know about a file
    Given I have the animation "Party", with:
      | what  | is     |
      | Files | Whoosh |
    And I am on the Your files page
    When I type "whoosh" in "Search your files"
    And I choose "Whoosh"
    Then "From" says "Built-in"
    And "Used in" says "Party"
    And the page says:
      | words  |
      | Format |
      | Size   |
      | Length |
    When I open "More"
    Then I can't press "Rename…"
    And I can't press "Remove…"
    When I press the key "Esc"
    And I type "horn" in "Search your files"
    Then the list has:
      | Name       |
      | Airhorn    |
      | Clown horn |
    When I type "" in "Search your files"
    And I choose "Pink card.png"
    Then "Used in" says "Not used yet"

  @screen @media/used-in-keeps-up
  Scenario: What uses a file is right as soon as it changes
    Given I have the animation "Party", with:
      | what  | is     |
      | Files | Whoosh |
    And I am on the Your files page
    When I choose "Whoosh"
    Then "Used in" says "Party"
    When the animation "Party" is deleted in another window
    Then "Used in" says "Not used yet"

  @screen @media/same-files-everywhere
  Scenario Outline: The same files are there wherever I choose one
    When I choose a file for "<what>"
    Then "<file>" is in the list

    Examples:
      | file            | what                   |
      | Pink card.png   | an animation           |
      | Pink card.png   | a widget on my overlay |
      | Pink card.png   | a theme's HTML         |
      | Goat scream.ogg | an alert's sound       |
