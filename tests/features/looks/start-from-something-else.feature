Feature: Start a widget's HTML from something else, or from a file

  Background:
    Given the theme "My Marquee" is on stream
    And my theme "Night shift" has my own HTML for "Goal bar"

  @screen @86/start-from-else
  Scenario: Start my goal bar again from almost nothing, and undo it
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I choose "Start from something else…" in the menu of "More"
    Then I can press:
      | button           |
      | Night shift's    |
      | The built-in one |
      | Almost empty     |
      | A file…          |
    And these are drawn side by side:
      | what             | HTML              |
      | Night shift's    | my own HTML       |
      | The built-in one | the built-in HTML |
    And the page says "This replaces My Marquee's goal bar. Undo brings it back."
    When I choose "Almost empty"
    And I press "Use this one"
    Then the editor has "only the goal bar's values, with no styling"
    And the page says "HTML not saved"
    When I press "Undo"
    Then the editor has "the HTML I had"

  @core @86/import-and-export-look @looks/start-from-another-theme
  Scenario: Goal bars started from a file and from another theme, and neither is changed by it
    Given in the theme "My Marquee", "Goal bar" is drawn with "a red bar, with a picture and a font"
    When I save the HTML of "Goal bar" in "My Marquee" to the file "My goal bar.showsteward-look"
    And I start the HTML of "Goal bar" in "Creeper Cosy" from "My goal bar.showsteward-look"
    Then my unsaved HTML for "Goal bar" in "Creeper Cosy" is "a red bar, with a picture and a font"
    And on stream, "Goal bar" looks as it did
    When I save the theme "Creeper Cosy"
    Then in the theme "Creeper Cosy", "Goal bar" is drawn with "a red bar, with a picture and a font"
    When I start the HTML of "Goal bar" in "Creeper Cosy" from "Night shift"
    And I change the HTML of "Goal bar" in "Creeper Cosy" to "a blue bar"
    And I save the theme "Creeper Cosy"
    Then in the theme "Creeper Cosy", "Goal bar" is drawn with "a blue bar"
    And in the theme "Night shift", "Goal bar" is drawn with "my own HTML"
    And in the theme "My Marquee", "Goal bar" is drawn with "a red bar, with a picture and a font"

  @core @looks/start-only-from-what-works
  Scenario Outline: Only HTML that is ready to use is offered
    Given in the theme "Lava lair", "<widget>" is drawn with <HTML>
    When I look for something to start "Goal bar" from
    Then I <can> start from "Lava lair"

    Examples:
      | widget   | HTML                                      | can   |
      | Goal bar | "my own HTML"                             | can   |
      | Counter  | "my own HTML"                             | can't |
      | Goal bar | HTML from a file that I haven't looked at | can't |
      | Goal bar | HTML with a mistake in it                 | can't |

  @screen @looks/file-is-drawn-before-use
  Scenario: Save my goal bar to a file, and see what is in a file before I use it
    Given my theme "My Marquee" has my own HTML for "Goal bar"
    And the HTML of "Goal bar" is open in the theme "My Marquee"
    When I choose "Save this widget to a file…" in the menu of "More"
    Then I am told "Saved as my-marquee-goal-bar.showsteward-look"
    And "my-marquee-goal-bar.showsteward-look" is with my other exports
    When I choose "Start from something else…" in the menu of "More"
    And I choose "A file…"
    And I press "Use this one"
    And I choose the file "Red goal bar.showsteward-look"
    Then I can't press "Use it"
    When the preview has drawn it
    Then the preview is drawn with "the file's HTML"
    And the page says:
      | words                                               |
      | Its HTML and CSS                                    |
      | your stream doesn't change until you save the theme |
    When I press "Use it"
    Then the editor has "the file's HTML"
    And in the theme "My Marquee", "Goal bar" is drawn with "my own HTML"
    When I press "Undo"
    Then the editor has "the HTML I had"

  @screen @86/file-with-mistake
  Scenario: A file for something else is refused, and one with a mistake can be put right in the editor
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    And I have these files:
      | name                          | what is in it | HTML, line 4                           |
      | Deaths.showsteward-look       | a counter     |                                        |
      | Red goal bar.showsteward-look | a goal bar    | something that runs when it is clicked |
    When I choose "Start from something else…" in the menu of "More"
    And I choose "A file…"
    And I press "Use this one"
    And I choose the file "Deaths.showsteward-look"
    Then the page says "This file is for counters"
    And the page has no "Use it"
    When I press "Choose a different file"
    And I choose the file "Red goal bar.showsteward-look"
    Then the page says:
      | words                     |
      | It can't be used as it is |
      | HTML, line 4              |
    And the page has no "Use it"
    When I press "Open in the editor"
    Then the editor has "the file's HTML"
    And the page says "HTML, line 4"
    And I can't press "Save"
    When I put the HTML of "Goal bar" right
    Then I can press "Save"

  @core @86/pictures-too-large
  Scenario Outline: Files that can't be a goal bar change nothing
    Given I have the file "<file>", with:
      | what          | is       |
      | What is in it | <inside> |
    When I start the HTML of "Goal bar" in "My Marquee" from "<file>"
    Then I am told "<words>"
    And I have no unsaved HTML in "My Marquee"
    And in the theme "My Marquee", "Goal bar" is drawn with "the built-in HTML"

    Examples:
      | file                      | inside                          | words                                                                                                                           |
      | Deaths.showsteward-look   | a counter                       | The HTML in this file is for a counter, and this is for a goal bar. Nothing was added.                                          |
      | Cat.png                   | a photo                         | This file couldn't be read                                                                                                      |
      | Empty.showsteward-look    | nothing                         | This file couldn't be read                                                                                                      |
      | Big wood.showsteward-look | a picture wood.png, 6000 x 5400 | Its pictures come to 32.4 million pixels, and it can have 32 million. The largest is wood.png, at 6000 x 5400: make it smaller. |
