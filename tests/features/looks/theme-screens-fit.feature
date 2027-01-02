Feature: Themes in every size of window, and with the keyboard

  @screen @9e/smallest-import-and-export
  Scenario: Every page and question about a theme fits in every size of window
    Given my theme "My Marquee" has my own HTML for "Goal bar"
    When I open the Studio
    Then these pages fit in every size of window:
      | page                                  |
      | Import a theme, with My Marquee in it |
      | Export My Marquee                     |
    And the title and the main button of each are in view
    And these pages fit in every size of window:
      | page               |
      | My Marquee, Look   |
      | My Marquee, Alerts |

  @screen @9e/smallest-looks-screens @87/small-and-portrait
  Scenario: Every page about my own HTML fits in every size of window
    Given my theme "My Marquee" has my own HTML for:
      | widget     |
      | Goal bar   |
      | Alert card |
    And the cheer alert has:
      | what  | is                         |
      | Sizes | 1,000 or more, 100 or more |
    When I open the Studio
    Then these pages fit in every size of window:
      | page                      |
      | The HTML of Goal bar      |
      | The HTML of Alert card    |
      | Start from something else |
    And the title and the main button of each are in view
    And these pages fit in every size of window:
      | page                      |
      | The versions of that HTML |
      | Cheer                     |
      | The sizes of Cheer        |

  @screen @looks/smallest-questions-scroll
  Scenario: In the smallest window, a long question about a theme scrolls
    Given I have the theme "My Marquee"
    And the Studio is as small as it goes
    When I open "Export My Marquee"
    Then the middle of "Export My Marquee" scrolls with the mouse wheel and with the keyboard
    When I open "Import a theme"
    Then the middle of "Import a theme" scrolls with the mouse wheel and with the keyboard

  @screen @looks/message-over-no-button
  Scenario: In the smallest window, a message leaves the main buttons free
    Given I have the theme "My Marquee"
    And the Studio is as small as it goes
    When I open "Export My Marquee"
    And I press "Export"
    And I press "Save the theme file too"
    Then no message covers "Done" or "Open it to look"

  @screen @9e/four-cards-a-row @9e/narrow-tall-editor
  Scenario: Theme cards and a long name, on a full monitor and a portrait one
    Given I have the theme "Spooky Season 2026: Halloween Week"
    When the Studio is 1920 by 1080
    And I open the Themes page
    Then the theme cards sit in level rows, with their buttons inside them
    When I open the theme "Spooky Season 2026: Halloween Week"
    Then nothing is cut off
    When the Studio is on a portrait monitor
    Then nothing is cut off
    And the preview is above the settings

  @screen @looks/editor-one-at-a-time
  Scenario: The smallest window shows one part of the HTML's page at a time
    Given the HTML of "Alert card" is open in the theme "My Marquee"
    And the Studio is as small as it goes
    When I choose "Code"
    Then only "Code" is in view
    When I choose "Values and checks"
    Then only "Values and checks" is in view
    When I choose "Preview"
    Then only "Preview" is in view

  @screen @9e/themes-by-keyboard
  Scenario: Make a theme and go through its parts with the keyboard
    Given the theme "Marquee" is on stream
    When I open "New theme"
    And I press the key "Enter"
    Then the keyboard is on "Start from one of these"
    When I press the key "Enter"
    And I press the key "Right"
    Then the keyboard is on "A copy of Clean"
    When I press the key "Space"
    Then "A copy of Clean" is chosen
    When I press the key "Enter"
    Then "Clean copy" opens
    When I go to "Alert card" with the keyboard
    And I press the key "Right"
    Then "Chat" is chosen

  @screen @looks/back-by-keyboard
  Scenario: Back to the ways to start, with the keyboard
    When I open "Start from one of these"
    And I go to "Back" with the keyboard
    And I press the key "Enter"
    Then I can press:
      | button                  |
      | Start from one of these |
      | Start from nothing      |
      | Open a file             |
