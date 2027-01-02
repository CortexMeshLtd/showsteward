Feature: An assistant makes me a theme

  Background:
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And the theme "Marquee" is on stream

  @core @32a/theme-from-words
  Scenario: A new theme waits under my own themes, and Undo takes it and its picture away
    When my assistant asks to 'Create the overlay theme "Lava lair"', with:
      | what    | is                |
      | Accent  | #ff5a1f           |
      | Picture | lava.png, it drew |
    Then the theme "Lava lair" has:
      | what               | is       |
      | Accent             | #ff5a1f  |
      | Pictures and fonts | lava.png |
      | On stream          | no       |
    And the theme "Marquee" is on stream
    When I put the theme "Lava lair" on stream
    And I undo 'Created the overlay theme "Lava lair"'
    Then the theme "Lava lair" is on stream
    And I am told 'Your overlay uses "Lava lair" now, so it stays. Pick another theme first.'
    When I put the theme "Marquee" on stream
    And I undo everything my assistant did
    Then there is no theme "Lava lair"
    And there is no picture "lava.png"

  @core @looks/change-to-my-theme-undone
  Scenario: It changes a theme of mine, and Undo puts it back
    Given I have the theme "Creeper Cosy", with:
      | what                | is   |
      | Alert card's border | 3 px |
    When my assistant asks to 'Change the borders of the theme "Creeper Cosy"', with:
      | what                | is   |
      | Alert card's border | 9 px |
    Then the theme "Creeper Cosy" has:
      | what                | is   |
      | Alert card's border | 9 px |
    When I undo 'Changed the overlay theme "Creeper Cosy"'
    Then the theme "Creeper Cosy" has:
      | what                | is   |
      | Alert card's border | 3 px |

  @core @looks/asks-before-my-html-goes
  Scenario: It asks before it takes a theme with my HTML off the stream
    Given my theme "Creeper Cosy" has my own HTML for "Goal bar"
    And "Ask me first before costly actions" is off
    When I put the theme "Creeper Cosy" on stream
    And my assistant asks to 'Put the theme "Clean" on stream'
    Then I am asked 'Switch the overlay theme to "Clean"'
    When I answer "Not now"
    Then the theme "Creeper Cosy" is on stream


  @core @looks/assistant-asks-for-my-files
  Scenario Outline: It always asks before it takes a file from my computer or puts HTML on stream
    Given my theme "Creeper Cosy" has my own HTML for "Goal bar"
    And "Ask me first before costly actions" is <on or off>
    When my assistant asks to 'Add the font "lava.ttf" from my computer'
    Then I am asked:
      | question                         | why      |
      | Add 1 file to your media library | lava.ttf |
    And there is no font "lava.ttf"
    When I answer "Not now"
    Then there is no font "lava.ttf"
    And my assistant is told "so it was not done"
    When my assistant asks to 'Add the font "lava.ttf" from my computer'
    And I answer "Allow"
    Then I have the font "lava.ttf"
    When my assistant asks to 'Put the theme "Creeper Cosy" on stream'
    Then I am asked 'Switch the overlay theme to "Creeper Cosy"'
    And the theme "Marquee" is on stream
    When I answer "Allow"
    Then the theme "Creeper Cosy" is on stream

    Examples:
      | on or off |
      | on        |
      | off       |

  @core @looks/assistant-never-changes-a-built-in-theme
  Scenario: A built-in theme is copied, never changed
    When my assistant asks to 'Change the borders of the theme "Cosy"'
    Then the theme "Cosy" is as I left it
    And my assistant is told "That theme comes with ShowSteward and stays as it is: make a copy"

  @by-hand @to-build @looks/whole-theme-in-my-own-words
  Scenario: A whole theme from a real assistant
    Given a real assistant may suggest HTML too
    When I ask it, in my own words, for a theme with every widget in it
    Then it makes the theme and suggests HTML for each widget and for alerts
    And it looks good enough to stream with
