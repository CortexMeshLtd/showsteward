Feature: Making a theme of my own

  @screen @9e/no-own-themes-yet
  Scenario: From no themes of my own to a plain one
    Given I have no themes
    And the theme "Cosy" is on stream
    When I open the Themes page
    Then "Your themes" says "No themes of your own yet"
    And "New theme" is on the page 1 time, at the top
    And every theme under "Come with ShowSteward" says "Open"
    And "Cosy" says "On stream"
    When I press "New theme"
    Then "Name" has the words "My theme"
    And I can press:
      | button                            |
      | Start from one of these           |
      | Start from nothing                |
      | Open a file                       |
      | Write it in a text editor instead |
    When I press "Start from nothing"
    Then "My theme" opens
    When I open the Themes page
    Then "My theme" says "Started from scratch"
    When I press "New theme"
    Then "Name" has the words "My theme 2"

  @screen @looks/plain-theme-with-a-taken-name
  Scenario: A plain theme needs a name of its own too
    Given I have the theme "My theme"
    When I open "New theme"
    And I type "my theme" in "Name"
    And I press "Start from nothing"
    Then the page says "You already have a theme called my theme"
    And the keyboard is on "Name"
    And my themes are:
      | name     |
      | My theme |


  @screen @9e/copy-of-cosy
  Scenario: Make my own copy of Cosy
    Given the theme "Marquee" is on stream
    When I open "New theme"
    And I press "Start from one of these"
    Then "A copy of Marquee" is chosen
    When I choose "A copy of Cosy"
    Then "Name" has the words "Cosy copy"
    When I type "Creeper Cosy" in "Name"
    And I choose "A copy of Neon"
    Then "Name" has the words "Creeper Cosy"
    When I choose "A copy of Cosy"
    And I press "Create"
    Then I am told "Creeper Cosy created"
    And "Creeper Cosy" opens
    And "Look" is chosen
    And "Alert card" is chosen

  @screen @looks/used-theme-card
  Scenario: Use a theme of mine on stream, and what the menus have
    Given the theme "Marquee" is on stream
    And I have the theme "Creeper Cosy"
    And I am on the Themes page
    When I press "Use on stream" on "Creeper Cosy"
    Then I am told "Creeper Cosy is on your stream"
    And "Creeper Cosy" says "On stream"
    And "Marquee" says "Use on stream"
    And the keyboard is on "Open Creeper Cosy"
    And I can choose these in the menu of "Creeper Cosy":
      | choice       |
      | Make a copy… |
      | Export…      |
      | Delete…      |
    And I can choose these in the menu of "Cosy":
      | choice       |
      | Make a copy… |

  @core @looks/new-theme-waits
  Scenario: A copy has all of what it is a copy of, and waits to go on stream
    Given the theme "Marquee" is on stream
    And the theme "Cosy" has:
      | what   | is         |
      | Accent | red        |
      | Font   | Typewriter |
    When I make the theme "Creeper Cosy", with:
      | what    | is   |
      | Copy of | Cosy |
    Then the theme "Creeper Cosy" has:
      | what   | is         |
      | Accent | red        |
      | Font   | Typewriter |
    And the theme "Marquee" is on stream
    When I change the theme "Creeper Cosy" to have:
      | what              | is            |
      | Picture           | Pink card.png |
      | Font              | BlockyCraft   |
      | HTML for Goal bar | mine          |
      | Raid's animation  | Fireworks     |
    And I make the theme "Creeper Night", with:
      | what    | is           |
      | Copy of | Creeper Cosy |
    Then the theme "Creeper Night" has:
      | what              | is            |
      | Picture           | Pink card.png |
      | Font              | BlockyCraft   |
      | HTML for Goal bar | mine          |
      | Raid's animation  | Fireworks     |

  @screen @looks/theme-name-refused
  Scenario Outline: A name that can't be used
    Given I have the theme "Creeper Cosy"
    When I open "<window>"
    And I type <name> in "Name"
    Then I am told "<answer>"
    And I can't press "<button>"

    Examples:
      | window                  | name                                        | answer                                       | button        |
      | Start from one of these | ""                                          | Give it a name.                              | Create        |
      | Start from one of these | "creeper cosy "                             | You already have a theme called creeper cosy | Create        |
      | Start from one of these | "The Longest Halloween Week Of The Year 26" | Keep the name to 40 characters or fewer.     | Create        |
      | Make a theme by hand    | ""                                          | Give it a name.                              | Make the page |

  @core @looks/fifty-themes-at-most
  Scenario: Fifty themes of my own is the most
    Given I have 50 themes
    When I make the theme "Creeper Cosy"
    Then I am told "You can keep up to 50 themes of your own. Delete one first."
    And there is no theme "Creeper Cosy"

  @screen @looks/theme-card-words
  Scenario: A theme's card says where it came from and what is its own
    Given I have these themes:
      | name    | copy of | picture       | font        | HTML for                  |
      | Plain   |         |               |             |                           |
      | Both    | Cosy    | Pink card.png | BlockyCraft |                           |
      | Picture | Cosy    | Pink card.png |             |                           |
      | Font    | Cosy    |               | BlockyCraft |                           |
      | One     |         |               |             | Goal bar                  |
      | Two     |         |               |             | Goal bar, Latest follower |
      | Alerts  |         |               |             | Alert card                |
    When I open the Themes page
    Then these say:
      | what    | says                                                 |
      | Plain   | Started from scratch                                 |
      | Both    | Your copy of Cosy · its own picture and font         |
      | Picture | Your copy of Cosy · its own picture, a built-in font |
      | Font    | Your copy of Cosy · its own font                     |
      | One     | 1 widget with its own HTML                           |
      | Two     | 2 widgets with their own HTML                        |
      | Alerts  | Alerts with their own HTML                           |
