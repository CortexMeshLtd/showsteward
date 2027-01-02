Feature: Pick a theme for my overlay

  @screen @9d/four-overlay-themes
  Scenario: Every built-in theme is on show, or only those for a kind of game
    Given the theme "Marquee" is on stream
    When I open the Themes page
    Then the list "Come with ShowSteward" has 14 themes, from "Marquee" to "Heritage stripes"
    And each of them shows a sample alert, chat, a goal and now playing in its own look
    And only "Marquee" is marked as on stream
    When I press "Racing"
    Then the list "Come with ShowSteward" has 2 themes, from "Pit board" to "Heritage stripes"
    When I press "All"
    Then the list "Come with ShowSteward" has 14 themes, from "Marquee" to "Heritage stripes"

  @core @9d/theme-colour-and-font
  Scenario: A theme's colour and font change on stream at once, are remembered, and can be put back
    Given the theme "Neon" is on stream
    When I change the theme "Neon" to have:
      | what   | is         |
      | Colour | Hot pink   |
      | Font   | Typewriter |
    Then on stream, the theme draws:
      | part    | what   | is         |
      | Widgets | accent | Hot pink   |
      | Widgets | font   | Typewriter |
    And "Neon" is still a built-in theme
    When I put the theme "Marquee" on stream
    And I put the theme "Neon" on stream
    Then on stream, the theme draws:
      | part    | what   | is         |
      | Widgets | accent | Hot pink   |
      | Widgets | font   | Typewriter |
    When I change the theme "Neon" to have:
      | what   | is            |
      | Colour | its first one |
      | Font   | Theme default |
    Then on stream, the theme draws:
      | part    | what   | is         |
      | Widgets | accent | Neon's own |
      | Widgets | font   | Neon's own |

  @screen @9d/custom-colour-preview @looks/undo-a-themes-font
  Scenario: Any colour shows in the preview straight away, and Undo takes back one thing at a time
    Given I have the theme "Neon" open
    When I press "Another…"
    And I choose "#ff5fa8"
    Then the preview shows "the colour #ff5fa8"
    When I choose "Typewriter" for "Font"
    Then the preview shows "the font Typewriter"
    When I press "Undo"
    Then the preview shows "Neon's own font"
    And the preview shows "the colour #ff5fa8"
    When I press "Redo"
    Then the preview shows "the font Typewriter"
    And the preview shows "the colour #ff5fa8"

  @by-hand @to-build @looks/pick-a-colour-by-hand
  Scenario: The computer's own colour picker works
    Given I have Clean's Look open
    When I press "Another…" and drag about in the colour picker
    Then the preview follows the colour under my mouse

  @screen @9d/by-keyboard-only
  Scenario: Pick a theme with the keyboard only
    Given the theme "Neon" is on stream
    And I am on the Themes page
    When I go to "New theme" with the keyboard
    Then the keyboard goes on to these, in this order:
      | what                  |
      | the pages             |
      | the kinds of game     |
      | Open Marquee          |
      | Use Marquee on stream |
      | More for Marquee      |
    And the same three for every other theme
    And the page has no "Use Neon on stream"
    When I open the theme "Marquee"
    And I go to "Look" with the keyboard
    And I press the key "Right arrow"
    Then "Alerts" is chosen
